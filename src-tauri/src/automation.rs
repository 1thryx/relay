use crate::*;
use chrono::Timelike;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{os::windows::fs::MetadataExt, path::Path};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Rule {
    id: String,
    title: String,
    source: PathBuf,
    parent: String,
    destination: String,
    extensions: String,
    contains: String,
    minimum: u64,
    maximum: u64,
    logic: String,
    rename: String,
    graph: Val,
    recurse: bool,
    optimize: bool,
    public: bool,
    copy: bool,
    group: bool,
    daily: String,
    interval: u64,
    next: i64,
    manual: bool,
    startup: bool,
    session: String,
    modified_days: u64,
    folder_contains: String,
    wait_minutes: u64,
    requested: bool,
    branch_extensions: String,
    branch_parent: String,
    branch_label: String,
    routes: Vec<Route>,
    pattern: String,
    enabled: bool,
    count: u64,
    last: i64,
    warning: String,
    day: String,
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    seen: HashMap<String, String>,
}
fn key(uid: &str) -> String {
    format!("watch:{uid}")
}
fn read(s: &App, uid: &str) -> R<Vec<Rule>> {
    let v = s.db.read(&key(uid));
    if v.is_null() {
        return Ok(vec![]);
    }
    serde_json::from_value(v).map_err(err)
}
fn visible(rules: &[Rule]) -> Val {
    let mut v = json!(rules);
    for r in v.as_array_mut().unwrap() {
        r.as_object_mut().unwrap().remove("seen");
    }
    v
}
pub fn regular(p: &Path) -> bool {
    std::fs::symlink_metadata(p).is_ok_and(|m| m.file_attributes() & 1024 == 0)
}
pub fn eligible(p: &Path) -> bool {
    selected(&Rule::default(), p, 0)
}
pub fn overlaps(s: &App, u: &str, p: &Path) -> R<bool> {
    let d = p.canonicalize().map_err(err)?;
    Ok(read(s, u)?
        .iter()
        .any(|r| r.source.starts_with(&d) || d.starts_with(&r.source)))
}
fn selected(r: &Rule, p: &Path, size: u64) -> bool {
    let name = p
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let ext = p
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if name.starts_with(['.', '~'])
        || name.starts_with("client_secret")
        || name.starts_with("credentials")
        || name.contains("secret_key")
        || name == "rclone.conf"
        || name.starts_with("rclone.conf.")
        || name == "token.json"
        || name == "id_rsa"
        || name == "id_ed25519"
        || name == "desktop.ini"
        || name == "thumbs.db"
        || matches!(
            ext.as_str(),
            "tmp"
                | "kdbx"
                | "part"
                | "partial"
                | "download"
                | "crdownload"
                | "pem"
                | "pfx"
                | "key"
                | "p12"
                | "sqlite"
                | "db"
                | "env"
        )
    {
        return false;
    }
    let mut conditions = Vec::new();
    if r.minimum > 0 {
        conditions.push(size >= r.minimum.saturating_mul(1_048_576))
    }
    if r.maximum > 0 {
        conditions.push(size <= r.maximum.saturating_mul(1_048_576))
    }
    if !r.contains.is_empty() {
        conditions.push(name.contains(&r.contains.to_lowercase()))
    }
    if !r.extensions.trim().is_empty() {
        conditions.push(r.extensions.split(',').any(|x| {
            !x.trim().is_empty() && x.trim().trim_start_matches('.').eq_ignore_ascii_case(&ext)
        }))
    }
    match r.logic.as_str() {
        "any" => conditions.is_empty() || conditions.iter().any(|v| *v),
        "none" => !conditions.iter().any(|v| *v),
        _ => conditions.iter().all(|v| *v),
    }
}
fn branch(r: &Rule, p: &Path) -> bool {
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
    !r.branch_parent.is_empty()
        && !ext.is_empty()
        && r.branch_extensions
            .split(',')
            .any(|s| s.trim().trim_start_matches('.').eq_ignore_ascii_case(ext))
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Route {
    label: String,
    parent: String,
    extensions: String,
    contains: String,
    mime: String,
    minimum: u64,
    rename: String,
    optimize: bool,
}
fn branch_index(r: &Rule, p: &Path, size: u64) -> Option<usize> {
    if branch(r, p) {
        return Some(0);
    }
    let name = p
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let ext = p.extension().unwrap_or_default().to_string_lossy();
    let mime = mime_guess::from_path(p).first_or_octet_stream().to_string();
    r.routes
        .iter()
        .position(|route| {
            (route.extensions.trim().is_empty()
                || route.extensions.split(',').any(|x| {
                    !x.trim().is_empty()
                        && x.trim().trim_start_matches('.').eq_ignore_ascii_case(&ext)
                }))
                && name.contains(&route.contains.trim().to_lowercase())
                && mime.starts_with(&route.mime.trim().to_ascii_lowercase())
                && size >= route.minimum.saturating_mul(1_048_576)
        })
        .map(|i| i + 1)
}
fn pattern(r: &Rule) -> R<Option<regex::Regex>> {
    if r.pattern.is_empty() {
        return Ok(None);
    }
    if r.pattern.len() > 256 {
        return Err("Shorten the filename expression.".into());
    }
    regex::RegexBuilder::new(&r.pattern)
        .size_limit(1_000_000)
        .build()
        .map(Some)
        .map_err(|_| {
            "Check the filename regular expression. Lookaround and backreferences are unsupported."
                .into()
        })
}
fn preview_routes(r: &Rule, files: &Scan) -> Val {
    let mut counts = vec![0usize; r.routes.len() + 1];
    for (p, _) in files.values() {
        if let Some(i) = branch_index(r, p, p.metadata().map(|m| m.len()).unwrap_or(0)) {
            counts[i] += 1
        }
    }
    json!({"count":files.len(),"alternate":counts[0],"routes":counts[1..],"primary":files.len()-counts.iter().sum::<usize>(),
        "sample":files.values().take(4).map(|(p,_)|p.file_name().unwrap_or_default().to_string_lossy()).collect::<Vec<_>>()})
}
fn compile(r: &Rule) -> R<()> {
    pattern(r)?;
    if r.routes.len() > 6 {
        return Err("Use at most six conditional routes.".into());
    }
    for route in &r.routes {
        security::id(&route.parent)?;
        if route.parent == r.parent
            || route.label.len() > 256
            || route.extensions.len() > 256
            || route.contains.len() > 256
            || route.mime.len() > 120
            || (route.extensions.trim().is_empty()
                && route.contains.trim().is_empty()
                && route.mime.trim().is_empty()
                && route.minimum == 0)
        {
            return Err(
                "Each route needs a condition and a different destination from the main route."
                    .into(),
            );
        }
        if !route.rename.is_empty() {
            if route.rename.len() > 160
                || route
                    .rename
                    .contains(['/', '\\', ':', '<', '>', '*', '?', '|', '"'])
                || route.rename.chars().any(char::is_control)
            {
                return Err("Check the route filename template.".into());
            }
            output_name(&route.rename, "preview.txt", 1)?;
        }
    }

    if r.modified_days > 3650
        || r.wait_minutes > 10080
        || r.folder_contains.len() > 512
        || (!r.recurse && !r.folder_contains.trim().is_empty())
    {
        return Err("Check the modification window, subfolder filter and delay.".into());
    }
    if !matches!(r.interval, 0 | 1 | 5 | 15 | 30 | 60 | 360 | 1440)
        || [r.interval > 0, !r.daily.is_empty(), r.manual, r.startup]
            .into_iter()
            .filter(|x| *x)
            .count()
            > 1
    {
        return Err("Choose one trigger.".into());
    }
    if !r.branch_parent.is_empty() {
        security::id(&r.branch_parent)?;
        if r.branch_parent == r.parent
            || r.branch_extensions.trim().is_empty()
            || r.branch_extensions.len() > 256
            || r.branch_label.len() > 256
        {
            return Err(
                "Choose another destination and one or more extensions for the alternate route."
                    .into(),
            );
        }
    }
    if !matches!(r.logic.as_str(), "" | "all" | "any" | "none")
        || r.rename.len() > 160
        || r.rename
            .contains(['/', '\\', ':', '<', '>', '*', '?', '|', '"'])
        || r.rename.chars().any(char::is_control)
    {
        return Err("Check the filter logic and upload name.".into());
    }
    let mut nodes = vec!["watch", "filter"];
    if r.wait_minutes > 0 {
        nodes.push("wait")
    }
    if r.optimize {
        nodes.push("optimize")
    }
    if !r.rename.is_empty() {
        nodes.push("rename")
    }
    nodes.push("upload");
    if r.public {
        nodes.push("viewer")
    }
    if r.copy {
        nodes.push("clipboard")
    }
    let mut edges = nodes.windows(2).map(|w| [w[0], w[1]]).collect::<Vec<_>>();
    if !r.branch_parent.is_empty() {
        nodes.push("alternate");
        edges.push([
            if r.wait_minutes > 0 { "wait" } else { "filter" },
            "alternate",
        ]);
    }
    for i in 0..r.routes.len() {
        let destination = ["route1", "route2", "route3", "route4", "route5", "route6"][i];
        nodes.push(destination);
        edges.push([
            if r.wait_minutes > 0 { "wait" } else { "filter" },
            destination,
        ]);
    }
    let expected = json!({"version":if r.routes.is_empty(){1}else{2},"nodes":nodes,"edges":edges});
    if r.graph != expected {
        return Err("Invalid delivery sequence. Rebuild the rule in Automations.".into());
    }
    Ok(())
}
fn output_name(template: &str, input: &str, n: u64) -> R<String> {
    let p = Path::new(input);
    let ext = p
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();
    let base = template
        .replace(
            "{date}",
            &chrono::Local::now().format("%Y-%m-%d").to_string(),
        )
        .replace("{number}", &format!("{n:03}"))
        .replace(
            "{original_name}",
            &p.file_stem().unwrap_or_default().to_string_lossy(),
        );
    security::name(&base)?;
    security::name(&format!("{base}{ext}")).map(str::to_owned)
}
type Scan = HashMap<String, (PathBuf, String)>;
fn in_scope(r: &Rule, p: &Path, stamp: u64, time: i64) -> bool {
    if r.modified_days > 0 && (stamp as i128) < (time as i128 - r.modified_days as i128 * 86400000)
    {
        return false;
    }
    let q = r.folder_contains.trim().replace('\\', "/").to_lowercase();
    q.is_empty()
        || p.strip_prefix(&r.source)
            .ok()
            .and_then(Path::parent)
            .is_some_and(|dir| {
                dir.to_string_lossy()
                    .replace('\\', "/")
                    .to_lowercase()
                    .contains(&q)
            })
}
fn scan(r: &Rule) -> R<Scan> {
    let time = now();
    if !r.source.is_dir() || r.source.parent().is_none() || !regular(&r.source) {
        return Err("Choose an available local folder, excluding drive roots and links.".into());
    }
    let regex = pattern(r)?;
    let mut files = HashMap::new();
    for entry in walkdir::WalkDir::new(&r.source)
        .follow_root_links(false)
        .follow_links(false)
        .max_depth(if r.recurse { 32 } else { 1 })
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || (!e.file_name().to_string_lossy().starts_with('.')
                    && std::fs::symlink_metadata(e.path())
                        .is_ok_and(|m| m.file_attributes() & (1024 | 2 | 4) == 0))
        })
    {
        let entry = entry.map_err(|_| "Can't read this folder. Check access and try again.")?;
        if !entry.file_type().is_file() {
            continue;
        }
        let p = entry.path();
        let meta = entry.metadata().map_err(err)?;
        if !selected(r, p, meta.len())
            || regex
                .as_ref()
                .is_some_and(|re| !re.is_match(&entry.file_name().to_string_lossy()))
        {
            continue;
        }
        let mtime = queue::stamp(p)?;
        if !in_scope(r, p, mtime / 1_000_000, time) {
            continue;
        }
        let hash = base64::Engine::encode(
            &base64::engine::general_purpose::URL_SAFE_NO_PAD,
            Sha256::digest(p.to_string_lossy().as_bytes()),
        );
        let stamp = format!("{}:{}", mtime, meta.len());
        files.insert(hash, (p.to_owned(), stamp));
        if files.len() > 10000 {
            return Err("Narrow the rule to 10,000 matching files or fewer.".into());
        }
    }
    Ok(files)
}
pub fn discover(source: PathBuf) -> R<Vec<PathBuf>> {
    Ok(scan(&Rule {
        source,
        recurse: true,
        ..Default::default()
    })?
    .into_values()
    .map(|v| v.0)
    .collect())
}
fn session_id() -> &'static str {
    static SESSION: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    SESSION.get_or_init(uuid)
}
fn due(r: &Rule, now: chrono::DateTime<chrono::Local>) -> bool {
    if r.requested {
        return true;
    }
    if r.startup {
        return r.session != session_id();
    }
    if r.manual {
        return false;
    }
    if r.interval > 0 {
        return now.timestamp_millis() >= r.next;
    }
    if r.daily.is_empty() {
        return true;
    }
    let time = format!("{:02}:{:02}", now.hour(), now.minute());
    r.day != now.date_naive().to_string() && time >= r.daily
}
#[tauri::command]
pub async fn workflows(app: AppHandle, uid: String, action: String, input: Val) -> R<Val> {
    tauri::async_runtime::spawn_blocking(move || update_rules(&app, &uid, &action, input))
        .await
        .map_err(err)?
}
fn update_rules(app: &AppHandle, uid: &str, action: &str, input: Val) -> R<Val> {
    let s = app.state::<App>();
    s.validate(&uid)?;
    if action == "history" {
        return Ok(json!(s.db.rows("SELECT json_object('id',id,'rule',rule,'at',created,'title',summary,'jobs',json(jobs)) FROM workflow_runs WHERE owner=? ORDER BY created DESC LIMIT 200",uid)?));
    }
    let mut candidate = None;
    if action == "create" || action == "preview" {
        let mut r: Rule = serde_json::from_value(input.clone()).map_err(err)?;
        compile(&r)?;
        if !s.allowed.lock().unwrap().contains(&r.source) {
            return Err("Select a folder with Browse first.".into());
        }
        security::id(&r.parent)?;
        if r.title.trim().is_empty() || r.title.len() > 100 {
            return Err("Enter a name for this automation.".into());
        }
        if !r.daily.is_empty()
            && (r.daily.len() != 5 || chrono::NaiveTime::parse_from_str(&r.daily, "%H:%M").is_err())
        {
            return Err("Choose a valid time.".into());
        }
        let dir = r.source.canonicalize().map_err(err)?;
        if dir.starts_with(s.dir.canonicalize().map_err(err)?)
            || s.dir.canonicalize().map_err(err)?.starts_with(&dir)
            || r.source.to_string_lossy().starts_with(r"\\")
        {
            return Err("Choose a dedicated local folder outside Rivlea’s profile.".into());
        }
        if !regular(&r.source) {
            return Err("Choose the actual folder, not a shortcut.".into());
        }
        r.source = dir;
        if s.jobs.lock().unwrap().values().any(|j| {
            !j.finished()
                && j.download()
                && j.path
                    .parent()
                    .and_then(|p| p.canonicalize().ok())
                    .is_some_and(|d| d.starts_with(&r.source))
        }) {
            return Err("Wait for pending downloads to this folder first.".into());
        }
        let matches = scan(&r)?;
        if action == "preview" {
            return Ok(preview_routes(&r, &matches));
        }
        r.id = uuid();
        r.enabled = true;
        r.requested = false;
        r.session = session_id().into();
        r.next = 0;
        r.count = 0;
        r.last = 0;
        r.day.clear();
        r.warning.clear();
        r.seen.clear();
        if input["include"] != true {
            // Hash the canonical paths used by future scans.
            r.seen = matches.into_iter().map(|(k, (_, v))| (k, v)).collect()
        }
        candidate = Some(r);
    }
    let _lock = s.automation.lock().unwrap();
    s.validate(&uid)?;
    let mut rules = read(&s, &uid)?;
    match action {
        "list" => return Ok(visible(&rules)),
        "create" => {
            let item = candidate.unwrap();
            if crate::sync::overlaps(&s, &item.source)? {
                return Err("Choose a folder outside saved sync pairs.".into());
            }
            rules.push(item)
        }
        "pause" | "resume" | "delete" | "run" => {
            let i = rules
                .iter()
                .position(|r| input["id"] == r.id)
                .ok_or("Rule no longer available.")?;
            if action == "delete" {
                rules.remove(i);
            } else if action == "run" {
                if !rules[i].enabled {
                    return Err("Resume this rule first.".into());
                }
                rules[i].requested = true;
            } else {
                rules[i].enabled = action == "resume";
                rules[i].requested = false;
            }
        }
        _ => return Err("Unknown action.".into()),
    }
    s.db.write(&key(&uid), json!(rules))?;
    Ok(visible(&rules))
}
fn stable(r: &Rule, current: &Scan, prior: &Scan) -> Vec<String> {
    let mut ready = current
        .iter()
        .filter(|(k, (_, stamp))| {
            r.seen.get(*k) != Some(stamp) && prior.get(*k).is_some_and(|(_, v)| v == stamp)
        })
        .map(|(k, _)| k.clone())
        .collect::<Vec<_>>();
    ready.sort();
    ready
}
fn poll(app: &AppHandle, previous: &mut HashMap<String, Scan>) -> R<()> {
    let s = app.state::<App>();
    let user = s.db.read("active");
    let Some(uid) = user.as_str().filter(|x| !x.is_empty()) else {
        previous.clear();
        return Ok(());
    };
    let rules = read(&s, uid)?;
    let now_local = chrono::Local::now();
    previous.retain(|id, _| {
        rules
            .iter()
            .any(|r| r.id == *id && r.enabled && due(r, now_local))
    });
    for rule in rules.iter().filter(|r| r.enabled && due(r, now_local)) {
        let snapshot = scan(rule);
        let _guard = s.automation.lock().unwrap();
        s.validate(uid)?;
        let mut all = read(&s, uid)?;
        let Some(r) = all.iter_mut().find(|r| r.id == rule.id && r.enabled) else {
            continue;
        };
        let old = (
            r.warning.clone(),
            r.session.clone(),
            r.day.clone(),
            r.seen.len(),
            r.requested,
            r.next,
        );
        let mut jobs = vec![];
        let result = (|| -> R<()> {
            let current = snapshot?;
            let prior = previous.insert(r.id.clone(), current.clone());
            let Some(prior) = prior else { return Ok(()) };
            r.seen.retain(|k, _| current.contains_key(k));
            let mut ready = stable(r, &current, &prior);
            let complete = ready.len() <= 100
                && current.iter().all(|(key, (_, stamp))| {
                    r.seen.get(key) == Some(stamp)
                        || prior.get(key).is_some_and(|(_, v)| v == stamp)
                });
            ready.truncate(100);
            if !ready.is_empty() {
                let paths = ready
                    .iter()
                    .map(|k| current[k].0.clone())
                    .collect::<Vec<_>>();
                let opts = queue::Options {
                    parent: r.parent.clone(),
                    group: if r.group {
                        format!("{} {}", r.title, now_local.format("%Y-%m-%d %H-%M-%S"))
                    } else {
                        String::new()
                    },
                    copy: r.copy,
                    access: drive::Access {
                        role: if r.public { "reader" } else { "private" }.into(),
                        emails: vec![],
                    },
                    media: if r.optimize {
                        json!({"enabled":true,"image":"webp","quality":82,"width":1920,"video":true,"strip":true})
                    } else {
                        Val::Null
                    },
                };
                if paths.iter().any(|p| {
                    !p.is_file()
                        || !regular(p)
                        || !p.canonicalize().is_ok_and(|d| d.starts_with(&r.source))
                }) {
                    return Err("A file changed while scanning. Retrying.".into());
                }
                let mut routed = vec![Vec::<PathBuf>::new(); r.routes.len() + 1];
                let mut primary = vec![];
                for path in paths {
                    if let Some(i) = branch_index(r, &path, path.metadata().map_err(err)?.len()) {
                        routed[i].push(path)
                    } else {
                        primary.push(path)
                    }
                }
                let mut next = r.count;
                let mut add =
                    |files: Vec<PathBuf>, settings: queue::Options, rename: &str| -> R<()> {
                        if files.is_empty() {
                            return Ok(());
                        }
                        let mut part = queue::plan_watch(&s, uid, files, settings)?;
                        for j in part.iter_mut().filter(|j| j.kind == "upload") {
                            next += 1;
                            if !rename.is_empty() {
                                j.name = output_name(rename, &j.name, next)?;
                            }
                        }
                        jobs.extend(part);
                        Ok(())
                    };
                add(primary, opts, &r.rename)?;
                for (i, files) in routed.into_iter().enumerate() {
                    if files.is_empty() {
                        continue;
                    }
                    let (parent, rename, optimize) = if i == 0 {
                        (&r.branch_parent, "", false)
                    } else {
                        let route = &r.routes[i - 1];
                        (&route.parent, route.rename.as_str(), route.optimize)
                    };
                    add(
                        files,
                        queue::Options {
                            parent: parent.clone(),
                            group: String::new(),
                            copy: false,
                            access: drive::Access {
                                role: "private".into(),
                                emails: vec![],
                            },
                            media: if optimize {
                                json!({"enabled":true,"image":"webp","quality":82,"width":1920,"video":true,"strip":true})
                            } else {
                                Val::Null
                            },
                        },
                        rename,
                    )?;
                }
                if jobs.iter().filter(|j| j.kind == "upload").count() != ready.len() {
                    return Err("Folder changed. Retrying.".into());
                }
                if r.wait_minutes > 0 {
                    let at = now() + r.wait_minutes.min(10080) as i64 * 60000;
                    for j in &mut jobs {
                        j.start_at = at
                    }
                }
                for k in ready.iter() {
                    r.seen.insert(k.clone(), current[k].1.clone());
                }
                r.count += ready.len() as u64;
                r.last = now();
            }
            if complete {
                if r.startup {
                    r.session = session_id().into()
                }
                r.requested = false;
                if r.interval > 0 {
                    r.next = now() + r.interval as i64 * 60000
                }
            }
            if !r.daily.is_empty() && complete {
                r.day = now_local.date_naive().to_string()
            }
            Ok(())
        })();
        if result.is_err() {
            jobs.clear();
            previous.remove(&rule.id);
        }
        r.warning = result.err().unwrap_or_default();
        if !jobs.is_empty() {
            s.validate(uid)?;
            let title = r.title.clone();
            let count = jobs.len();
            queue::commit_run(
                &s,
                app,
                jobs,
                Some((key(uid), json!(all))),
                Some((&rule.id, &title)),
            )?;
            let _ =
                s.db.log(uid, &title, &format!("Automation queued {count} tasks"));
        } else if old
            != (
                r.warning.clone(),
                r.session.clone(),
                r.day.clone(),
                r.seen.len(),
                r.requested,
                r.next,
            )
        {
            s.db.write(&key(uid), json!(all))?
        }
    }
    Ok(())
}
pub async fn run(app: AppHandle) {
    let mut previous = HashMap::new();
    loop {
        let a = app.clone();
        previous = tauri::async_runtime::spawn_blocking(move || {
            if poll(&a, &mut previous).is_err() {
                previous.clear()
            }
            previous
        })
        .await
        .unwrap_or_default();
        tokio::time::sleep(Duration::from_secs(12)).await;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn startup_and_elapsed_guards() {
        let mut r = Rule {
            startup: true,
            recurse: true,
            modified_days: 2,
            folder_contains: "CUTS".into(),
            source: "archive".into(),
            wait_minutes: 5,
            graph: json!({"version":1,"nodes":["watch","filter","wait","upload"],"edges":[["watch","filter"],["filter","wait"],["wait","upload"]]}),
            ..Default::default()
        };
        assert!(compile(&r).is_ok());
        assert!(due(&r, chrono::Local::now()));
        r.session = session_id().into();
        assert!(!due(&r, chrono::Local::now()));
        r.requested = true;
        assert!(due(&r, chrono::Local::now()));
        r.interval = 1;
        assert!(compile(&r).is_err());
        let t = 5 * 86400000;
        assert!(in_scope(
            &r,
            Path::new("archive/cuts/episode.mp4"),
            t as u64,
            t
        ));
        assert!(!in_scope(&r, Path::new("archive/cuts/episode.mp4"), 0, t));
        assert!(!in_scope(&r, Path::new("archive/cuts.mp4"), t as u64, t));
    }
    #[test]
    fn validates_dependencies_and_conditions() {
        let mut r = Rule {
            minimum: 20,
            extensions: "jpg".into(),
            logic: "any".into(),
            graph: json!({"version":1,"nodes":["watch","filter","upload"],"edges":[["watch","filter"],["filter","upload"]]}),
            ..Default::default()
        };
        assert!(compile(&r).is_ok());
        r.graph["edges"][1] = json!(["upload", "watch"]);
        assert!(compile(&r).is_err());
        assert!(selected(&r, Path::new("photo.jpg"), 10));
        r.logic = "none".into();
        assert!(!selected(&r, Path::new("photo.jpg"), 10));
        assert!(!selected(&r, Path::new("client_secret.txt"), 10));
        assert_eq!(
            output_name("{number}-{original_name}", "name.mp4", 8).unwrap(),
            "008-name.mp4"
        );
    }
    #[test]
    fn ordered_routes_and_bounded_expression() {
        let mut r = Rule {
            parent: "root".into(),
            routes: vec![
                Route {
                    extensions: "jpg, png".into(),
                    parent: "pictures".into(),
                    ..Default::default()
                },
                Route {
                    mime: "image/".into(),
                    minimum: 1,
                    parent: "large".into(),
                    ..Default::default()
                },
            ],
            graph: json!({"version":2,"nodes":["watch","filter","upload","route1","route2"],"edges":[["watch","filter"],["filter","upload"],["filter","route1"],["filter","route2"]]}),
            ..Default::default()
        };
        assert!(compile(&r).is_ok());
        assert_eq!(branch_index(&r, Path::new("one.JPG"), 1 << 21), Some(1));
        assert_eq!(branch_index(&r, Path::new("two.gif"), 1 << 21), Some(2));
        assert_eq!(branch_index(&r, Path::new("two.gif"), 10), None);
        r.pattern = "[".into();
        assert!(compile(&r).is_err());
        r.pattern = "(?i)^image".into();
        assert!(pattern(&r).unwrap().unwrap().is_match("Image012.jpg"));
    }
    #[test]
    fn trigger_and_secondary_route() {
        let mut r = Rule {
            manual: true,
            branch_extensions: "pdf, jpg".into(),
            branch_parent: "private".into(),
            ..Default::default()
        };
        let t = chrono::Local::now();
        assert!(!due(&r, t));
        r.requested = true;
        assert!(due(&r, t));
        assert!(branch(&r, Path::new("Photo.JPG")));
        assert!(!branch(&r, Path::new("Photo.png")));
        r.manual = false;
        r.requested = false;
        r.interval = 15;
        r.next = t.timestamp_millis() + 900000;
        assert!(!due(&r, t));
        r.next = 0;
        assert!(due(&r, t));
    }
    #[test]
    fn daily_only_runs_once_after_the_selected_time() {
        let clock = chrono::Local::now();
        let mut rule = Rule {
            daily: "00:00".into(),
            ..Default::default()
        };
        assert!(due(&rule, clock));
        rule.day = clock.date_naive().to_string();
        assert!(!due(&rule, clock));
    }
    #[test]
    fn scans_only_regular_matching_files() {
        let source = std::env::temp_dir().join(uuid());
        let nested = source.join("nested");
        std::fs::create_dir_all(&nested).unwrap();
        let mut r = Rule {
            source: source.clone(),
            extensions: "txt, json".into(),
            ..Default::default()
        };
        for path in [
            source.join("a.txt"),
            source.join("client_secret_123.json"),
            source.join("other.png"),
            nested.join("b.txt"),
        ] {
            std::fs::write(path, b"sample").unwrap()
        }
        assert_eq!(scan(&r).unwrap().len(), 1);
        r.recurse = true;
        assert_eq!(scan(&r).unwrap().len(), 2);
        std::fs::remove_dir_all(source).unwrap()
    }
    #[test]
    fn filters_and_protects_secrets() {
        assert!(!eligible(Path::new("Keys.KDBX")));
        let r = Rule {
            contains: "cut".into(),
            extensions: ".mp4, MOV".into(),
            minimum: 1,
            ..Default::default()
        };
        assert!(selected(&r, Path::new("Cut.MOV"), 1 << 20));
        assert!(!selected(&r, Path::new("Cut.mov"), 100));
        assert!(!selected(
            &Rule::default(),
            Path::new("client_secret_x.json"),
            200
        ));
        assert!(!selected(
            &Rule::default(),
            Path::new("new.crdownload"),
            200
        ));
    }
    #[test]
    fn requires_two_stable_scans_and_skips_known() {
        let mut r = Rule::default();
        let mut scan = Scan::new();
        scan.insert("a".into(), ("x".into(), "start".into()));
        assert!(stable(&r, &scan, &Scan::new()).is_empty());
        assert_eq!(stable(&r, &scan, &scan).len(), 1);
        r.seen.insert("a".into(), "start".into());
        assert!(stable(&r, &scan, &scan).is_empty());
        let old = scan.clone();
        scan.get_mut("a").unwrap().1 = "changed".into();
        assert!(stable(&r, &scan, &old).is_empty());
        assert_eq!(stable(&r, &scan, &scan).len(), 1);
    }
}
