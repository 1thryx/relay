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
async fn scan(app: &AppHandle, s: &App, uid: &str, owner: &str) -> R<Val> {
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
    authorized(s, uid, owner)?;
    let at = now();
    let payload = serde_json::to_string(&files).map_err(err)?;
    s.db.conn().execute("INSERT OR REPLACE INTO scans SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM accounts WHERE id=?1)",params![owner,at,partial,payload]).map_err(err)?;
    Ok(json!({"files":files,"at":at,"partial":partial,"cached":false}))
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
fn index_text(p: &Path) -> R<String> {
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
async fn index(s: &App, root: PathBuf, content: bool) -> R<Val> {
    if !s.allowed.lock().unwrap().contains(&root)
        || !root.is_dir()
        || root.parent().is_none()
        || !automation::regular(&root)
        || root.to_string_lossy().starts_with(r"\\")
    {
        return Err("Choose a local folder using Browse.".into());
    }
    let real = root.canonicalize().map_err(err)?;
    let profile = s.dir.canonicalize().map_err(err)?;
    if profile.starts_with(&real) || real.starts_with(&profile) {
        return Err("Choose a dedicated folder outside Rivlea's data directory.".into());
    }
    let files = tokio::task::spawn_blocking(move || automation::discover(root))
        .await
        .map_err(err)??;
    let mut rows = Vec::new();
    let mut total = 0;
    for p in files {
        if !desk::valid(&p) || !p.is_file() || !p.canonicalize().is_ok_and(|v| v.starts_with(&real))
        {
            continue;
        }
        let m = p.metadata().map_err(err)?;
        let id = uuid();
        let entry = json!({"id":id,"name":p.file_name().unwrap_or_default().to_string_lossy(),"size":m.len().to_string(),"owner":"local","path":p,"mimeType":mime_guess::from_path(&p).first_or_octet_stream().to_string(),"modifiedTime":chrono::DateTime::<chrono::Utc>::from(m.modified().map_err(err)?).to_rfc3339(),"createdTime":m.created().ok().map(|t|chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339())});
        let text = if content {
            tokio::task::spawn_blocking(move || index_text(&p))
                .await
                .map_err(err)??
        } else {
            String::new()
        };
        total += text.len();
        if total > 32 * 1024 * 1024 {
            return Err(
                "Choose a smaller folder or index file names only. Text limit is 32 MiB.".into(),
            );
        }
        rows.push((id, entry.to_string(), text));
        if rows.len() % 50 == 0 {
            tokio::task::yield_now().await
        }
    }
    let mut db = s.db.conn();
    let tx = db.transaction().map_err(err)?;
    tx.execute("DELETE FROM local_index", []).map_err(err)?;
    for (id, meta, text) in &rows {
        tx.execute(
            "INSERT INTO local_index(id,meta,body) VALUES(?,?,?)",
            params![id, meta, text],
        )
        .map_err(err)?;
    }
    tx.execute(
        "INSERT OR REPLACE INTO settings VALUES('localIndex',?)",
        [json!({"at":now(),"content":content,"count":rows.len()}).to_string()],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(json!({"count":rows.len()}))
}
#[tauri::command]
pub async fn local_index(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    path: Option<PathBuf>,
    content: Option<bool>,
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
                index(
                    &s,
                    path.ok_or("Pick a folder first.")?,
                    content.unwrap_or(false),
                ),
            )
            .await
        }
        "clear" => {
            s.db.conn().execute_batch("BEGIN IMMEDIATE; DELETE FROM local_index; DELETE FROM settings WHERE key='localIndex'; COMMIT;").map_err(err)?;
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
