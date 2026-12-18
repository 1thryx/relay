//! The local index is opt-in. File contents and model input stay on this computer.
use crate::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::params;
use std::{path::Path, process::Stdio};
use tokio::io::AsyncWriteExt;

async fn helper(s: &App, mut input: Val) -> R<Val> {
    let python = desk::interpreter(s);
    if !python.is_file() {
        return Err(
            "Install the local tools pack for documents and add -WithAI for similarity search."
                .into(),
        );
    }
    input["op"] = json!("index");
    input["models"] = json!(s.dir.join("models"));
    let mut child=tokio::process::Command::new(python)
        .args(["-I","-X","utf8","-c","import sys,json; source=sys.stdin.readline(); exec(compile(json.loads(source),'relay_tools.py','exec'))"])
        .current_dir(&s.dir).kill_on_drop(true).creation_flags(0x08000000)
        .env_remove("RELAY_CLIENT_ID").env_remove("RELAY_CLIENT_SECRET")
        .env("TEMP",&s.dir).env("TMP",&s.dir)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(err)?;
    let _guard = worker::limited(&child, 2 * 1024 * 1024 * 1024)?;
    let mut pipe = child
        .stdin
        .take()
        .ok_or("Local index worker unavailable.")?;
    let payload = format!("{}\n{}", json!(include_str!("relay_tools.py")), input);
    let data = tokio::time::timeout(Duration::from_secs(240), async move {
        pipe.write_all(payload.as_bytes()).await?;
        drop(pipe);
        child.wait_with_output().await
    })
    .await
    .map_err(|_| "Reading local files timed out. Try a smaller folder.")?
    .map_err(err)?;
    let v: Val = serde_json::from_slice(&data.stdout)
        .map_err(|_| "The document reader stopped. Check the tools and choose a smaller folder.")?;
    if let Some(e) = v["error"].as_str() {
        return Err(e.into());
    }
    Ok(v)
}

fn vector(kind: &str, data: &Val) -> R<Vec<u8>> {
    let bytes = STANDARD
        .decode(data.as_str().ok_or("Missing model output.")?)
        .map_err(err)?;
    if bytes.len() != if kind == "image" { 512 * 4 } else { 384 * 4 } {
        return Err("Unexpected model output. Reinstall the local AI pack.".into());
    }
    Ok(bytes)
}
fn similarity(a: &[u8], b: &[u8]) -> Option<f32> {
    if a.is_empty() || a.len() != b.len() || a.len() % 4 != 0 {
        return None;
    }
    let floats = |v: &[u8]| f32::from_le_bytes([v[0], v[1], v[2], v[3]]);
    let score = a
        .chunks_exact(4)
        .zip(b.chunks_exact(4))
        .map(|(x, y)| floats(x) * floats(y))
        .sum::<f32>();
    score.is_finite().then_some(score)
}

struct Entry {
    id: String,
    path: PathBuf,
    meta: Val,
    body: String,
    kind: String,
    doc: bool,
    embedding: Option<Vec<u8>>,
    stamp: u64,
}
fn existing(s: &App) -> R<HashMap<PathBuf, Val>> {
    let mut old = HashMap::new();
    for m in s.db.rows("SELECT meta FROM local_index WHERE id<>?", "")? {
        if let Some(p) = m["path"].as_str() {
            old.insert(PathBuf::from(p), m);
        }
    }
    Ok(old)
}
fn unchanged(old: &Val, stamp: u64, len: u64) -> bool {
    old["stamp"].as_u64() == Some(stamp) && old["size"] == len.to_string() && old["skipped"] != true
}
fn safe(root: &Path, path: &Path) -> bool {
    path.is_file() && desk::valid(path) && path.canonicalize().is_ok_and(|v| v.starts_with(root))
}

fn include_bytes(total: &mut usize, bytes: usize) -> R<()> {
    let next = total.saturating_add(bytes);
    if next > 32 * 1024 * 1024 {
        return Err("Text exceeds 32 MiB. Pick a smaller folder.".into());
    }
    *total = next;
    Ok(())
}

pub async fn index(s: &App, root: PathBuf, content: bool, semantic: bool, visual: bool) -> R<Val> {
    let _guard = s
        .indexing
        .try_lock()
        .map_err(|_| "Another index is running.")?;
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
    if real.starts_with(&profile) || profile.starts_with(&real) {
        return Err("Choose a folder outside Rivlea’s profile.".into());
    }
    let original = s.db.read("localIndex");
    let same = original["content"] == content
        && original["semantic"] == semantic
        && original["visual"] == visual
        && original["revision"] == 1;
    let mut old = existing(s)?;
    let files = tokio::task::spawn_blocking(move || automation::discover(root))
        .await
        .map_err(err)??;
    let mut rows = Vec::new();
    let mut used = 0usize;
    let mut total = 0usize;
    let mut ai_count = 0usize;
    let mut skipped = 0usize;
    for path in files {
        if !safe(&real, &path) {
            continue;
        }
        let info = path.metadata().map_err(err)?;
        let stamp = queue::stamp(&path)?;
        let ext = path
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        let image = matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp" | "bmp");
        let doc = content
            && matches!(ext.as_str(), "docx" | "pptx" | "xlsx" | "pdf")
            && info.len() <= 16 * 1024 * 1024;
        let kind = if visual && image && info.len() <= 32 * 1024 * 1024 {
            "image"
        } else if semantic {
            "meaning"
        } else {
            ""
        };
        if !kind.is_empty() {
            ai_count += 1
        }
        if ai_count > 1500 {
            return Err(
                "Choose up to 1,500 files for AI indexing, or turn off similarity search.".into(),
            );
        }
        if same
            && old
                .get(&path)
                .is_some_and(|m| unchanged(m, stamp, info.len()))
        {
            let prior = old.remove(&path).unwrap();
            include_bytes(
                &mut total,
                prior["bytes"].as_u64().unwrap_or_default() as usize,
            )?;
            used += 1;
            continue;
        }
        let id = uuid();
        let mut meta = json!({"id":id,"path":path,"stamp":stamp,"owner":"local",
            "name":path.file_name().unwrap_or_default().to_string_lossy(),"size":info.len().to_string(),
            "mimeType":mime_guess::from_path(&path).first_or_octet_stream().to_string(),
            "modifiedTime":chrono::DateTime::<chrono::Utc>::from(info.modified().map_err(err)?).to_rfc3339(),
            "createdTime":info.created().ok().map(|t|chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339())});
        let body = if content {
            let p = path.clone();
            tokio::task::spawn_blocking(move || catalog::index_text(&p))
                .await
                .map_err(err)??
        } else {
            String::new()
        };
        include_bytes(&mut total, body.len())?;
        meta["bytes"] = json!(body.len());
        rows.push(Entry {
            id,
            path,
            meta,
            body,
            doc,
            kind: kind.into(),
            embedding: None,
            stamp,
        });
        if rows.len() % 40 == 0 {
            tokio::task::yield_now().await
        }
    }
    let pending: Vec<usize> = rows
        .iter()
        .enumerate()
        .filter(|(_, r)| r.doc || !r.kind.is_empty())
        .map(|(i, _)| i)
        .collect();
    for batch in pending.chunks(128) {
        let mut requests = vec![];
        for &i in batch {
            let r = &rows[i];
            if !safe(&real, &r.path) {
                return Err("Folder contents changed. Rebuild the index.".into());
            }
            requests.push(json!({"path":r.path,"excerpt":r.body.chars().take(4096).collect::<String>(),"document":r.doc,"kind":r.kind}));
        }
        let response = helper(s, json!({"entries":requests})).await?;
        let result = response["results"]
            .as_array()
            .filter(|a| a.len() == batch.len())
            .ok_or("Incomplete local index. Please retry.")?;
        for (&i, v) in batch.iter().zip(result) {
            let r = &mut rows[i];
            if let Some(body) = v["body"].as_str() {
                include_bytes(&mut total, body.len())?;
                r.body = body.into();
                r.meta["bytes"] = json!(body.len());
            }
            if v["vector"].is_string() {
                r.embedding = Some(vector(&r.kind, &v["vector"])?)
            }
            if v["skipped"] == true {
                skipped += 1;
                r.meta["skipped"] = json!(true);
            }
        }
    }
    if rows
        .iter()
        .any(|r| !safe(&real, &r.path) || queue::stamp(&r.path).ok() != Some(r.stamp))
    {
        return Err("Some files changed. Previous index was kept. Choose the folder again.".into());
    }
    let report = json!({"at":now(),"content":content,"count":rows.len()+used,"reused":used,"skipped":skipped,"semantic":semantic,"visual":visual,"revision":1});
    let mut db = s.db.conn();
    let tx = db.transaction().map_err(err)?;
    if used == 0 {
        tx.execute_batch("DELETE FROM local_index;DELETE FROM local_vectors;")
            .map_err(err)?;
    } else {
        let deleted: HashSet<_> = old.values().filter_map(|m| m["id"].as_str()).collect();
        if !deleted.is_empty() {
            let ids = serde_json::to_string(&deleted).map_err(err)?;
            tx.execute(
                "DELETE FROM local_index WHERE id IN (SELECT value FROM json_each(?))",
                [&ids],
            )
            .map_err(err)?;
            tx.execute(
                "DELETE FROM local_vectors WHERE id IN (SELECT value FROM json_each(?))",
                [&ids],
            )
            .map_err(err)?;
        }
    }
    for r in rows {
        tx.execute(
            "INSERT INTO local_index VALUES(?,?,?)",
            params![r.id, r.meta.to_string(), r.body],
        )
        .map_err(err)?;
        if let Some(blob) = r.embedding {
            tx.execute(
                "INSERT INTO local_vectors VALUES(?,?,?)",
                params![r.id, r.kind, blob],
            )
            .map_err(err)?;
        }
    }
    tx.execute(
        "INSERT OR REPLACE INTO settings VALUES('localIndex',?)",
        [report.to_string()],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(report)
}

pub async fn search(s: &App, kind: &str, query: &str) -> R<Val> {
    let _guard = s
        .indexing
        .try_lock()
        .map_err(|_| "Wait for indexing to finish.")?;
    if query.trim().is_empty() || query.len() > 1024 {
        return Err("Enter a shorter description.".into());
    }
    let meta = s.db.read("localIndex");
    if meta[if kind == "image" {
        "visual"
    } else {
        "semantic"
    }] != true
    {
        return Err("Enable this option and re-index a local folder first.".into());
    }
    let result = helper(s, json!({"kind":kind,"query":query})).await?;
    let q = vector(kind, &result["vector"])?;
    let db = s.db.conn();
    let mut stmt=db.prepare("SELECT i.meta,v.embedding FROM local_index i JOIN local_vectors v ON i.id=v.id WHERE v.kind=?").map_err(err)?;
    let mut cursor = stmt.query([kind]).map_err(err)?;
    let mut scores = vec![];
    while let Some(row) = cursor.next().map_err(err)? {
        let data: Vec<u8> = row.get(1).map_err(err)?;
        if let Some(score) = similarity(&q, &data) {
            let raw: String = row.get(0).map_err(err)?;
            let mut file: Val = serde_json::from_str(&raw).map_err(err)?;
            file["similarity"] = json!(score);
            scores.push((score, file));
        }
    }
    scores.sort_by(|x, y| y.0.total_cmp(&x.0));
    Ok(json!({"meta":meta,"files":scores.into_iter().map(|v|v.1).collect::<Vec<_>>() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_cached_and_fresh_text_must_fit() {
        let mut total = 0;
        include_bytes(&mut total, 1).unwrap();
        include_bytes(&mut total, 32 * 1024 * 1024 - 1).unwrap();
        assert!(include_bytes(&mut total, 1).is_err());
        assert!(include_bytes(&mut total, usize::MAX).is_err());
    }

    #[tokio::test]
    async fn index_reuses_unchanged_text_and_removes_missing_files_atomically() {
        let root = std::env::temp_dir().join(format!("rivlea-index-{}", uuid()));
        let dir = root.join("profile");
        let local = root.join("documents");
        std::fs::create_dir_all(&local).unwrap();
        let db = db::Db::open(&dir).unwrap();
        let a = local.join("one.txt");
        let b = local.join("two.txt");
        let c = local.join("three.txt");
        std::fs::write(&a, "crimson sable").unwrap();
        std::fs::write(&b, "rose quartz").unwrap();
        std::fs::write(&c, "cerulean").unwrap();
        {
            let app = App {
                dir,
                pool: tasks::Pool::new(&db),
                db,
                http: reqwest::Client::new(),
                gate: tokio::sync::Mutex::new(tokio::time::Instant::now()),
                indexing: Default::default(),
                scanning: Default::default(),
                clipboard: Default::default(),
                recorder: Default::default(),
                vault: Default::default(),
                shelf: Default::default(),
                allowed: Default::default(),
                config: Default::default(),
                jobs: Default::default(),
                tokens: Default::default(),
                automation: Default::default(),
                wake: Default::default(),
                sync_gates: Default::default(),
            };
            assert!(index(&app, local.clone(), true, false, false)
                .await
                .is_err());
            app.allowed.lock().unwrap().insert(local.clone());
            let search = |word: &str| {
                app.db
                    .rows("SELECT meta FROM local_index WHERE body MATCH ?", word)
                    .unwrap()
            };
            let first = index(&app, local.clone(), true, false, false)
                .await
                .unwrap();
            assert_eq!(first["count"], 3);
            let sable = search("sable");
            assert_eq!(sable.len(), 1);
            std::fs::write(&b, "gold").unwrap();
            std::fs::remove_file(&c).unwrap();
            let second = index(&app, local.clone(), true, false, false)
                .await
                .unwrap();
            assert_eq!(second["reused"], 1);
            assert_eq!(second["count"], 2);
            assert_eq!(search("sable"), sable);
            assert!(search("cerulean OR quartz").is_empty());
            assert_eq!(search("gold").len(), 1);
            // No optional runtime in this isolated profile. A failed rebuild leaves all previous hits.
            assert!(index(&app, local.clone(), true, true, false).await.is_err());
            assert_eq!(search("sable"), sable);
            let last = index(&app, local, false, false, false).await.unwrap();
            assert_eq!(last["reused"], 0);
            assert!(search("sable").is_empty());
        }
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn vectors_rank_and_cached_files_need_a_stable_stamp() {
        let x = 1f32.to_le_bytes();
        let y = (-1f32).to_le_bytes();
        assert_eq!(similarity(&x, &x), Some(1.0));
        assert_eq!(similarity(&x, &y), Some(-1.0));
        assert_eq!(similarity(&x, &[2, 4]), None);
        assert!(unchanged(&json!({"stamp":43,"size":"17"}), 43, 17));
        assert!(!unchanged(
            &json!({"stamp":43,"size":"17","skipped":true}),
            43,
            17
        ));
        assert!(!unchanged(&json!({"stamp":41,"size":"17"}), 43, 17));
    }
}
