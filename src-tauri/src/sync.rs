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
    #[serde(default)]
    bandwidth: u64,
    #[serde(default)]
    recursive: bool,
    #[serde(default)]
    propagate: bool,
    #[serde(default)]
    omit: String,
    #[serde(default)]
    contains: String,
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
        (None, Some(_)) if mode != "upload" && mode != "mirror" => "Download",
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
        && name.to_lowercase().contains(&pair.contains.to_lowercase())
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
#[derive(Clone, Default, serde::Deserialize, serde::Serialize)]
pub struct Guard {
    root: PathBuf,
    canonical: PathBuf,
    local: Option<String>,
    remote: Option<String>,
    both: bool,
}
fn safe_child(name: &str) -> bool {
    !name.is_empty() && name == security::local(name) && automation::eligible(Path::new(name))
}
fn permits_folder(pair: &Pair, name: &str) -> bool {
    pair.recursive
        && safe_child(name)
        && !pair
            .omit
            .split(',')
            .any(|v| v.trim().eq_ignore_ascii_case(name))
}
fn checked_parent(root: &Path, canonical: &Path, path: &Path, create: bool) -> R<()> {
    if !automation::regular(root) || root.canonicalize().map_err(err)? != canonical {
        return Err("The local folder has moved. Compare again.".into());
    }
    let relative = path
        .parent()
        .ok_or("Missing folder.")?
        .strip_prefix(root)
        .map_err(err)?;
    let mut dir = root.to_owned();
    for part in relative.components() {
        let std::path::Component::Normal(name) = part else {
            return Err("Invalid folder.".into());
        };
        dir.push(name);
        if create && !dir.exists() {
            if let Err(e) = std::fs::create_dir(&dir) {
                if e.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err(err(e));
                }
            }
        }
        if !dir.is_dir()
            || !automation::regular(&dir)
            || !dir.canonicalize().map_err(err)?.starts_with(canonical)
        {
            return Err("Sync will not follow a shortcut or junction.".into());
        }
    }
    Ok(())
}
async fn hash_local(path: &Path) -> R<(String, u64, u64)> {
    let stamp = queue::stamp(path)?;
    let mut f = tokio::fs::File::open(path).await.map_err(err)?;
    let size = f.metadata().await.map_err(err)?.len();
    let mut h = Md5::new();
    let mut buf = vec![0; 262144];
    loop {
        let n = f.read(&mut buf).await.map_err(err)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    if stamp != queue::stamp(path)? || size != path.metadata().map_err(err)?.len() {
        return Err("A file changed. Wait for writing to finish and compare again.".into());
    }
    Ok((
        h.finalize().iter().map(|v| format!("{v:02x}")).collect(),
        stamp,
        size,
    ))
}
pub async fn preflight(s: &App, j: &Job, parent: &str) -> R<()> {
    let Some(g) = &j.sync_guard else {
        return Ok(());
    };
    checked_parent(&g.root, &g.canonical, &j.path, j.download())?;
    if j.kind == "folder" && (!j.path.is_dir() || !automation::regular(&j.path)) {
        return Err("Local directory changed. Compare again.".into());
    }
    if !j.remote.is_empty() && !j.download() {
        return Ok(());
    }
    if let Some(expected) = &g.local {
        if !desk::valid(&j.path) || hash_local(&j.path).await?.0 != *expected {
            return Err("Local file changed since review. Compare again.".into());
        }
    } else if j.download() && j.path.try_exists().map_err(err)? {
        return Err("A destination file appeared after review. Compare again.".into());
    }
    if j.download() {
        let tmp = download::part(j);
        if tmp.try_exists().map_err(err)? && !automation::regular(&tmp) {
            return Err("Unsafe partial download.".into());
        }
        let current = drive::get(s, &j.owner, &j.remote).await?;
        if current["trashed"] == true
            || (j.parent != "root"
                && !current["parents"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|x| x == &j.parent)))
            || current["md5Checksum"] != j.checksum
            || current["name"] != j.name
        {
            return Err("Drive file changed since review. Compare again.".into());
        }
    } else if !j.replacement.is_empty() {
        let current = drive::get(s, &j.owner, &j.replacement).await?;
        if current["trashed"] == true
            || (j.parent != "root"
                && !current["parents"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|x| x == &j.parent)))
            || current["md5Checksum"].as_str() != g.remote.as_deref()
            || current["name"] != j.name
        {
            return Err("Drive file changed. Review its current revision first.".into());
        }
    } else {
        let q = format!(
            "trashed=false and '{}' in parents and name = '{}'",
            security::id(parent)?,
            drive::escape(&j.name)
        );
        let result = drive::list(s, &j.owner, &q, "name", "").await?;
        if result["incompleteSearch"] == true
            || !result["files"].as_array().is_some_and(Vec::is_empty)
        {
            return Err("Drive destination changed after review. Compare again.".into());
        }
    }
    Ok(())
}
pub async fn finish_download(j: &Job, tmp: &Path) -> R<bool> {
    let Some(g) = &j.sync_guard else {
        return Ok(false);
    };
    checked_parent(&g.root, &g.canonical, &j.path, false)?;
    if let Some(expected) = &g.local {
        if !desk::valid(&j.path) || hash_local(&j.path).await?.0 != *expected {
            return Err("Local file changed during download. Both originals were kept.".into());
        }
        // A hard link keeps the old bytes even after the same-volume atomic rename.
        let dir = j.path.parent().ok_or("Missing destination.")?;
        let saved = if g.both {
            dir.join(version_name(
                &j.name,
                "local",
                j.id.get(..8).ok_or("Invalid job identifier.")?,
            ))
        } else {
            let d = dir.join(".rivlea-versions");
            if !d.exists() {
                std::fs::create_dir(&d).map_err(err)?;
            }
            if !automation::regular(&d) || !d.is_dir() {
                return Err("Unsafe recovery folder.".into());
            }
            d.join(version_name(
                &j.name,
                "previous",
                j.id.get(..8).ok_or("Invalid job identifier.")?,
            ))
        };
        std::fs::hard_link(&j.path,&saved).map_err(|_|"Unable to preserve the local version. Use an NTFS folder and check for name collisions.")?;
        std::fs::rename(tmp, &j.path).map_err(err)?;
    } else {
        std::fs::hard_link(tmp, &j.path).map_err(|_| {
            "Could not reserve this download name. Check for new files and use NTFS."
        })?;
    }
    Ok(true)
}
fn backup_status(tree: &BTreeMap<String, Item>, dest: &str, value: &str) -> &'static str {
    match tree.get(&dest.to_lowercase()) {
        Some(t) if !t.blocked && t.cloud.as_ref().is_some_and(|c| c["md5Checksum"] == value) => {
            "Backed up"
        }
        Some(_) => "Name collision",
        None if dest.chars().count() > 160 => "Name collision",
        None => "Backup",
    }
}
fn version_name(n: &str, kind: &str, suffix: &str) -> String {
    let (stem, extension) = n.rfind('.').map(|i| n.split_at(i)).unwrap_or((n, ""));
    format!("{stem} ({kind} {suffix}){extension}")
}
#[derive(Default)]
struct Item {
    name: String,
    local: Option<(String, u64, u64)>,
    dir: bool,
    cloud: Option<Val>,
    blocked: bool,
}
fn protect_name(slot: &mut Item, name: &str) {
    if !slot.name.is_empty() && slot.name != name {
        slot.blocked = true;
    }
    slot.name = name.to_owned();
}
struct Level {
    path: PathBuf,
    prefix: String,
    local: bool,
    remote: Option<String>,
    depends: String,
    depth: u8,
}
async fn scan_local(
    level: &Level,
    p: &Pair,
    tree: &mut BTreeMap<String, Item>,
    canonical: &Path,
) -> R<()> {
    if !level.local {
        return Ok(());
    }
    let mut dir = tokio::fs::read_dir(&level.path).await.map_err(err)?;
    while let Some(e) = dir.next_entry().await.map_err(err)? {
        if tree.len() >= 2000 {
            return Err("Use directories with at most 2,000 entries.".into());
        }
        let name = e.file_name().to_string_lossy().into_owned();
        let path = e.path();
        let f = tree.entry(name.to_lowercase()).or_default();
        protect_name(f, &name);
        let m = std::fs::symlink_metadata(&path).map_err(err)?;
        if f.dir
            || f.local.is_some()
            || !safe_child(&name)
            || !desk::valid(&path)
            || std::os::windows::fs::MetadataExt::file_attributes(&m) & (1024 | 2 | 4) != 0
            || !path.canonicalize().map_err(err)?.starts_with(canonical)
        {
            f.blocked = true;
            continue;
        }
        if m.is_dir() {
            f.dir = true;
        } else if m.is_file() && included(p, &name, m.len()) {
            f.local = Some(hash_local(&path).await?)
        } else {
            f.blocked = true
        }
    }
    Ok(())
}
async fn scan_cloud(
    s: &App,
    uid: &str,
    level: &Level,
    p: &Pair,
    tree: &mut BTreeMap<String, Item>,
) -> R<()> {
    let Some(parent) = &level.remote else {
        return Ok(());
    };
    let mut cursor = String::new();
    for page in 0..20 {
        let result = drive::list(
            s,
            uid,
            &format!("trashed = false and '{}' in parents", security::id(parent)?),
            "name",
            &cursor,
        )
        .await?;
        if result["incompleteSearch"] == true {
            return Err("Incomplete Drive results. No changes made.".into());
        }
        for v in result["files"]
            .as_array()
            .ok_or("Drive listing unavailable.")?
        {
            let name = v["name"].as_str().ok_or("Missing file name.")?;
            let f = tree.entry(name.to_lowercase()).or_default();
            protect_name(f, name);
            let dir = v["mimeType"] == drive::FOLDER;
            if f.cloud.is_some()
                || v["trashed"] == true
                || !safe_child(name)
                || (!dir
                    && (!v["md5Checksum"].is_string()
                        || (p.mode != "backup" && !included(p, name, download::size(v)))))
                || (dir && f.local.is_some())
                || (!dir && f.dir)
            {
                f.blocked = true
            }
            f.cloud = Some(v.clone());
        }
        let Some(t) = result["nextPageToken"].as_str() else {
            break;
        };
        if page == 19 {
            return Err("Drive directory is too large. Choose a smaller folder.".into());
        }
        cursor = t.to_owned()
    }
    Ok(())
}
fn choices(
    action: &str,
    p: &Pair,
    l: Option<&str>,
    r: Option<&str>,
    size: u64,
) -> Vec<&'static str> {
    let mut out = vec![];
    if matches!(
        action,
        "Conflict" | "Drive changed" | "Local changed" | "Possible deletion"
    ) {
        if l.is_some() && p.mode != "download" && (size > 0 || r.is_none()) {
            out.push("local")
        }
        if r.is_some() && p.mode != "upload" && p.mode != "mirror" {
            out.push("drive");
            if l.is_some() {
                out.push("both")
            }
        }
    }
    out
}
async fn compare(s: &App, uid: &str, p: &Pair, scheduled: bool) -> R<(Val, Vec<Job>, String, Val)> {
    plan(s, uid, p, scheduled, &BTreeMap::new()).await
}
async fn plan(
    s: &App,
    uid: &str,
    p: &Pair,
    scheduled: bool,
    picks: &BTreeMap<String, String>,
) -> R<(Val, Vec<Job>, String, Val)> {
    s.validate(uid)?;
    check_dir(s, &p.source, scheduled)?;
    if [
        p.include.len(),
        p.exclude.len(),
        p.omit.len(),
        p.contains.len(),
    ]
    .into_iter()
    .any(|x| x > 256)
    {
        return Err("Shorten the folder or filename filters.".into());
    }
    security::id(&p.parent)?;
    if !matches!(
        &*p.mode,
        "upload" | "download" | "both" | "backup" | "mirror"
    ) {
        return Err("Invalid sync direction.".into());
    }
    if p.bandwidth != 0 && !(64..=1_000_000).contains(&p.bandwidth) {
        return Err("Set the sync speed to 0 or between 64 and 1,000,000 KiB/s.".into());
    }
    if p.mode == "mirror" && (scheduled || p.parent == "root") {
        return Err("Choose a dedicated pinned folder for manual mirroring.".into());
    }
    if p.mode == "backup" && !picks.is_empty() {
        return Err("Select conflicts in a standard sync pair.".into());
    }
    let key = format!(
        "baseline:{uid}:{}",
        sha(&serde_json::to_vec(&(&p.source, &p.parent)).map_err(err)?)
    );
    let mut base = s.db.read(&key);
    if !base.is_object() {
        base = json!({})
    }
    let canonical = p.source.canonicalize().map_err(err)?;
    let mut levels = vec![Level {
        path: p.source.clone(),
        prefix: String::new(),
        local: true,
        remote: Some(p.parent.clone()),
        depends: String::new(),
        depth: 0,
    }];
    let mut visited = HashSet::new();
    let mut rows = vec![];
    let mut jobs = vec![];
    let mut manifest = vec![];
    let mut count = 0;
    let mut folders = 0;
    let mut used = 0;
    let mut folder_rows = vec![];
    let other_roots: HashSet<_> = saved(s, uid)?
        .into_iter()
        .filter(|a| a.enabled && a.pair.parent != p.parent)
        .map(|a| a.pair.parent)
        .collect();
    while let Some(level) = levels.pop() {
        s.validate(uid)?;
        folders += 1;
        if folders > 200 || level.depth > 24 {
            return Err("Use a tree of at most 200 folders and 24 levels.".into());
        }
        if let Some(id) = &level.remote {
            if other_roots.contains(id) {
                return Err("A nested Drive folder already belongs to another schedule.".into());
            }
            if !visited.insert(id.clone()) {
                return Err("Drive folder cycle. Choose a different folder.".into());
            }
        }
        let mut tree = BTreeMap::new();
        scan_local(&level, p, &mut tree, &canonical).await?;
        scan_cloud(s, uid, &level, p, &mut tree).await?;
        count += tree.len();
        if count > 10000 {
            return Err("Choose a tree with at most 10,000 entries.".into());
        }
        for item in tree.values() {
            let n = &item.name;
            let path = level.path.join(n);
            let relative = format!("{}{n}", level.prefix);
            let k = relative.to_lowercase();
            let f = item.cloud.as_ref();
            let id = f.and_then(|x| x["id"].as_str());
            let l = item.local.as_ref().map(|x| x.0.as_str());
            let r = f.and_then(|x| x["md5Checksum"].as_str());
            let dir = item.dir || f.is_some_and(|x| x["mimeType"] == drive::FOLDER);
            let mut op = if item.blocked {
                "Skipped"
            } else if dir {
                if permits_folder(p, n)
                    && (item.dir || matches!(p.mode.as_str(), "both" | "download"))
                    && (id.is_some() || p.mode != "download")
                {
                    "Folder"
                } else {
                    "Skipped"
                }
            } else {
                decision(l, r, base[&k].as_str(), &p.mode)
            };
            let mut dest = n.clone();
            if p.mode == "backup" && !dir && !item.blocked {
                if let Some(value) = l {
                    dest = version_name(n, "backup", &value[..12]);
                    op = backup_status(&tree, &dest, value);
                } else {
                    op = "Skipped"
                }
            }
            let mirror = if p.mode == "mirror"
                && p.propagate
                && op == "Possible deletion"
                && l.is_none()
            {
                f.filter(|v|mirror_candidate(v,base[&k].as_str())).map(|v|json!({"id":v["id"],"parent":level.remote,"modified":v["modifiedTime"],"checksum":r}))
            } else {
                None
            };
            let options = choices(
                op,
                p,
                l,
                r,
                item.local.as_ref().map(|v| v.2).unwrap_or_default(),
            );
            manifest.push(json!([
                relative,
                mirror,
                l,
                r,
                id,
                op,
                item.local.as_ref().map(|x| x.1),
                dest
            ]));
            let choice = picks.get(&relative).map(String::as_str);
            if let Some(c) = choice {
                if !options.contains(&c) {
                    return Err("Conflict choices are stale. Compare again.".into());
                }
                used += 1;
            }
            if p.mode != "backup" && op == "Matched" {
                base[&k] = json!(l)
            }
            if op == "Folder" {
                let mut dep = String::new();
                if id.is_none() {
                    let mut j = Job::new(uid, "folder", n);
                    j.parent = level.remote.clone().unwrap_or_default();
                    j.depends = level.depends.clone();
                    j.path = path.clone();
                    j.sync_kib = p.bandwidth;
                    j.sync_guard = Some(Guard {
                        root: p.source.clone(),
                        canonical: canonical.clone(),
                        ..Default::default()
                    });
                    dep = j.id.clone();
                    folder_rows.push((rows.len(), dep.clone()));
                    jobs.push(j);
                }
                levels.push(Level {
                    path,
                    prefix: format!("{relative}/"),
                    local: item.dir,
                    remote: id.map(str::to_string),
                    depends: dep,
                    depth: level.depth + 1,
                });
            } else if matches!(op, "Upload" | "Download" | "Backup") || choice.is_some() {
                let down = op == "Download" || matches!(choice, Some("drive" | "both"));
                let mut j = Job::new(uid, if down { "download" } else { "upload" }, &dest);
                j.path = path;
                j.sync_guard = Some(Guard {
                    root: p.source.clone(),
                    canonical: canonical.clone(),
                    local: l.map(str::to_string),
                    remote: r.map(str::to_string),
                    both: choice == Some("both"),
                });
                if down {
                    j.parent = level.remote.clone().ok_or("Missing Drive folder.")?;
                    j.remote = security::id(id.ok_or("Missing Drive ID.")?)?.into();
                    j.size = download::size(f.ok_or("Missing file.")?);
                    j.checksum = r.ok_or("Missing checksum.")?.into();
                } else {
                    let src = item.local.as_ref().ok_or("Missing source.")?;
                    j.modified = src.1;
                    j.size = src.2;
                    j.original = src.2;
                    j.parent = level.remote.clone().unwrap_or_default();
                    j.depends = level.depends.clone();
                    j.access.role = "private".into();
                    if choice == Some("local") && r.is_some() {
                        j.replacement = security::id(id.ok_or("Missing file.")?)?.into();
                    }
                }
                if p.mode != "backup" && (scheduled || choice.is_some()) {
                    base[&k] = json!(if down { r } else { l })
                }
                jobs.push(j)
            }
            rows.push(json!({"name":relative,"mirror":mirror,"action":op,"choices":options,"target":if op=="Backup"{Some(dest)}else{None},"missingFolder":op=="Folder"&&id.is_none(),"newFolder":false}));
        }
    }
    // Do not create a folder just for exclusions or unresolved deletions.
    let mut required = HashSet::new();
    for j in jobs.iter().rev() {
        if (j.kind != "folder" || required.contains(&j.id)) && !j.depends.is_empty() {
            required.insert(j.depends.clone());
        }
    }
    jobs.retain(|j| j.kind != "folder" || required.contains(&j.id));
    for (index, id) in folder_rows {
        rows[index]["newFolder"] = json!(required.contains(&id));
    }
    if used != picks.len() {
        return Err("A conflict disappeared. Compare again.".into());
    }
    s.validate(uid)?;
    let digest = sha(&serde_json::to_vec(&(uid, p, canonical, manifest)).map_err(err)?);
    Ok((
        json!({"rows":rows,"digest":digest,"count":jobs.len()}),
        jobs,
        key,
        base,
    ))
}

fn mirror_candidate(file: &Val, prior: Option<&str>) -> bool {
    prior.is_some_and(|old| old.len() == 32 && file["md5Checksum"] == old)
        && file["ownedByMe"] == true
        && file["shared"] == false
        && file["trashed"] == false
        && file["mimeType"] != drive::FOLDER
}
async fn mirror_one(s: &App, uid: &str, p: &Pair, preview: &str, id: &str) -> R<Val> {
    if p.mode != "mirror" || !p.propagate || p.parent == "root" {
        return Err("Enable reviewed deletions for a dedicated mirror first.".into());
    }
    let (report, _, _, _) = compare(s, uid, p, false).await?;
    if report["digest"] != preview {
        return Err("Contents changed. Preview again.".into());
    }
    let row = report["rows"]
        .as_array()
        .and_then(|a| a.iter().find(|r| r["mirror"]["id"] == id))
        .ok_or("This file cannot be removed by a mirror.")?;
    let rel = row["name"].as_str().ok_or("Invalid mirror path.")?;
    let local = p.source.join(rel);
    let expected = &row["mirror"];
    let current = drive::get(s, uid, security::id(id)?).await?;
    if !mirror_candidate(&current, expected["checksum"].as_str())
        || current["name"].as_str() != rel.rsplit('/').next()
        || current["parents"][0] != expected["parent"]
        || current["modifiedTime"] != expected["modified"]
    {
        return Err("Drive file changed. Preview again.".into());
    }
    s.validate(uid)?;
    check_dir(s, &p.source, false)?;
    let canonical = p.source.canonicalize().map_err(err)?;
    checked_parent(&p.source, &canonical, &local, false)?;
    if local.try_exists().map_err(err)?
        || overlaps(s, &canonical)?
        || s.jobs.lock().unwrap().values().any(|j| {
            !j.finished()
                && (j.path.starts_with(&p.source) || j.remote == id || j.replacement == id)
        })
    {
        return Err("Folder has changed or is in use. Review the file again.".into());
    }
    for u in s.db.profiles()? {
        if automation::overlaps(s, u["id"].as_str().unwrap_or(""), &p.source)? {
            return Err("Choose a folder outside upload rules.".into());
        }
    }
    let result = drive::action(
        s,
        uid,
        drive::Action::Trash {
            file: id.into(),
            value: true,
        },
    )
    .await?;
    if result["trashed"] != true {
        return Err("Review the item's current state in Drive.".into());
    }
    let _ = s.db.log(uid, rel, "Reviewed mirror moved file to Trash");
    Ok(Val::Null)
}
#[tauri::command]
pub async fn reconcile(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    pair: Pair,
    preview: Option<String>,
    resolutions: Option<BTreeMap<String, String>>,
    mirror_trash: Option<String>,
) -> R<Val> {
    if let Some(id) = mirror_trash {
        return tasks::run(
            &app,
            &s,
            "Sync",
            "Reviewed mirror removal",
            0,
            mirror_one(
                &s,
                &uid,
                &pair,
                preview.as_deref().ok_or("Preview the mirror first.")?,
                &id,
            ),
        )
        .await;
    }
    let label = if preview.is_some() {
        "Review and queue"
    } else {
        "Compare folders"
    };
    tasks::run(&app, &s, "Sync", label, 0, async {
        let picks = resolutions.unwrap_or_default();
        if preview.is_none() && !picks.is_empty() {
            return Err("Compare before resolving conflicts.".into());
        }
        let (result, jobs, key, baseline) = plan(&s, &uid, &pair, false, &picks).await?;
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
        let canonical = pair.source.canonicalize().map_err(err)?;
        for user in s.db.profiles()? {
            let owner = user["id"].as_str().ok_or("Account unavailable.")?;
            if automation::overlaps(&s, owner, &pair.source)? {
                return Err("Remove overlapping upload rules before applying a sync.".into())
            }
            for plan in saved(&s, owner)? {
                if collision(&plan.canonical, &canonical)
                    && (owner != uid || canonical != plan.canonical
                        || pair.parent != plan.pair.parent || pair.mode != plan.pair.mode)
                {
                    return Err(
                        "A schedule uses this local folder. Review the saved pair or choose a separate folder.".into()
                    )
                }
            }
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
                Some(
                    "Name collision"
                        | "Conflict"
                        | "Local changed"
                        | "Drive changed"
                        | "Possible deletion"
                )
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
        if p.mode == "mirror" {
            return Err("Mirroring requires manual review.".into());
        }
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
            if action == "now" && !v.enabled {
                return Err("This schedule was paused.".into());
            }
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
            bandwidth: 0,
            recursive: true,
            propagate: false,
            omit: "ignore".into(),
            contains: String::new(),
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
    fn mirror_only_trashes_reviewed_private_matches() {
        let mut f = json!({"ownedByMe":true,"shared":false,"trashed":false,"mimeType":"text/plain","md5Checksum":"a".repeat(32)});
        let sum = "a".repeat(32);
        assert!(mirror_candidate(&f, Some(&sum)));
        assert!(!mirror_candidate(&f, None));
        assert!(!mirror_candidate(&f, Some(&"b".repeat(32))));
        f["shared"] = json!(true);
        assert!(!mirror_candidate(&f, Some(&sum)));
        assert_eq!(decision(None, Some("x"), None, "mirror"), "Skipped");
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

    fn sample() -> Pair {
        serde_json::from_value(json!({"source":"test", "parent":"root","mode":"both"})).unwrap()
    }
    #[test]
    fn legacy_pairs_stay_shallow_and_choices_respect_direction() {
        let mut pair = sample();
        assert_eq!(pair.bandwidth, 0);
        assert!(!permits_folder(&pair, "photos"));
        pair.recursive = true;
        pair.omit = "drafts, cache".into();
        assert!(permits_folder(&pair, "photos"));
        for bad in [
            "Cache",
            "..",
            "a/b",
            "NUL.txt",
            ".rivlea-versions",
            "Desktop.ini",
        ] {
            assert!(!permits_folder(&pair, bad));
        }
        assert_eq!(
            choices("Conflict", &pair, Some("A"), Some("B"), 1),
            vec!["local", "drive", "both"]
        );
        assert_eq!(
            choices("Possible deletion", &pair, None, Some("B"), 0),
            vec!["drive"]
        );
        pair.mode = "upload".into();
        assert!(choices("Possible deletion", &pair, None, Some("B"), 0).is_empty());
        assert_eq!(
            choices("Local changed", &pair, Some("A"), Some("B"), 1),
            vec!["local"]
        );
        assert!(choices("Conflict", &pair, Some(""), Some("B"), 0).is_empty());
    }
    #[test]
    fn backup_names_are_stable_and_collisions_never_replace() {
        let dest = version_name("notes.final.txt", "backup", "12ab");
        assert_eq!(dest, "notes.final (backup 12ab).txt");
        let mut tree = BTreeMap::new();
        assert_eq!(backup_status(&tree, &dest, "12abcdef"), "Backup");
        tree.insert(
            dest.clone(),
            Item {
                cloud: Some(json!({"md5Checksum":"12abcdef"})),
                ..Default::default()
            },
        );
        assert_eq!(backup_status(&tree, &dest, "12abcdef"), "Backed up");
        assert_eq!(backup_status(&tree, &dest, "12abother"), "Name collision");
        tree.get_mut(&dest).unwrap().blocked = true;
        assert_eq!(backup_status(&tree, &dest, "12abcdef"), "Name collision");
    }
    #[tokio::test]
    async fn sync_fixture_preserves_both_bytes_and_rejects_stale_reviews() {
        use std::fs;
        let tmp = std::env::temp_dir();
        let root = tmp.join(uuid());
        fs::create_dir(&root).unwrap();
        let canonical = root.canonicalize().unwrap();
        assert!(checked_parent(&root, &canonical, &root.join("../outside/file"), true).is_err());
        for both in [true, false] {
            let mut j = Job::new("test", "download", "data.txt");
            j.path = root
                .join(if both { "both" } else { "restore" })
                .join("nested")
                .join(&j.name);
            checked_parent(&root, &canonical, &j.path, true).unwrap();
            fs::write(&j.path, b"before").unwrap();
            let hash = hash_local(&j.path).await.unwrap().0;
            let part = download::part(&j);
            fs::write(&part, b"after").unwrap();
            j.sync_guard = Some(Guard {
                root: root.clone(),
                canonical: canonical.clone(),
                local: Some(hash),
                both,
                remote: None,
            });
            fs::write(&j.path, b"altered").unwrap();
            assert!(finish_download(&j, &part).await.is_err());
            assert_eq!(fs::read(&j.path).unwrap(), b"altered");
            fs::write(&j.path, b"before").unwrap();
            assert!(finish_download(&j, &part).await.unwrap());
            assert_eq!(fs::read(&j.path).unwrap(), b"after");
            let dir = j.path.parent().unwrap();
            let previous = if both {
                dir.join(version_name(&j.name, "local", &j.id[..8]))
            } else {
                dir.join(".rivlea-versions")
                    .join(version_name(&j.name, "previous", &j.id[..8]))
            };
            assert_eq!(fs::read(previous).unwrap(), b"before");
            let mut pair = sample();
            pair.contains = "DATA".into();
            let level = Level {
                path: dir.into(),
                prefix: "".into(),
                local: true,
                remote: None,
                depends: "".into(),
                depth: 1,
            };
            let mut tree = BTreeMap::new();
            fs::write(dir.join("other.txt"), b"ignore").unwrap();
            scan_local(&level, &pair, &mut tree, &canonical)
                .await
                .unwrap();
            assert!(tree["data.txt"].local.is_some());
            assert!(tree["other.txt"].blocked);
            if !both {
                assert!(tree[".rivlea-versions"].blocked);
            }
        }
        assert_eq!(
            canonical.parent(),
            Some(tmp.canonicalize().unwrap().as_path())
        );
        fs::remove_dir_all(root).unwrap();
    }
}
