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
    #[serde(default)]
    include: String,
    #[serde(default)]
    exclude: String,
    #[serde(default)]
    maximum: u64,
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
fn included(pair: &Pair, name: &str, size: u64) -> bool {
    let ext = Path::new(name)
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or("");
    let accepts = |s: &str| {
        s.split(',')
            .map(|e| e.trim().trim_start_matches('.'))
            .any(|e| !e.is_empty() && e.eq_ignore_ascii_case(ext))
    };
    (pair.include.trim().is_empty() || accepts(&pair.include))
        && !accepts(&pair.exclude)
        && (pair.maximum == 0 || size <= pair.maximum.saturating_mul(1048576))
}
fn check_dir(s: &App, p: &Path, scheduled: bool) -> R<()> {
    if (!scheduled && !s.allowed.lock().unwrap().contains(p))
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
        return Err("Choose a folder outside Rivlea’s profile.".into());
    }
    Ok(())
}
async fn compare(s: &App, uid: &str, p: &Pair, scheduled: bool) -> R<(Val, Vec<Job>, String, Val)> {
    s.validate(uid)?;
    check_dir(s, &p.source, scheduled)?;
    if p.include.len() > 256 || p.exclude.len() > 256 {
        return Err("Use a shorter extension filter.".into());
    }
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
            || !std::fs::symlink_metadata(&path).is_ok_and(|m| {
                std::os::windows::fs::MetadataExt::file_attributes(&m) & (1024 | 2 | 4) == 0
            })
            || !automation::eligible(&path)
        {
            item.duplicate = true;
            continue;
        }
        if !included(p, &name, path.metadata().map_err(err)?.len()) {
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
                || !included(p, name, download::size(f))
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
            if scheduled {
                base[k] = json!(l.or(r))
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
        let (result, jobs, key, baseline) = compare(&s, &uid, &pair, false).await?;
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
        check_dir(&s, &pair.source, false)?;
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
        apply(&s, &app, jobs, key, baseline)?;
        Ok(result)
    })
    .await
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct Schedule {
    id: String,
    pair: Pair,
    canonical: PathBuf,
    minutes: i64,
    enabled: bool,
    last: i64,
    next: i64,
    summary: String,
    queued: usize,
}
fn saved(s: &App, u: &str) -> R<Vec<Schedule>> {
    let v = s.db.read(&format!("syncPairs:{u}"));
    if v.is_null() {
        Ok(vec![])
    } else {
        serde_json::from_value(v).map_err(err)
    }
}
fn persist(s: &App, u: &str, pairs: &[Schedule]) -> R<Val> {
    s.db.write(&format!("syncPairs:{u}"), json!(pairs))?;
    Ok(json!(pairs))
}
fn collision(a: &Path, b: &Path) -> bool {
    let a = a.to_string_lossy().to_lowercase();
    let b = b.to_string_lossy().to_lowercase();
    Path::new(&a).starts_with(&b) || Path::new(&b).starts_with(&a)
}
pub fn overlaps(s: &App, p: &Path) -> R<bool> {
    for user in s.db.profiles()? {
        for pair in saved(s, user["id"].as_str().unwrap_or(""))? {
            if collision(&pair.canonical, p) {
                return Ok(true);
            }
        }
    }
    Ok(false)
}
fn planning_blocked(report: &Val, initial: bool) -> Option<&'static str> {
    let rows = report["rows"].as_array()?;
    let conflicts = rows
        .iter()
        .filter(|r| {
            matches!(
                r["action"].as_str(),
                Some("Conflict" | "Local changed" | "Drive changed" | "Possible deletion")
            )
        })
        .count();
    if conflicts > 0 {
        return Some("Review changed files or possible deletions before resuming.");
    }
    if report["count"].as_u64().unwrap_or(0) > if initial { 250 } else { 50 } {
        return Some("Large change detected. Review the new copies manually.");
    }
    None
}
fn check_schedule(s: &App, uid: &str, v: &Schedule) -> R<()> {
    if v.pair
        .source
        .canonicalize()
        .map_err(|_| "Source folder is unavailable.")?
        != v.canonical
    {
        return Err("Folder location changed. Recreate this sync pair.".into());
    }
    check_dir(s, &v.pair.source, true)?;
    if automation::overlaps(s, uid, &v.pair.source)? {
        return Err("Remove the overlapping watch rule first.".into());
    }
    Ok(())
}
fn taken(s: &App, p: &Pair) -> bool {
    s.jobs.lock().unwrap().values().any(|j| {
        !j.finished() && (j.path.starts_with(&p.source) || (!j.download() && j.parent == p.parent))
    })
}
fn apply(s: &App, app: &AppHandle, mut jobs: Vec<Job>, key: String, base: Val) -> R<()> {
    let batch = uuid();
    for j in &mut jobs {
        j.batch = batch.clone();
    }
    if jobs.is_empty() {
        if s.db.read(&key) != base {
            s.db.write(&key, base)?
        }
    } else {
        queue::commit(s, app, jobs, Some((key, base)))?
    }
    Ok(())
}
#[tauri::command]
pub async fn sync_pairs(
    s: State<'_, App>,
    uid: String,
    action: String,
    id: String,
    pair: Option<Pair>,
    minutes: Option<i64>,
    digest: Option<String>,
) -> R<Val> {
    s.validate(&uid)?;
    if action == "list" {
        return Ok(json!(saved(&s, &uid)?));
    }
    if action == "schedule" {
        let p = pair.ok_or("Preview a folder pair first.")?;
        let minutes = minutes
            .filter(|n| matches!(n, 1 | 5 | 15 | 30 | 60 | 360 | 1440))
            .ok_or("Choose a schedule.")?;
        let resolved = p.source.canonicalize().map_err(err)?;
        let (report, _, base_key, base) = compare(&s, &uid, &p, false).await?;
        if digest.as_deref().is_none() || report["digest"].as_str() != digest.as_deref() {
            return Err("Contents changed. Preview again.".into());
        }
        if let Some(e) = planning_blocked(&report, true) {
            return Err(e.into());
        }
        let v = Schedule {
            id: uuid(),
            pair: p,
            canonical: resolved,
            minutes,
            enabled: true,
            last: 0,
            next: now(),
            summary: "Waiting for two stable scans".into(),
            queued: 0,
        };
        let _guard = s.automation.lock().unwrap();
        s.validate(&uid)?;
        check_schedule(&s, &uid, &v)?;
        let mut pairs = saved(&s, &uid)?;
        if pairs.len() >= 16
            || overlaps(&s, &v.canonical)?
            || pairs.iter().any(|r| r.pair.parent == v.pair.parent)
        {
            return Err(
                "Choose separate local and Drive folders for each sync pair. Limit 16 per account."
                    .into(),
            );
        }
        for user in s.db.profiles()? {
            if automation::overlaps(&s, user["id"].as_str().unwrap_or(""), &v.pair.source)? {
                return Err("Remove the overlapping watch rule before scheduling.".into());
            }
        }
        s.db.write(&base_key, base)?;
        pairs.push(v);
        return persist(&s, &uid, &pairs);
    }
    let _guard = s.automation.lock().unwrap();
    s.validate(&uid)?;
    let mut pairs = saved(&s, &uid)?;
    let pos = pairs
        .iter()
        .position(|p| p.id == id)
        .ok_or("Pair not found.")?;
    let v = &mut pairs[pos];
    match action.as_str() {
        "pause" => {
            v.enabled = false;
            v.summary = "Paused".into();
            v.next = 0;
        }
        "resume" | "now" => {
            check_schedule(&s, &uid, v)?;
            v.enabled = true;
            v.next = now();
            v.summary = "Waiting for stable files".into();
        }
        "review" => {
            check_schedule(&s, &uid, v)?;
            s.allowed.lock().unwrap().insert(v.pair.source.clone());
            return Ok(json!(v.pair));
        }
        "remove" => {
            pairs.remove(pos);
        }
        _ => return Err("Invalid pair action.".into()),
    }
    persist(&s, &uid, &pairs)
}
fn current(s: &App, uid: &str, snap: &Schedule) -> R<bool> {
    Ok(s.db.read("active") == uid
        && saved(s, uid)?
            .iter()
            .any(|p| p.id == snap.id && p.enabled && p.next == snap.next))
}
async fn run_one(s: &App, app: &AppHandle, uid: &str, snap: &Schedule) -> R<(usize, String)> {
    check_schedule(s, uid, snap)?;
    if taken(s, &snap.pair) {
        return Ok((0, "Waiting for transfers".into()));
    }
    let (first, jobs, first_key, first_base) = compare(s, uid, &snap.pair, true).await?;
    if let Some(e) = planning_blocked(&first, snap.last == 0) {
        return Err(e.into());
    }
    let (report, jobs, key, base) = if jobs.is_empty() {
        // No copy planned. One scan is enough to establish matches.
        let _guard = s.automation.lock().unwrap();
        if !current(s, uid, snap)? {
            return Err("Pair changed.".into());
        }
        check_schedule(s, uid, snap)?;
        apply(s, app, jobs, first_key, first_base)?;
        return Ok((0, "Up to date · eligible files only".into()));
    } else {
        tokio::time::sleep(Duration::from_secs(12)).await;
        if !current(s, uid, snap)? {
            return Err("Pair changed.".into());
        }
        check_schedule(s, uid, snap)?;
        compare(s, uid, &snap.pair, true).await?
    };
    if report["digest"] != first["digest"] {
        return Ok((0, "Files still changing · will retry".into()));
    }
    let _guard = s.automation.lock().unwrap();
    if !current(s, uid, snap)? {
        return Err("Pair changed.".into());
    }
    check_schedule(s, uid, snap)?;
    if taken(s, &snap.pair) {
        return Ok((0, "Waiting for transfers".into()));
    }
    let n = jobs.len();
    apply(s, app, jobs, key, base)?;
    Ok((n, format!("{n} queued · check Transfers")))
}
pub async fn scheduler(app: AppHandle) {
    loop {
        tokio::time::sleep(Duration::from_secs(12)).await;
        let s = app.state::<App>();
        let active = s.db.read("active");
        let Some(uid) = active.as_str().filter(|u| !u.is_empty()) else {
            continue;
        };
        let Ok(schedules) = saved(&s, uid) else {
            continue;
        };
        for v in schedules
            .into_iter()
            .filter(|r| r.enabled && r.next <= now())
        {
            if !current(&s, uid, &v).unwrap_or(false) {
                continue;
            }
            let result = tasks::run(&app, &s, "Sync", "Scheduled folder comparison", 0, async {
                let (n, msg) = run_one(&s, &app, uid, &v).await?;
                Ok(json!({"n":n,"msg":msg}))
            })
            .await;
            let _guard = s.automation.lock().unwrap();
            if !current(&s, uid, &v).unwrap_or(false) {
                continue;
            }
            let Ok(mut pairs) = saved(&s, uid) else {
                continue;
            };
            let Some(p) = pairs.iter_mut().find(|p| p.id == v.id) else {
                continue;
            };
            p.last = now();
            match result {
                Ok(summary) => {
                    p.queued = summary["n"].as_u64().unwrap_or(0) as usize;
                    p.summary = summary["msg"]
                        .as_str()
                        .unwrap_or("Scan finished")
                        .to_string();
                    p.next = p.last + p.minutes * 60000
                }
                Err(e) => {
                    p.queued = 0;
                    p.enabled = false;
                    p.next = 0;
                    p.summary = if e.starts_with("Review changed") || e.starts_with("Large change")
                    {
                        e
                    } else {
                        "Scan interrupted. Check the account and folders, then review and resume."
                            .into()
                    };
                }
            }
            if persist(&s, uid, &pairs).is_ok() {
                let _ = app.emit("sync-changed", ());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn automatic_guards() {
        let p = Pair {
            source: PathBuf::new(),
            parent: "root".into(),
            mode: "both".into(),
            include: "jpg,pdf".into(),
            exclude: "PDF".into(),
            maximum: 1,
        };
        assert!(included(&p, "Image.JPG", 1048576));
        assert!(!included(&p, "Image.jpg", 1048577));
        assert!(!included(&p, "file.pdf", 3));
        assert!(!included(&p, "file.zip", 3));
        assert!(collision(Path::new("D:/a"), Path::new("d:/A/child")));
        assert!(!collision(Path::new("D:/a"), Path::new("D:/AA")));
        assert!(planning_blocked(
            &json!({"rows":[{"action":"Possible deletion"}],"count":0}),
            false
        )
        .is_some());
        assert!(planning_blocked(&json!({"rows":[],"count":51}), false).is_some());
        assert!(planning_blocked(&json!({"rows":[],"count":2}), false).is_none());
    }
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
