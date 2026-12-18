use crate::{drive::Access, *};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::watch;

#[derive(Default, Clone, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub batch: String,
    pub owner: String,
    pub created: i64,
    pub name: String,
    pub kind: String,
    pub state: String,
    pub error: String,
    pub size: u64,
    pub done: u64,
    pub speed: u64,
    pub path: PathBuf,
    pub modified: u64,
    pub start_at: i64,
    pub replacement: String,
    pub original: u64,
    pub media: Val,
    pub percent: f64,
    pub estimate: u64,
    pub parent: String,
    pub depends: String,
    pub remote: String,
    pub link: String,
    pub access: Access,
    pub copy: bool,
    pub format: String,
    pub checksum: String,
    pub sync_kib: u64,
    pub sync_guard: Option<crate::sync::Guard>,
    #[serde(skip)]
    pub control: Option<watch::Sender<String>>,
}

fn reserve(
    gates: &mut HashMap<String, tokio::time::Instant>,
    batch: &str,
    now: tokio::time::Instant,
    bytes: usize,
    kib: u64,
) -> tokio::time::Instant {
    if kib == 0 || batch.is_empty() || bytes == 0 {
        return now;
    }
    gates.retain(|_, until| *until > now);
    let end = gates.entry(batch.to_owned()).or_insert(now);
    *end += Duration::from_secs_f64(bytes as f64 / (kib as f64 * 1024.));
    *end
}
#[test]
fn limits_pool_both_directions_without_throttling_another_pair() {
    use tokio::time::Instant;
    let now = Instant::now();
    let mut slots = HashMap::new();
    assert_eq!(
        reserve(&mut slots, "A", now, 131072, 128),
        now + Duration::from_secs(1)
    );
    assert_eq!(
        reserve(&mut slots, "A", now, 65536, 128),
        now + Duration::from_millis(1500)
    );
    assert_eq!(
        reserve(&mut slots, "B", now, 65536, 128),
        now + Duration::from_millis(500)
    );
    assert_eq!(reserve(&mut slots, "C", now, 65536, 0), now);
    assert_eq!(
        reserve(&mut slots, "A", now + Duration::from_secs(2), 131072, 128),
        now + Duration::from_secs(3)
    );
    assert_eq!(slots.len(), 1);
}
impl Job {
    pub fn next_sync_slot(&self, s: &App, len: usize) -> tokio::time::Instant {
        let now = tokio::time::Instant::now();
        if self.sync_kib == 0 || self.sync_guard.is_none() {
            return now;
        }
        reserve(
            &mut s.sync_gates.lock().unwrap(),
            &self.batch,
            now,
            len,
            self.sync_kib,
        )
    }
    pub fn new(u: &str, kind: &str, n: &str) -> Self {
        Self {
            id: uuid(),
            owner: u.into(),
            created: now(),
            name: n.into(),
            kind: kind.into(),
            state: "Queued".into(),
            ..Default::default()
        }
    }
    pub fn finished(&self) -> bool {
        matches!(&*self.state, "Completed" | "Cancelled")
    }
    pub fn download(&self) -> bool {
        self.kind == "download"
    }
    pub fn persist(&self, s: &App, app: &AppHandle) -> R<()> {
        let mut jobs = s.jobs.lock().unwrap();
        save(&s.db.conn(), self)?;
        jobs.insert(self.id.clone(), self.clone());
        drop(jobs);
        app.emit("transfer", self).map_err(err)
    }
    pub fn status(&mut self, s: &App, app: &AppHandle, state: &str) -> R<()> {
        self.state = state.into();
        self.persist(s, app)
    }
}
fn save(c: &rusqlite::Connection, j: &Job) -> R<()> {
    c.execute(
        "INSERT OR REPLACE INTO transfers VALUES(?,?,?,?)",
        params![
            j.id,
            j.owner,
            j.created,
            serde_json::to_string(j).map_err(err)?
        ],
    )
    .map_err(err)?;
    Ok(())
}
pub fn restore(db: &db::Db) -> R<HashMap<String, Job>> {
    let mut jobs = HashMap::new();
    for val in db.rows("SELECT payload FROM transfers WHERE owner<>?", "")? {
        let mut j: Job = serde_json::from_value(val).map_err(err)?;
        if !j.finished() && !matches!(&*j.state, "Paused" | "Failed") {
            j.state = "Queued".into();
            j.speed = 0;
            save(&db.conn(), &j)?
        }
        jobs.insert(j.id.clone(), j);
    }
    Ok(jobs)
}
pub fn enqueue(s: &App, app: &AppHandle, items: Vec<Job>) -> R<()> {
    commit(s, app, items, None)
}
pub fn commit(s: &App, app: &AppHandle, items: Vec<Job>, setting: Option<(String, Val)>) -> R<()> {
    commit_run(s, app, items, setting, None)
}
pub fn commit_run(
    s: &App,
    app: &AppHandle,
    items: Vec<Job>,
    setting: Option<(String, Val)>,
    run: Option<(&str, &str)>,
) -> R<()> {
    if items.is_empty() {
        return Err("No files were selected.".into());
    }
    {
        let mut jobs = s.jobs.lock().unwrap();
        let mut db = s.db.conn();
        let tx = db.transaction().map_err(err)?;
        for j in &items {
            save(&tx, j)?
        }
        if let Some((rule, title)) = run {
            let owner = &items[0].owner;
            let ids = items.iter().map(|j| &j.id).collect::<Vec<_>>();
            tx.execute(
                "INSERT INTO workflow_runs(id,owner,rule,created,jobs,summary) VALUES(?,?,?,?,?,?)",
                params![uuid(), owner, rule, now(), json!(ids).to_string(), title],
            )
            .map_err(err)?;
            tx.execute("DELETE FROM workflow_runs WHERE owner=?1 AND id NOT IN (SELECT id FROM workflow_runs WHERE owner=?1 ORDER BY created DESC LIMIT 200)",[owner]).map_err(err)?;
        }
        if let Some((k, v)) = setting {
            tx.execute(
                "INSERT OR REPLACE INTO settings VALUES(?,?)",
                params![k, v.to_string()],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)?;
        for j in items {
            jobs.insert(j.id.clone(), j);
        }
    }
    s.wake.notify_one();
    app.emit("changed", ()).map_err(err)
}
pub fn control(s: &App, app: &AppHandle, u: &str, id: &str, action: &str) -> R<()> {
    let mut jobs = s.jobs.lock().unwrap();
    let j = jobs
        .get_mut(id)
        .filter(|j| j.owner == u && !j.finished())
        .ok_or("Transfer has already finished.")?;
    let next = match action {
        "pause" => "Paused",
        "cancel" => "Cancelled",
        "resume" | "retry" => "Queued",
        _ => return Err("Invalid transfer action.".into()),
    };
    if let Some(c) = &j.control {
        c.send(next.into()).map_err(err)?;
        return Ok(());
    }
    j.state = next.into();
    j.error.clear();
    j.speed = 0;
    if next == "Cancelled" {
        cleanup(j, s)
    }
    save(&s.db.conn(), j)?;
    app.emit("transfer", &*j).map_err(err)?;
    drop(jobs);
    s.wake.notify_one();
    Ok(())
}
fn cleanup(j: &Job, s: &App) {
    let _ = security::remove(&format!("session/{}", j.id));
    if j.download() {
        let _ = std::fs::remove_file(download::part(j));
    }
    if j.path.starts_with(s.dir.join("paste")) {
        let _ = std::fs::remove_file(&j.path);
    }
    if !j.media.is_null() {
        let _ = std::fs::remove_file(media::output(s, j));
    }
}
pub fn stamp(p: &Path) -> R<u64> {
    Ok(p.metadata()
        .map_err(|_| "Source file is missing. Restore it and retry.")?
        .modified()
        .map_err(err)?
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_nanos() as u64)
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub parent: String,
    pub group: String,
    pub copy: bool,
    pub access: Access,
    pub media: Val,
}
pub fn plan(s: &App, u: &str, paths: Vec<PathBuf>, o: Options) -> R<Vec<Job>> {
    plan_inner(s, u, paths, o, false)
}
pub(super) fn plan_watch(s: &App, u: &str, paths: Vec<PathBuf>, o: Options) -> R<Vec<Job>> {
    plan_inner(s, u, paths, o, true)
}
fn plan_inner(s: &App, u: &str, paths: Vec<PathBuf>, o: Options, watch: bool) -> R<Vec<Job>> {
    security::id(&o.parent)?;
    o.access.validate()?;
    let prefs = s.db.read("prefs");
    let mut items = Vec::new();
    let mut dirs = HashMap::<PathBuf, String>::new();
    let mut seen = std::collections::HashSet::new();
    let batch = uuid();
    let mut top = String::new();
    if !o.group.is_empty() {
        let mut j = Job::new(u, "folder", security::name(&o.group)?);
        j.batch = batch.clone();
        j.parent = o.parent.clone();
        top = j.id.clone();
        items.push(j);
    }
    if paths.is_empty() {
        return Err("Select at least one file.".into());
    }
    if !watch {
        let shelf = s.shelf.lock().unwrap();
        let grants = s.allowed.lock().unwrap();
        if paths
            .iter()
            .any(|p| !grants.contains(p) && !shelf.contains(p))
        {
            return Err("Select files using the picker, clipboard or drop zone first.".into());
        }
    }
    let selected = paths.clone();
    for root in paths {
        for entry in walkdir::WalkDir::new(&root)
            .follow_links(false)
            .follow_root_links(false)
        {
            let e =
                entry.map_err(|_| "Unable to read this folder. Check your file permissions.")?;
            if e.path_is_symlink()
                || std::os::windows::fs::MetadataExt::file_attributes(
                    &std::fs::symlink_metadata(e.path()).map_err(err)?,
                ) & 1024
                    != 0
            {
                return Err(
                    "Symbolic links are not uploaded. Select their target files directly.".into(),
                );
            }
            let p = e.into_path();
            if p.is_file() && crate::auth::client_file(&p) {
                return Err("This selection includes an OAuth credentials file. Exclude it from uploads. Use Connect Drive to import it locally.".into());
            }
            if !seen.insert(p.clone()) {
                continue;
            }
            let dir = p.is_dir();
            if !dir && !p.is_file() {
                return Err("Only regular files and folders can be uploaded.".into());
            }
            let mut j = Job::new(
                u,
                if dir { "folder" } else { "upload" },
                &p.file_name()
                    .ok_or("Select a folder inside the drive.")?
                    .to_string_lossy(),
            );
            j.parent = o.parent.clone();
            j.depends = p.parent().and_then(|d| dirs.get(d)).unwrap_or(&top).clone();
            j.batch = batch.clone();
            if dir {
                dirs.insert(p.clone(), j.id.clone());
            } else {
                j.modified = stamp(&p)?;
                j.size = p.metadata().map_err(err)?.len();
                j.original = j.size;
                if prefs["duplicates"] == "prevent"
                    && s.jobs
                        .lock()
                        .unwrap()
                        .values()
                        .any(|v| v.owner == u && v.path == p && !v.finished())
                {
                    return Err(format!("{} is already queued.", j.name));
                }
                if o.media["enabled"] == true {
                    media::configure(&mut j, &p, &o.media)?
                }
                if top.is_empty() {
                    j.access = o.access.clone();
                    j.copy = o.copy;
                }
            }
            j.path = p;
            items.push(j)
        }
    }
    if !top.is_empty() {
        let mut j = Job::new(u, "link", &o.group);
        j.batch = batch;
        j.depends = top;
        j.access = o.access;
        j.copy = o.copy;
        items.push(j)
    }
    if !watch {
        let mut grants = s.allowed.lock().unwrap();
        for path in selected {
            grants.remove(&path);
        }
    }
    Ok(items)
}
fn ready(j: &Job, jobs: &HashMap<String, Job>) -> Option<Result<String, String>> {
    if j.depends.is_empty() {
        return Some(Ok(j.parent.clone()));
    }
    let check = |v: &&Job| {
        if j.kind == "link" {
            v.batch == j.batch && v.id != j.id
        } else {
            v.id == j.depends
        }
    };
    if jobs
        .values()
        .filter(check)
        .any(|x| matches!(&*x.state, "Cancelled" | "Failed"))
    {
        return Some(Err(
            "A required transfer failed or was cancelled. Check the batch before retrying.".into(),
        ));
    }
    if jobs.values().filter(check).any(|x| x.state != "Completed") {
        return None;
    }
    Some(
        jobs.get(&j.depends)
            .map(|v| v.remote.clone())
            .ok_or("Missing parent folder.".into()),
    )
}
pub async fn schedule(app: AppHandle) {
    let s = app.state::<App>();
    loop {
        tokio::select! {_=s.wake.notified()=>{},_=tokio::time::sleep(Duration::from_secs(5))=>{}}
        let prefs = s.db.read("prefs");
        let mut jobs = s.jobs.lock().unwrap();
        for down in [false, true] {
            let limit = prefs[if down { "downloads" } else { "uploads" }]
                .as_u64()
                .unwrap_or(3)
                .clamp(1, 8) as usize;
            let active = jobs
                .values()
                .filter(|j| j.download() == down && j.control.is_some())
                .count();
            let cutoff = now();
            let mut ids = jobs
                .values()
                .filter(|v| {
                    v.state == "Queued"
                        && v.start_at <= cutoff
                        && v.control.is_none()
                        && v.download() == down
                })
                .filter_map(|v| ready(v, &jobs).map(|parent| (v.created, v.id.clone(), parent)))
                .collect::<Vec<_>>();
            ids.sort_by_key(|v| v.0);
            for (_, id, parent) in ids.into_iter().take(limit.saturating_sub(active)) {
                let j = jobs.get_mut(&id).unwrap();
                let (tx, rx) = watch::channel(String::new());
                j.control = Some(tx);
                j.state = "Preparing".into();
                tauri::async_runtime::spawn(run(app.clone(), j.clone(), rx, parent));
            }
        }
    }
}
async fn transfer(s: &App, a: &AppHandle, j: &mut Job, parent: &str) -> R<()> {
    crate::sync::preflight(s, j, parent).await?;
    if j.download() {
        return download::run(s, a, j).await;
    }
    if j.kind == "folder" {
        if j.remote.is_empty() {
            j.remote = drive::folder(s, &j.owner, parent, &j.name).await?["id"]
                .as_str()
                .ok_or("Drive returned no folder ID.")?
                .into()
        }
        return Ok(());
    }
    if j.kind == "link" {
        j.remote = parent.into()
    } else if j.remote.is_empty() {
        upload::run(s, a, j, parent).await?
    }
    j.status(s, a, "Processing")?;
    if !j.checksum.is_empty() {
        upload::verify(s, j).await?
    }
    drive::grant(s, &j.owner, &j.remote, &j.access).await?;
    let file = drive::get(s, &j.owner, &j.remote).await?;
    j.link = file["webViewLink"]
        .as_str()
        .ok_or("Uploaded, but Drive didn't supply a sharing link. Retry to request it again.")?
        .into();
    Ok(())
}
async fn run(a: AppHandle, mut j: Job, mut rx: watch::Receiver<String>, parent: R<String>) {
    let s = a.state::<App>();
    let mut tries = 0;
    let max = s.db.read("prefs")["retry"].as_u64().unwrap_or(4).min(8);
    let result: R<()> = loop {
        let Ok(ref dest) = parent else {
            break parent.map(|_| ());
        };
        j.error.clear();
        j.speed = 0;
        if let Err(e) = j.status(&s, &a, "Preparing") {
            break Err(e);
        }
        let v =
            tokio::select! {biased; _=rx.changed()=>break Ok(()), v=transfer(&s,&a,&mut j,dest)=>v};
        match v {
            Err(e) if e.starts_with("Temporary") && tries < max => {
                j.error = e;
                tries += 1;
                if let Err(e) = j.status(&s, &a, "Retrying") {
                    break Err(e);
                }
                tokio::select! {_=rx.changed()=>break Ok(()),_=tokio::time::sleep(Duration::from_secs(1<<tries))=>{}}
            }
            other => break other,
        }
    };
    let signal = rx.borrow().clone();
    j.control = None;
    j.speed = 0;
    if !signal.is_empty() {
        j.state = signal
    } else if let Err(e) = result {
        j.state = "Failed".into();
        j.error = e;
        log_error(&s, "transfer failed")
    } else {
        j.state = "Completed".into();
        j.done = j.size;
    }
    if j.finished() {
        cleanup(&j, &s)
    }
    if let Err(e) = j.persist(&s, &a) {
        // A disk error must not leave a phantom worker occupying a queue slot.
        j.state = "Failed".into();
        j.error = format!("Could not save transfer state. {e}");
        s.jobs.lock().unwrap().insert(j.id.clone(), j.clone());
        let _ = a.emit("transfer", &j);
        let _ = a.emit("problem", e);
    }
    s.wake.notify_one();
    if j.state == "Completed" && j.copy && !j.link.is_empty() && s.db.read("active") == j.owner {
        let _clipboard = s.clipboard.lock().await;
        let links = {
            let jobs = s.jobs.lock().unwrap();
            let mut all = jobs
                .values()
                .filter(|x| x.batch == j.batch && x.copy && !x.link.is_empty())
                .collect::<Vec<_>>();
            all.sort_by_key(|x| x.created);
            all.iter()
                .map(|v| v.link.as_str())
                .collect::<Vec<_>>()
                .join("\r\n")
        };
        if let Err(e) = native::copy(&links) {
            let _ = a.emit("problem", e);
        } else {
            let _ = a.emit("copied", &j.owner);
        }
    }
    if matches!(&*j.state, "Completed" | "Failed")
        && j.kind != "folder"
        && s.db.read("prefs")["notifications"] != false
    {
        if a.notification()
            .builder()
            .title(format!("Rivlea · {}", j.state))
            .body(&j.name)
            .show()
            .is_err()
        {
            log_error(&s, "toast unavailable")
        }
    }
}
pub struct Rate {
    at: std::time::Instant,
    bytes: u64,
}
impl Rate {
    pub fn new(j: &Job) -> Self {
        Self {
            at: std::time::Instant::now(),
            bytes: j.done,
        }
    }
    pub fn tick(&mut self, s: &App, a: &AppHandle, j: &mut Job) -> R<()> {
        let t = self.at.elapsed().as_secs_f64();
        if t >= 0.4 || j.done == j.size {
            j.speed = (j.done.saturating_sub(self.bytes) as f64 / t.max(0.001)) as u64;
            self.at = std::time::Instant::now();
            self.bytes = j.done;
            j.persist(s, a)?
        }
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery() {
        let dir = std::env::temp_dir().join(uuid());
        let mut j = Job::new("test", "upload", "binary.bin");
        j.state = "Uploading".into();
        j.start_at = now() + 3600000;
        j.done = 262144;
        j.size = 1048576;
        let mut paused = Job::new("test", "download", "binary.bin");
        paused.state = "Paused".into();
        {
            let d = db::Db::open(&dir).unwrap();
            save(&d.conn(), &j).unwrap();
            save(&d.conn(), &paused).unwrap();
        }
        {
            let d = db::Db::open(&dir).unwrap();
            let q = restore(&d).unwrap();
            assert_eq!(q[&j.id].state, "Queued");
            assert_eq!(q[&j.id].done, 262144);
            assert_eq!(q[&j.id].start_at, j.start_at);
            assert_eq!(q[&paused.id].state, "Paused");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn barrier() {
        let mut jobs = HashMap::new();
        let mut top = Job::new("a", "folder", "set");
        top.remote = "real".into();
        top.state = "Completed".into();
        let mut link = Job::new("a", "link", "set");
        link.depends = top.id.clone();
        jobs.insert(top.id.clone(), top);
        let mut file = Job::new("a", "upload", "pic");
        file.state = "Uploading".into();
        jobs.insert(file.id.clone(), file.clone());
        assert!(ready(&link, &jobs).is_none());
        file.state = "Completed".into();
        jobs.insert(file.id.clone(), file);
        assert_eq!(ready(&link, &jobs).unwrap().unwrap(), "real");
    }
}
