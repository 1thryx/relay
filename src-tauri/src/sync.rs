//! Reviewed, additive reconciliation. A missing side of a previous match is
//! ambiguous, so neither a deletion nor an automatic restoration is scheduled.
use crate::*;
use md5::{Digest, Md5};
use sha2::Sha256;
use std::collections::BTreeMap;
use std::path::Path;
use tokio::io::AsyncReadExt;
#[derive(Clone, serde::Deserialize, serde::Serialize)]
pub struct Pair {
    source: PathBuf,
    parent: String,
    mode: String,
}
#[derive(Default)]
struct Entry {
    local: Option<(String, String, u64)>,
    cloud: Option<Val>,
    duplicate: bool,
}
fn decision(
    local: Option<&str>,
    cloud: Option<&str>,
    prior: Option<&str>,
    mode: &str,
) -> &'static str {
    match (local, cloud) {
        (Some(l), Some(r)) if l == r => "Matched",
        (Some(l), Some(r)) => match prior {
            Some(old) if old == l => "Drive changed",
            Some(old) if old == r => "Local changed",
            _ => "Conflict",
        },
        (Some(_), None) | (None, Some(_)) if prior.is_some() => "Possible deletion",
        (Some(_), None) if mode != "download" => "Upload",
        (None, Some(_)) if mode != "upload" => "Download",
        _ => "Skipped",
    }
}
fn sha(b: &[u8]) -> String {
    Sha256::digest(b)
        .iter()
        .map(|v| format!("{v:02x}"))
        .collect()
}
fn check_dir(s: &App, p: &Path) -> R<()> {
    if !s.allowed.lock().unwrap().contains(p)
        || p.parent().is_none()
        || !p.is_dir()
        || !automation::regular(p)
        || p.to_string_lossy().starts_with(r"\\")
    {
        return Err("Choose a dedicated local folder with Browse.".into());
    }
    let dir = p.canonicalize().map_err(err)?;
    let profile = s.dir.canonicalize().map_err(err)?;
    if dir.starts_with(&profile) || profile.starts_with(dir.as_path()) {
        return Err("Choose a folder outside Relay’s profile.".into());
    }
    Ok(())
}
async fn compare(s: &App, uid: &str, p: &Pair) -> R<(Val, Vec<Job>, String, Val)> {
    s.validate(uid)?;
    check_dir(s, &p.source)?;
    security::id(&p.parent)?;
    if !matches!(p.mode.as_str(), "upload" | "download" | "both") {
        return Err("Invalid direction.".into());
    }
    let mut files = BTreeMap::<String, Entry>::new();
    let mut dir = tokio::fs::read_dir(&p.source).await.map_err(err)?;
    let key = format!(
        "baseline:{uid}:{}",
        sha(&serde_json::to_vec(&(&p.source, &p.parent)).map_err(err)?)
    );
    let mut base = s.db.read(&key);
    if !base.is_object() {
        base = json!({})
    }
    let mut scanned = 0;
    while let Some(entry) = dir.next_entry().await.map_err(err)? {
        scanned += 1;
        if scanned > 2000 {
            return Err("Select a folder with at most 2,000 direct children.".into());
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let item = files.entry(name.to_lowercase()).or_default();
        if item.local.is_some()
            || !desk::valid(&path)
            || !path.is_file()
            || !automation::eligible(&path)
        {
            item.duplicate = true;
            continue;
        }
        let stamp = queue::stamp(&path)?;

        let mut f = tokio::fs::File::open(&path).await.map_err(err)?;
        let mut digest = Md5::new();
        let mut buf = vec![0; 262144];
        loop {
            let read = f.read(&mut buf).await.map_err(err)?;
            if read == 0 {
                break;
            }
            digest.update(&buf[..read]);
        }
        if stamp != queue::stamp(&path)? {
            return Err(
                "A file changed during comparison. Wait until writing has finished.".into(),
            );
        }
        item.local = Some((
            name,
            digest
                .finalize()
                .iter()
                .map(|v| format!("{v:02x}"))
                .collect(),
            stamp,
        ))
    }
    let mut cursor = String::new();
    for page in 0..20 {
        let data = drive::list(
            s,
            uid,
            &format!("trashed = false and '{}' in parents", p.parent),
            "name",
            &cursor,
        )
        .await?;
        if data["incompleteSearch"] == true {
            return Err("Drive returned incomplete results. No changes made.".into());
        }
        for f in data["files"]
            .as_array()
            .ok_or("Drive listing unavailable.")?
        {
            let name = f["name"].as_str().ok_or("Missing Drive name.")?;
            let item = files.entry(name.to_lowercase()).or_default();
            if item.cloud.is_some()
                || security::local(name) != name
                || !automation::eligible(Path::new(name))
                || !f["md5Checksum"].is_string()
                || f["trashed"] == true
            {
                item.duplicate = true
            }
            item.cloud = Some(f.clone());
        }
        let Some(next) = data["nextPageToken"].as_str() else {
            break;
        };
        if page == 19 {
            return Err("Choose a smaller Drive folder.".into());
        }
        cursor = next.to_string();
    }
    let mut rows = Vec::new();
    let mut jobs = Vec::new();
    let mut manifest = vec![];
    for (k, entry) in &files {
        let f = entry.cloud.as_ref();
        let name = entry
            .local
            .as_ref()
            .map(|e| e.0.as_str())
            .or_else(|| f?.get("name")?.as_str())
            .ok_or("Missing name.")?;
        let l = entry.local.as_ref().map(|e| e.1.as_str());
        let r = f.and_then(|f| f["md5Checksum"].as_str());
        let mut op = decision(l, r, base[k].as_str(), &p.mode);
        let path = p.source.join(name);
        if entry.duplicate || l.is_some() && f.is_some_and(|f| f["name"] != name) {
            op = "Unsupported or ambiguous"
        }
        if op == "Matched" {
            base[k] = json!(l)
        }
        if op == "Upload" || op == "Download" {
            let down = op == "Download";
            let mut job = Job::new(uid, if down { "download" } else { "upload" }, name);
            job.path = path;
            if down {
                let cloud = f.unwrap();
                job.remote = security::id(cloud["id"].as_str().unwrap_or(""))?.into();
                job.size = download::size(cloud);
                job.checksum = r.unwrap().into();
            } else {
                job.modified = entry.local.as_ref().unwrap().2;
                job.size = job.path.metadata().map_err(err)?.len();
                job.original = job.size;
                job.parent = p.parent.clone();
                job.access.role = "private".into();
            }
            jobs.push(job)
        }
        rows.push(json!({"name":name,"action":op}));
        manifest.push(json!([
            name,
            l,
            r,
            op,
            f.map(|v| &v["id"]),
            entry.local.as_ref().map(|x| x.2)
        ]));
    }
    s.validate(uid)?;
    let digest = sha(&serde_json::to_vec(&(uid, p, manifest)).map_err(err)?);
    Ok((
        json!({"rows":rows,"digest":digest,"count":jobs.len()}),
        jobs,
        key,
        base,
    ))
}
#[tauri::command]
pub async fn reconcile(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    pair: Pair,
    preview: Option<String>,
) -> R<Val> {
    let label = if preview.is_some() {
        "Review and queue"
    } else {
        "Compare folders"
    };
    tasks::run(&app, &s, "Sync", label, 0, async {
        let (result, mut jobs, key, baseline) = compare(&s, &uid, &pair).await?;
        let Some(digest) = preview else {
            return Ok(result);
        };
        if result["digest"] != digest {
            return Err("The folder contents changed. Compare again before applying.".into());
        }
        if jobs.len() > 250 {
            return Err("Choose a smaller pair. Review up to 250 new files per batch.".into());
        }
        let _guard = s.automation.lock().unwrap();
        s.validate(&uid)?;
        check_dir(&s, &pair.source)?;
        if s.jobs
            .lock()
            .unwrap()
            .values()
            .any(|j| !j.finished() && j.path.starts_with(&pair.source))
        {
            return Err("Wait for transfers in this folder to finish.".into());
        }
        if automation::overlaps(&s, &uid, &pair.source)? {
            return Err("Remove overlapping upload rules before applying a sync.".into());
        }
        let batch = uuid();
        for j in &mut jobs {
            j.batch = batch.clone();
        }
        if jobs.is_empty() {
            s.db.write(&key, baseline)?
        } else {
            queue::commit(&s, &app, jobs, Some((key, baseline)))?
        }
        Ok(result)
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn baseline_conflicts() {
        assert_eq!(
            decision(Some("a"), Some("b"), Some("a"), "both"),
            "Drive changed"
        );
        assert_eq!(
            decision(Some("a"), None, Some("a"), "both"),
            "Possible deletion"
        );
        assert_eq!(
            decision(Some("a"), Some("b"), Some("c"), "both"),
            "Conflict"
        );
        assert_eq!(decision(None, Some("a"), None, "both"), "Download");
        assert_eq!(decision(None, Some("a"), None, "upload"), "Skipped");
        assert_eq!(decision(Some("a"), None, None, "both"), "Upload");
        assert_eq!(decision(Some("a"), Some("a"), None, "both"), "Matched");
    }
}
