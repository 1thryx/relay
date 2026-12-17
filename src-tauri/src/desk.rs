use crate::*;
use std::{path::Path, process::Stdio};
use tokio::io::AsyncWriteExt;

fn file_info(path: &Path) -> Val {
    let meta = path.metadata().ok();
    json!({"path":path,"stamp":rename::stamp(path),"name":path.file_name().unwrap_or_default().to_string_lossy(),"size":meta.as_ref().map(|m|m.len()).unwrap_or(0),"folder":path.is_dir(),"missing":meta.is_none()||!valid(path)})
}
pub fn valid(path: &Path) -> bool {
    path.is_absolute() && automation::regular(path) && !auth::client_file(path)
}
fn interpreter(s: &App) -> PathBuf {
    s.dir.join("tools/Scripts/python.exe")
}

#[tauri::command]
pub fn desk(app: AppHandle, s: State<'_, App>, action: String, paths: Vec<PathBuf>) -> R<Val> {
    let mut guard = s.shelf.lock().unwrap();
    let mut items = guard.clone();
    match action.as_str() {
        "status" => {
            return Ok(
                json!({"undo":rename::undo_count(&s.db)?,"current":shelf::current(&s.db),"shelves":shelf::list(&s.db)?,"installed":interpreter(&s).is_file(),"items":items.iter().map(|p|file_info(p)).collect::<Vec<_>>()}),
            )
        }
        "add" | "replace" => {
            let allowed = s.allowed.lock().unwrap();
            if paths.iter().any(|p| !allowed.contains(p) || !valid(p)) {
                return Err("Choose regular files or folders. Links and Google credentials stay out of the shelf.".into());
            }
            if action == "replace" {
                items.clear();
            }
            for p in paths {
                if !items.contains(&p) {
                    items.push(p)
                }
            }
        }
        "clear" => items.clear(),
        "remove" => items.retain(|p| !paths.contains(p)),
        "reveal" => {
            let p = paths.first().ok_or("Pick a file first.")?;
            if !items.contains(p) && !s.allowed.lock().unwrap().contains(p) {
                return Err("Select a file first.".into());
            }
            native::open(p, true)?;
            return Ok(Val::Null);
        }
        "up" | "down" => {
            if let Some(i) = items.iter().position(|p| paths.first() == Some(p)) {
                let n = if action == "up" {
                    i.saturating_sub(1)
                } else {
                    (i + 1).min(items.len() - 1)
                };
                items.swap(i, n);
            }
        }
        _ => return Err("Unknown shelf action.".into()),
    }
    if items.len() > 5000 {
        return Err("Use up to 5000 references per shelf.".into());
    }
    shelf::persist(&s.db, &items)?;
    *guard = items;
    drop(guard);
    app.emit("shelf", ()).map_err(err)?;
    Ok(Val::Null)
}

#[tauri::command]
pub async fn index_drive(
    s: State<'_, App>,
    uid: String,
    owner: String,
    cursor: String,
    file: Option<String>,
) -> R<Val> {
    s.validate(&uid)?;
    if !s.db.profiles()?.iter().any(|p| p["id"] == owner) {
        return Err("Connect this account first.".into());
    }
    if let Some(id) = file {
        let v = drive::get(&s, &owner, &id).await?;
        return Ok(
            json!({"id":v["id"],"size":v["size"],"trashed":v["trashed"],"md5Checksum":v["md5Checksum"]}),
        );
    }
    let mut r=s.http.get(format!("{}/files",drive::API)).bearer_auth(auth::token(&s,&owner).await?)
 .query(&[("q","trashed = false and 'me' in owners"),("fields","nextPageToken,incompleteSearch,files(id,name,size,quotaBytesUsed,md5Checksum,mimeType,parents,webViewLink,modifiedTime,viewedByMeTime,shared,createdTime)"),("pageSize","1000"),("spaces","drive")]);
    if !cursor.is_empty() {
        r = r.query(&[("pageToken", cursor)])
    }
    drive::api(r).await
}
#[tauri::command]
pub async fn replace_file(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    file: String,
    path: PathBuf,
) -> R<()> {
    s.validate(&uid)?;
    let meta = drive::get(&s, &uid, &file).await?;
    let name = meta["name"].as_str().ok_or("Missing file name.")?;
    if meta["trashed"] == true
        || meta["mimeType"]
            .as_str()
            .unwrap_or("")
            .starts_with("application/vnd.google-apps.")
        || !path.is_file()
        || !valid(&path)
        || path.metadata().map_err(err)?.len() == 0
        || Path::new(name).extension().map(|e| e.to_ascii_lowercase())
            != path.extension().map(|e| e.to_ascii_lowercase())
    {
        return Err(
            "Pick a nonempty file with the same extension as the original Drive file.".into(),
        );
    }
    s.validate(&uid)?;
    let mut jobs = queue::plan(
        &s,
        &uid,
        vec![path],
        queue::Options {
            parent: "root".into(),
            group: String::new(),
            access: Default::default(),
            copy: false,
            media: Val::Null,
        },
    )?;
    if jobs.len() != 1 || jobs[0].kind != "upload" {
        return Err("Choose one file.".into());
    }
    jobs[0].replacement = file;
    jobs[0].name = name.into();
    queue::enqueue(&s, &app, jobs)
}

pub(crate) fn on_path(exe: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .map(|p| p.join(exe))
        .find(|p| p.is_file())
}
#[tauri::command]
pub async fn tool(
    app: AppHandle,
    s: State<'_, App>,
    op: String,
    paths: Vec<PathBuf>,
    options: Val,
) -> R<Val> {
    if op.len() > 32 || !op.bytes().all(|b| b.is_ascii_lowercase()) {
        return Err("Invalid tool.".into());
    }
    let capture = matches!(op.as_str(), "capture" | "record");
    if capture && options["consent"] != true {
        return Err("Confirm screen capture first.".into());
    }
    let bytes = {
        let shelf = s.shelf.lock().unwrap();
        paths
            .iter()
            .filter(|p| shelf.contains(p))
            .filter_map(|p| p.metadata().ok())
            .map(|m| m.len())
            .sum()
    };
    tasks::run(
        &app,
        &s,
        if capture { "Capture" } else { "File tools" },
        &op,
        bytes,
        process(&s, &op, paths, options),
    )
    .await
}
async fn process(s: &App, op: &str, paths: Vec<PathBuf>, options: Val) -> R<Val> {
    if !interpreter(&s).is_file() {
        return Err("Install the local tools pack using scripts/install-tools.ps1 first.".into());
    }
    if paths.len() > 500 {
        return Err("Process up to 500 files at once.".into());
    }
    {
        let items = s.shelf.lock().unwrap();
        if paths
            .iter()
            .any(|p| !items.contains(p) || !p.is_file() || !valid(p))
        {
            return Err("Add regular files to the shelf first. Remove folders, links and unavailable items.".into());
        }
    }
    let dir = s.dir.join("workshop").join(uuid());
    tokio::fs::create_dir_all(&dir).await.map_err(err)?;
    let mut cmd = tokio::process::Command::new(interpreter(&s));
    cmd.args(["-I","-X","utf8","-c","import sys,json; source=sys.stdin.readline(); exec(compile(json.loads(source),'relay_tools.py','exec'))"])
 .current_dir(&dir).kill_on_drop(true).creation_flags(0x08000000)
 .env("TEMP",&dir).env("TMP",&dir).env_remove("RELAY_CLIENT_ID").env_remove("RELAY_CLIENT_SECRET")
 .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = cmd.spawn().map_err(err)?;
    let _containment = worker::contain(&child)?;
    let mut input = child.stdin.take().unwrap();
    let whisper = s.dir.join("tools/whisper/whisper-cli.exe");
    let data = json!({"op":op,"files":paths,"options":options,"out":dir,"ffmpeg":on_path("ffmpeg.exe"),"whisper":if whisper.is_file(){Some(whisper)}else{on_path("whisper-cli.exe")},"models":s.dir.join("models")});
    let payload = format!("{}\n{}", json!(include_str!("relay_tools.py")), data);
    input.write_all(payload.as_bytes()).await.map_err(err)?;
    drop(input);
    let output = tokio::time::timeout(Duration::from_secs(3600), child.wait_with_output())
        .await
        .map_err(|_| "Processing timed out.")?
        .map_err(err)?;
    let v: Val = serde_json::from_slice(&output.stdout).map_err(|_| {
        "Tool could not finish. Check the local tools installation and available disk space."
    })?;
    if let Some(e) = v["error"].as_str() {
        return Err(e.into());
    }
    let files: Vec<PathBuf> = serde_json::from_value(v["files"].clone()).map_err(err)?;
    let base = dir.canonicalize().map_err(err)?;
    for p in &files {
        if !p.is_file() || !valid(p) || !p.canonicalize().map_err(err)?.starts_with(&base) {
            return Err("Unsafe tool output.".into());
        }
    }
    s.allowed.lock().unwrap().extend(files);
    Ok(v)
}
pub(crate) fn remote_path(remote: &str, path: &str) -> R<String> {
    if remote.is_empty()
        || remote.starts_with(['-', ' '])
        || !remote
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b" _-".contains(&c))
        || path.contains([':', '\\', '\n', '\r', '\0'])
        || path.split('/').any(|p| p == ".." || p == ".")
    {
        return Err("Invalid cloud path.".into());
    }
    Ok(format!("{remote}:{}", path.trim_matches('/')))
}
async fn rclone(s: &App, args: &[&str]) -> R<Vec<u8>> {
    let local = s.dir.join("tools/rclone.exe");
    let exe = if local.is_file() {
        local
    } else {
        on_path("rclone.exe")
            .ok_or("Install rclone and connect providers with rclone config first.")?
    };
    let mut child = tokio::process::Command::new(exe)
        .env_remove("RELAY_CLIENT_ID")
        .env_remove("RELAY_CLIENT_SECRET")
        .args(args)
        .args([
            "--ask-password=false",
            "--retries",
            "1",
            "--log-level",
            "ERROR",
        ])
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .creation_flags(0x08000000)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    use tokio::io::AsyncReadExt;
    let mut out = vec![];
    child
        .stdout
        .take()
        .ok_or("No provider output.")?
        .take(16 * 1024 * 1024 + 1)
        .read_to_end(&mut out)
        .await
        .map_err(err)?;
    if out.len() > 16 * 1024 * 1024 {
        return Err("Folder listing exceeds 16 MiB. Choose a smaller folder.".into());
    }
    if !child.wait().await.map_err(err)?.success() {
        return Err("rclone could not finish. Check your connection, remote paths and provider permissions.".into());
    }
    Ok(out)
}
#[tauri::command]
pub async fn cloud(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    remote: String,
    path: String,
    target: String,
    folder: String,
    paths: Option<Vec<PathBuf>>,
) -> R<Val> {
    if action == "configure" {
        let exe = s.dir.join("tools/rclone.exe");
        if !exe.is_file() {
            return Err(
                "Install the bundled cloud pack first, or use rclone config from a terminal."
                    .into(),
            );
        }
        use std::os::windows::process::CommandExt;
        std::process::Command::new(exe)
            .arg("config")
            .env_remove("RELAY_CLIENT_ID")
            .env_remove("RELAY_CLIENT_SECRET")
            .creation_flags(0x10)
            .spawn()
            .map_err(err)?;
        return Ok(Val::Null);
    }
    let label = match action.as_str() {
        "copy" => "Copy between providers",
        "send" => "Send shelf",
        "export" => "Export from provider",
        _ => "Browse",
    };
    let op = bridge(&s, action, remote, path, target, folder, paths);
    if label == "Browse" {
        op.await
    } else {
        tasks::run(&app, &s, "Cloud Bridge", label, 0, op).await
    }
}
pub(crate) async fn bridge(
    s: &App,
    action: String,
    remote: String,
    path: String,
    target: String,
    folder: String,
    paths: Option<Vec<PathBuf>>,
) -> R<Val> {
    let list = rclone(&s, &["listremotes", "--long"]).await?;
    let config = String::from_utf8_lossy(&list);
    let remotes = config
        .lines()
        .filter_map(|line| line.split_once(':'))
        .filter_map(|(n, k)| {
            remote_path(n, "").ok()?;
            providers::remote(n, k.trim())
        })
        .collect::<Vec<_>>();
    if action == "remotes" {
        return Ok(json!(remotes));
    }
    if !remotes.iter().any(|r| r["name"] == remote) {
        return Err("Select a configured provider.".into());
    }
    let from = remote_path(&remote, &path)?;
    if action == "list" {
        let v: Val =
            serde_json::from_slice(&rclone(&s, &["lsjson", "--no-mimetype", &from]).await?)
                .map_err(err)?;
        return Ok(v);
    }
    if action == "export" && !path.trim_matches('/').is_empty() {
        let name = path.rsplit('/').next().ok_or("Select one file.")?;
        if name.is_empty() || security::local(name) != name || auth::client_file(Path::new(name)) {
            return Err("This name is not safe for Windows.".into());
        }
        let dir = s.dir.join("workshop").join(uuid());
        tokio::fs::create_dir_all(&dir).await.map_err(err)?;
        let output = dir.join(name);
        rclone(
            s,
            &[
                "copyto",
                "--ignore-existing",
                &from,
                output.to_str().ok_or("Invalid destination.")?,
            ],
        )
        .await?;
        if !output.is_file() || !valid(&output) {
            return Err("No regular file was exported.".into());
        }
        s.allowed.lock().unwrap().insert(output.clone());
        return Ok(json!({"files":[output]}));
    }
    if action == "copy"
        && remote != target
        && remotes.iter().any(|r| r["name"] == target)
        && !path.trim_matches('/').is_empty()
    {
        let dest = remote_path(&target, &folder)?;
        rclone(&s, &["copy", "--ignore-existing", &from, &dest]).await?;
        return Ok(Val::Null);
    }
    if action == "send" {
        let files = s.shelf.lock().unwrap().clone();
        if paths.as_ref() != Some(&files) {
            return Err("The shelf changed. Review the selection and confirm again.".into());
        }
        if files.is_empty() || files.iter().any(|p| !valid(p) || !p.is_file()) {
            return Err("Choose only regular files on your shelf.".into());
        }
        for file in files {
            rclone(
                &s,
                &[
                    "copy",
                    "--ignore-existing",
                    file.to_str().ok_or("Invalid path.")?,
                    &from,
                ],
            )
            .await?;
        }
        return Ok(Val::Null);
    }
    Err("Choose a different destination provider.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn confines_remote_args() {
        assert!(remote_path("-x", "x").is_err());
        assert!(remote_path("photos", "../x").is_err());
        assert!(remote_path(":local", "etc").is_err());
        assert_eq!(
            remote_path("One Drive", "/Photos/").unwrap(),
            "One Drive:Photos"
        );
    }
}
