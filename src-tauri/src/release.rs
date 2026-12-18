//! Only fixed, build-time capabilities are available to the webview.
use crate::*;
use std::{path::Path, process::Stdio, sync::OnceLock};
use tauri_plugin_updater::UpdaterExt;
use url::Url;
static ROOT: OnceLock<PathBuf> = OnceLock::new();
static MAINTENANCE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const PACK_SCRIPT: &str = include_str!("../../scripts/install-tools.ps1");
const PACK_LOCK: &str = include_str!("../../scripts/tools-windows.lock");

fn valid_endpoint(raw: &str) -> Option<Url> {
    let u = Url::parse(raw).ok()?;
    (u.scheme() == "https"
        && u.username().is_empty()
        && u.password().is_none()
        && u.domain().is_some()
        && u.query().is_none()
        && u.fragment().is_none()
        && u.path().ends_with(".json"))
    .then_some(u)
}
pub fn endpoint() -> Option<Url> {
    option_env!("RIVLEA_UPDATE_URL").and_then(valid_endpoint)
}
pub fn tool_dir() -> Option<&'static PathBuf> {
    ROOT.get()
}

fn support() -> Option<&'static str> {
    option_env!("RIVLEA_SUPPORT_EMAIL").filter(|v| {
        v.len() < 150
            && v.matches('@').count() == 1
            && v.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"@._+-".contains(&c))
    })
}
fn incident(dir: &Path, kind: &str) {
    // No source paths, exception strings, identifiers, tokens or clipboard text.
    if !matches!(kind, "rust" | "render" | "startup" | "script" | "promise") {
        return;
    }
    let report = json!({"at":now(),"version":env!("CARGO_PKG_VERSION"),"kind":kind});
    let _ = std::fs::write(dir.join("last-incident.json"), report.to_string());
}
pub fn boot(dir: &Path) {
    let _ = ROOT.set(dir.join("tools"));
    let dir = dir.to_owned();
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        incident(&dir, "rust");
        previous(info);
    }));
}
fn last(dir: &Path) -> Option<Val> {
    let path = dir.join("last-incident.json");
    if path.metadata().ok()?.len() > 512 {
        return None;
    }
    let v: Val = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    let kind = v["kind"].as_str()?;
    let ver = v["version"].as_str()?;
    if !matches!(kind, "rust" | "render" | "startup" | "script" | "promise")
        || !ver.bytes().all(|b| b.is_ascii_digit() || b == b'.')
        || ver.len() > 20
    {
        return None;
    }
    Some(json!({"at":v["at"].as_i64()?,"version":ver,"kind":kind}))
}
fn status(s: &App) -> Val {
    let tools = s.dir.join("tools");
    let has = |file: &str| s.dir.join("models").join(file).is_file();
    json!({
        "core":desk::interpreter(s).is_file() && !tools.join(".setup-pending").is_file() && has("u2netp.onnx"),
        "media":desk::on_path("ffmpeg.exe").is_some() && desk::on_path("ffprobe.exe").is_some(),
        "cloud":tools.join("rclone.exe").is_file(),
        "ai":(["clip-text.onnx","clip-vision.onnx","minilm.onnx","minilm.json","clip.json"].iter().all(|v|has(v))),
        "speech":tools.join("whisper/whisper-cli.exe").is_file() && has("ggml-base.bin"),
        "support":support(),"incident":last(&s.dir)
    })
}
fn switches(name: &str, core: bool) -> R<&'static str> {
    match (name, core) {
        ("core", _) => Ok(""),
        ("media", _) => Ok("-OnlyExtras -WithMedia"),
        ("cloud", _) => Ok("-OnlyExtras -WithCloud"),
        ("ai", true) => Ok("-OnlyExtras -WithAI"),
        ("ai", false) => Ok("-WithAI"),
        ("speech", true) => Ok("-OnlyExtras -WithSpeech"),
        ("speech", false) => Ok("-WithSpeech"),
        _ => Err("Unknown component.".into()),
    }
}
async fn setup(s: &App, name: &str) -> R<Val> {
    let _busy = MAINTENANCE
        .try_lock()
        .map_err(|_| "Another installation is in progress.")?;
    let flags = switches(name, status(s)["core"] == true)?;
    let cache = s.dir.join("pack-downloads");
    tokio::fs::create_dir_all(&cache).await.map_err(err)?;
    let lock = cache.join("tools-windows.lock");
    tokio::fs::write(&lock, PACK_LOCK).await.map_err(err)?;
    let host = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows directory missing.")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    if !host.is_absolute() || !host.is_file() {
        return Err("Windows PowerShell is unavailable.".into());
    }
    // Only compile-time script content and the static options above reach the command.
    let fixed = PACK_SCRIPT.replace("$PSScriptRoot", "$env:RIVLEA_SETUP");
    let command = format!("& {{\n{fixed}\n}} {flags}");
    let mut child = tokio::process::Command::new(host)
        .args(["-NoProfile", "-NonInteractive", "-Command", &command])
        .env_remove("RELAY_CLIENT_ID")
        .env_remove("RELAY_CLIENT_SECRET")
        .env_remove("TAURI_SIGNING_PRIVATE_KEY")
        .env_remove("TAURI_SIGNING_PRIVATE_KEY_PASSWORD")
        .env("RIVLEA_SETUP", &cache)
        .env("TEMP", &cache)
        .env("TMP", &cache)
        .current_dir(&cache)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .creation_flags(0x08000000)
        .spawn()
        .map_err(err)?;
    let _guard = worker::contain(&child)?;
    let exit = tokio::time::timeout(Duration::from_secs(3600), child.wait())
        .await
        .map_err(|_| "Installation timed out. Check your connection and retry.")?
        .map_err(err)?;
    let ready = status(s);
    if !exit.success() || ready[name] != true {
        return Err("Installation didn’t finish. Check disk space, connection and Windows policy, then retry from Local tools.".into());
    }
    Ok(ready)
}
fn idle(s: &App) -> R<()> {
    if s.recorder.active()
        || auth::logging_in()
        || s.indexing.try_lock().is_err()
        || s.scanning.try_lock().is_err()
        || s.jobs
            .lock()
            .unwrap()
            .values()
            .any(|j| !j.finished() && !matches!(j.state.as_str(), "Paused" | "Failed"))
        || s.db
            .conn()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM work WHERE state IN ('Running','Queued'))",
                [],
                |r| r.get::<_, bool>(0),
            )
            .map_err(err)?
    {
        return Err("Finish active tasks and recordings before updating.".into());
    }
    Ok(())
}
async fn update(app: &AppHandle, s: &App, install: bool, requested: &str) -> R<Val> {
    let _busy = MAINTENANCE
        .try_lock()
        .map_err(|_| "An update or setup is in progress.")?;
    let url = endpoint().ok_or("Updates are offline for this private build.")?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url.clone()])
        .map_err(err)?
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(err)?;
    let Some(next) = updater
        .check()
        .await
        .map_err(|_| "Could not check for updates. Please try again later.")?
    else {
        return Ok(Val::Null);
    };
    if next.download_url.origin() != url.origin()
        || !next.download_url.path().ends_with(".exe")
        || next.signature.is_empty()
    {
        return Err("Unexpected update source. Installation stopped.".into());
    }
    if !install {
        return Ok(json!({"version":next.version}));
    }
    if next.version != requested {
        return Err("The available version changed. Check again.".into());
    }
    idle(s)?;
    let data = next
        .download(|_, _| {}, || {})
        .await
        .map_err(|_| "The download or signature check failed. The current version is unchanged.")?;
    idle(s)?;
    next.install(data)
        .map_err(|_| "Could not start the verified update.")?;
    Ok(Val::Null)
}
#[tauri::command]
pub async fn maintenance(
    app: AppHandle,
    window: tauri::Window,
    s: State<'_, App>,
    action: String,
    value: Option<String>,
) -> R<Val> {
    if window.label() != "main" {
        return Err("Use the main Rivlea window.".into());
    }
    let value = value.as_deref().unwrap_or_default();
    match action.as_str() {
        "status" => Ok(status(&s)),
        "install" => {
            switches(value, false)?;
            tasks::run(
                &app,
                &s,
                "Setup",
                &format!("Install {value}"),
                0,
                setup(&s, value),
            )
            .await
        }
        "incident" => {
            incident(&s.dir, value);
            Ok(Val::Null)
        }
        "draft" => {
            let to = support().ok_or("No support address configured.")?;
            if value.trim().is_empty() || value.len() > 5000 {
                return Err("Shorten your message or copy the report.".into());
            }
            security::draft(to, value)?;
            Ok(Val::Null)
        }
        "forget" => {
            let path = s.dir.join("last-incident.json");
            if path.exists() {
                std::fs::remove_file(path).map_err(err)?
            }
            Ok(status(&s))
        }
        "check" | "update" => update(&app, &s, action == "update", value).await,
        _ => Err("Unknown support operation.".into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installer_only_accepts_known_packs() {
        assert_eq!(switches("ai", false).unwrap(), "-WithAI");
        assert_eq!(switches("cloud", true).unwrap(), "-OnlyExtras -WithCloud");
        for v in ["", "all", "-WithAI", "media --test", "core\n"] {
            assert!(switches(v, false).is_err())
        }
    }
    #[test]
    fn update_urls_require_a_clean_https_feed() {
        assert!(valid_endpoint("https://downloads.example.org/latest.json").is_some());
        for src in [
            "http://example.org/latest.json",
            "https://user@example.org/feed.json",
            "https://example.org/feed.json?k=s",
            "file:///temp.json",
        ] {
            assert!(valid_endpoint(src).is_none())
        }
    }
    #[test]
    fn crash_notes_are_bounded_and_allowlisted() {
        let f = std::env::temp_dir().join(uuid());
        std::fs::create_dir(&f).unwrap();
        incident(&f, "render");
        let before = last(&f).unwrap();
        assert_eq!(before.as_object().unwrap().len(), 3);
        incident(&f, "a private filename");
        assert_eq!(last(&f), Some(before));
        std::fs::remove_file(f.join("last-incident.json")).unwrap();
        std::fs::remove_dir(f).unwrap();
    }
}
