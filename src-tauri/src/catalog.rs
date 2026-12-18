use crate::*;
use rusqlite::{params, OptionalExtension};
use std::{io::Read, path::Path};
fn authorized(s: &App, uid: &str, owner: &str) -> R<()> {
    s.validate(uid)?;
    if !s.db.profiles()?.iter().any(|a| a["id"] == owner) {
        return Err("Reconnect the source account.".into());
    }
    Ok(())
}
fn cached(s: &App, owner: &str) -> R<Option<Val>> {
    let row: Option<(i64, bool, String)> =
        s.db.conn()
            .query_row(
                "SELECT at,partial,files FROM scans WHERE owner=?",
                [owner],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(err)?;
    row.map(|(at, partial, raw)| {
        let files: Val = serde_json::from_str(&raw).map_err(err)?;
        Ok(json!({"at":at,"partial":partial,"files":files,"cached":true}))
    })
    .transpose()
}

const META:&str="id,name,size,quotaBytesUsed,md5Checksum,mimeType,parents,webViewLink,modifiedTime,viewedByMeTime,shared,createdTime,starred,ownedByMe,trashed";

fn merge_page(files: &mut HashMap<String, Val>, owner: &str, page: &Val) -> R<usize> {
    let changes = page["changes"]
        .as_array()
        .ok_or("Incomplete change list.")?;
    for change in changes {
        if change["changeType"] == "drive" {
            continue;
        }
        let id = change["fileId"].as_str().ok_or("Missing changed file.")?;
        let v = &change["file"];
        if change["removed"] == true || v["trashed"] == true || v["ownedByMe"] == false {
            files.remove(id);
        } else if v["id"] == id && v["ownedByMe"] == true && v["name"].is_string() {
            let mut file = v.clone();
            file["owner"] = json!(owner);
            files.insert(id.into(), file);
        } else {
            return Err("Incomplete Drive change. Refresh the full scan.".into());
        }
    }
    Ok(changes.len())
}
fn store_scan(
    s: &App,
    uid: &str,
    owner: &str,
    files: Vec<Val>,
    partial: bool,
    cursor: &str,
    changed: Option<usize>,
) -> R<Val> {
    authorized(s, uid, owner)?;
    let at = now();
    let payload = serde_json::to_string(&files).map_err(err)?;
    let n=s.db.conn().execute("INSERT OR REPLACE INTO scans(owner,at,partial,files,cursor) SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM accounts WHERE id=?1)",params![owner,at,partial,payload,if partial{""}else{cursor}]).map_err(err)?;
    if n != 1 {
        return Err("Reconnect the source account.".into());
    }
    Ok(
        json!({"files":files,"at":at,"partial":partial,"cached":false,"incremental":changed.is_some(),"changed":changed}),
    )
}
async fn incremental(
    app: &AppHandle,
    s: &App,
    uid: &str,
    owner: &str,
    mut cursor: String,
) -> R<Option<Val>> {
    let Some(cache) = cached(s, owner)? else {
        return Ok(None);
    };
    if cache["partial"] == true {
        return Ok(None);
    }
    let mut files = HashMap::new();
    for f in cache["files"].as_array().ok_or("Invalid Drive cache.")? {
        let id = f["id"].as_str().ok_or("Invalid cache entry.")?;
        files.insert(id.to_string(), f.clone());
    }
    let fields =
        format!("nextPageToken,newStartPageToken,changes(fileId,removed,changeType,file({META}))");
    let mut count = 0;
    let mut tokens = HashSet::new();
    while tokens.len() < 100 && tokens.insert(cursor.clone()) {
        authorized(s, uid, owner)?;
        let mut tries = 0;
        let page = loop {
            let r = s
                .http
                .get(format!("{}/changes", drive::API))
                .bearer_auth(auth::token(s, owner).await?)
                .query(&[
                    ("pageToken", cursor.as_str()),
                    ("spaces", "drive"),
                    ("fields", fields.as_str()),
                    ("pageSize", "500"),
                    ("includeRemoved", "true"),
                ]);
            let response = r.send().await.map_err(drive::network)?;
            if matches!(response.status().as_u16(), 400 | 404 | 410) {
                return Ok(None);
            }
            match drive::check(response).await {
                Ok(r) => break r.json::<Val>().await.map_err(drive::network)?,
                Err(e) if e.starts_with("Temporary") && tries < 3 => {
                    tokio::time::sleep(Duration::from_secs(1 << tries)).await;
                    tries += 1;
                }
                Err(e) => return Err(e),
            }
        };
        let Ok(n) = merge_page(&mut files, owner, &page) else {
            return Ok(None);
        };
        count += n;
        if files.len() > 20000 {
            return Ok(None);
        }
        let _ = app.emit("scanning", json!({"owner":owner,"count":files.len()}));
        if let Some(next) = page["nextPageToken"].as_str().filter(|v| !v.is_empty()) {
            cursor = next.into();
            continue;
        }
        let Some(token) = page["newStartPageToken"].as_str().filter(|v| !v.is_empty()) else {
            return Ok(None);
        };
        let mut ordered = files.into_values().collect::<Vec<_>>();
        ordered.sort_by(|a, b| b["modifiedTime"].as_str().cmp(&a["modifiedTime"].as_str()));
        return store_scan(s, uid, owner, ordered, false, token, Some(count)).map(Some);
    }
    Ok(None)
}

async fn scan(app: &AppHandle, s: &App, uid: &str, owner: &str) -> R<Val> {
    let _active = s.scanning.lock().await;
    authorized(s, uid, owner)?;
    let last: Option<String> =
        s.db.conn()
            .query_row(
                "SELECT cursor FROM scans WHERE owner=? AND partial=0 AND cursor!=''",
                [owner],
                |r| r.get(0),
            )
            .optional()
            .map_err(err)?;
    if let Some(token) = last {
        if let Some(report) = incremental(app, s, uid, owner, token).await? {
            return Ok(report);
        }
    }
    // Take a cursor before the full scan so changes during pagination replay on the next refresh.
    let start = drive::api(
        s.http
            .get(format!("{}/changes/startPageToken", drive::API))
            .bearer_auth(auth::token(s, owner).await?),
    )
    .await
    .ok();
    let token = start
        .as_ref()
        .and_then(|v| v["startPageToken"].as_str())
        .unwrap_or("");
    let mut files = Vec::new();
    let mut cursor = String::new();
    let mut partial = false;
    let mut seen = HashSet::new();
    let mut tokens = HashSet::new();
    loop {
        authorized(s, uid, owner)?;
        let mut tries = 0;
        let page = loop {
            let mut request=s.http.get(format!("{}/files",drive::API)).bearer_auth(auth::token(s,owner).await?)
             .query(&[("q","trashed = false and 'me' in owners"),("fields","nextPageToken,incompleteSearch,files(id,name,size,quotaBytesUsed,md5Checksum,mimeType,parents,webViewLink,modifiedTime,viewedByMeTime,shared,createdTime,starred)"),("pageSize","500"),("spaces","drive")]);
            if !cursor.is_empty() {
                request = request.query(&[("pageToken", &cursor)])
            }
            match drive::api(request).await {
                Err(e) if e.starts_with("Temporary") && tries < 3 => {
                    tokio::time::sleep(Duration::from_secs(1 << tries)).await;
                    tries += 1;
                }
                response => break response?,
            }
        };
        partial |= page["incompleteSearch"] == true;
        for mut f in page["files"]
            .as_array()
            .ok_or("Missing Drive file list.")?
            .iter()
            .cloned()
        {
            if let Some(id) = f["id"].as_str() {
                if seen.insert(id.to_string()) {
                    f["owner"] = json!(owner);
                    files.push(f)
                }
            }
        }
        let _ = app.emit("scanning", json!({"owner":owner,"count":files.len()}));
        let Some(next) = page["nextPageToken"].as_str().filter(|c| !c.is_empty()) else {
            break;
        };
        if files.len() >= 20000 || tokens.len() >= 100 || !tokens.insert(next.to_string()) {
            partial = true;
            break;
        }
        cursor = next.into();
    }
    store_scan(s, uid, owner, files, partial, token, None)
}
#[tauri::command]
pub async fn catalog(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    owner: String,
    refresh: bool,
) -> R<Val> {
    authorized(&s, &uid, &owner)?;
    let cache = cached(&s, &owner)?;
    let mut data = match cache {
        Some(c) if !refresh => c,
        _ => {
            tasks::run(
                &app,
                &s,
                "Storage",
                "Drive metadata",
                0,
                scan(&app, &s, &uid, &owner),
            )
            .await?
        }
    };
    data["usage"]=json!(s.db.rows("SELECT json_object('day',day,'used',used,'capacity',capacity) FROM usage_samples WHERE owner=? ORDER BY day DESC LIMIT 90",&owner)?);
    Ok(data)
}
pub fn quota(db: &db::Db, uid: &str, q: &Val) -> R<()> {
    if let Some(used) = q["usage"].as_str().and_then(|v| v.parse::<i64>().ok()) {
        let limit = q["limit"].as_str().and_then(|v| v.parse::<i64>().ok());
        db.conn().execute("INSERT OR REPLACE INTO usage_samples SELECT ?1,date('now','localtime'),?2,?3 WHERE EXISTS(SELECT 1 FROM accounts WHERE id=?1)",params![uid,used,limit]).map_err(err)?;
    }
    Ok(())
}

fn text_file(p: &Path) -> bool {
    matches!(
        p.extension()
            .unwrap_or_default()
            .to_ascii_lowercase()
            .to_str(),
        Some(
            "txt"
                | "md"
                | "rs"
                | "ts"
                | "tsx"
                | "js"
                | "jsx"
                | "css"
                | "py"
                | "csv"
                | "html"
                | "go"
                | "java"
                | "cpp"
                | "c"
                | "toml"
        )
    )
}
pub(crate) fn index_text(p: &Path) -> R<String> {
    let mut data = String::new();
    if text_file(p) && p.metadata().map_err(err)?.len() <= 256 * 1024 {
        if std::fs::File::open(p)
            .map_err(err)?
            .take(256 * 1024)
            .read_to_string(&mut data)
            .is_err()
        {
            data.clear()
        }
    }
    Ok(data)
}
#[tauri::command]
pub async fn local_index(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    path: Option<PathBuf>,
    content: Option<bool>,
    semantic: Option<bool>,
    visual: Option<bool>,
    value: Option<String>,
) -> R<Val> {
    let value = value.unwrap_or_default();
    match action.as_str() {
        "index" => {
            tasks::run(
                &app,
                &s,
                "Index",
                "Local folder",
                0,
                discovery::index(
                    &s,
                    path.ok_or("Pick a folder first.")?,
                    content.unwrap_or(false),
                    semantic.unwrap_or(false),
                    visual.unwrap_or(false),
                ),
            )
            .await
        }
        "meaning" | "image" => {
            tasks::run(
                &app,
                &s,
                "Index",
                "Local similarity search",
                0,
                discovery::search(&s, &action, &value),
            )
            .await
        }
        "clear" => {
            let _guard = s
                .indexing
                .try_lock()
                .map_err(|_| "Cancel the running index before clearing it.")?;
            s.db.conn().execute_batch("BEGIN IMMEDIATE; DELETE FROM local_vectors; DELETE FROM local_index; DELETE FROM settings WHERE key='localIndex'; COMMIT;").map_err(err)?;
            Ok(Val::Null)
        }
        "list" => {
            let files = if value.trim().is_empty() {
                s.db.rows("SELECT meta FROM local_index WHERE id<>?", "")?
            } else {
                if value.len() > 128 {
                    return Err("Use a shorter phrase.".into());
                }
                s.db.rows(
                    "SELECT meta FROM local_index WHERE body MATCH ?",
                    &format!("\"{}\"", value.replace('"', "\"\"")),
                )?
            };
            Ok(json!({"files":files,"meta":s.db.read("localIndex")}))
        }
        "collect" | "reveal" => {
            let f =
                s.db.rows("SELECT meta FROM local_index WHERE id=?", &value)?
                    .pop()
                    .ok_or("Refresh the index.")?;
            let p = PathBuf::from(f["path"].as_str().ok_or("Missing path.")?);
            if !desk::valid(&p) || !p.is_file() {
                return Err("File unavailable. Refresh your index.".into());
            }
            if action == "reveal" {
                native::open(&p, true)?;
                return Ok(Val::Null);
            }
            s.allowed.lock().unwrap().insert(p.clone());
            desk::desk(app, s, "add".into(), vec![p])
        }
        _ => Err("Unsupported index action.".into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn update_feed_handles_deletions_and_ownership() {
        let mut rows = HashMap::from([
            ("a".into(), json!({})),
            ("b".into(), json!({})),
            ("c".into(), json!({})),
        ]);
        let data = json!({"changes":[{"fileId":"a","removed":true},{"fileId":"b","file":{"trashed":true}},{"fileId":"c","file":{"ownedByMe":false}},{"fileId":"d","file":{"name":"renamed","id":"d","ownedByMe":true}}]});
        assert_eq!(merge_page(&mut rows, "owner", &data).unwrap(), 4);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows["d"]["owner"], "owner");
        assert!(merge_page(&mut rows, "owner", &json!({"changes":[{"fileId":"d"}]})).is_err());
    }
    #[test]
    fn phrases() {
        let root = std::env::temp_dir().join(uuid());
        let db = db::Db::open(&root).unwrap();
        db.conn()
            .execute(
                "INSERT INTO local_index VALUES('abc','{}','hello world')",
                [],
            )
            .unwrap();
        assert_eq!(
            db.rows(
                "SELECT meta FROM local_index WHERE body MATCH ?",
                "\"hello world\""
            )
            .unwrap()
            .len(),
            1
        );
        assert!(!text_file(Path::new("password.env")));
        drop(db);
        std::fs::remove_dir_all(root).unwrap()
    }
}
