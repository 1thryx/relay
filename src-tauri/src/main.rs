#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod auth;
mod automation;
mod capture;
mod catalog;
mod db;
mod desk;
mod discovery;
mod download;
mod drive;
mod identities;
mod media;
mod native;
mod preview;
mod providers;
mod queue;
mod recorder;
mod release;
mod rename;
mod security;
mod shelf;
mod sync;
mod tasks;
mod upload;
mod vault;
mod worker;
use queue::Job;
use serde_json::{json, Value as Val};
use std::{
    collections::{HashMap, HashSet},
    io::Write,
    path::PathBuf,
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
type R<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
fn uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}
struct App {
    vault: vault::Lockbox,
    recorder: recorder::Recorder,
    pool: tasks::Pool,
    indexing: tokio::sync::Mutex<()>,
    scanning: tokio::sync::Mutex<()>,
    db: db::Db,
    dir: PathBuf,
    http: reqwest::Client,
    tokens: tokio::sync::Mutex<HashMap<String, (String, i64)>>,
    jobs: Mutex<HashMap<String, Job>>,
    shelf: Mutex<Vec<PathBuf>>,
    automation: Mutex<()>,
    allowed: Mutex<HashSet<PathBuf>>,
    wake: tokio::sync::Notify,
    sync_gates: Mutex<HashMap<String, tokio::time::Instant>>,
    gate: tokio::sync::Mutex<tokio::time::Instant>,
    config: Mutex<()>,
    clipboard: tokio::sync::Mutex<()>,
}
impl App {
    fn validate(&self, u: &str) -> R<()> {
        if u.is_empty() || self.db.read("active") != u {
            return Err("Select a connected Google account first.".into());
        }
        security::id(u)?;
        Ok(())
    }
}
fn log_error(s: &App, category: &'static str) {
    let p = s.dir.join("relay.log");
    if p.metadata().map(|m| m.len() > 262144).unwrap_or(false) {
        let _ = std::fs::remove_file(&p);
    }
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(p)
    {
        let _ = writeln!(f, "{} {category}", chrono::Utc::now().to_rfc3339());
    }
}
#[tauri::command]
async fn snapshot(s: State<'_, App>) -> R<Val> {
    let mut v = s.db.snapshot()?;
    v["builtInGoogle"] = json!(auth::bundled());
    v["updatesEnabled"] = json!(release::endpoint().is_some());
    v["googleCapabilities"] = json!(providers::Provider::capabilities(&providers::Google));
    v["warning"] = s.db.read("warning");
    Ok(v)
}
#[tauri::command]
async fn account(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    uid: String,
    full: bool,
) -> R<bool> {
    match action.as_str() {
        "cancelSignIn" => {
            auth::cancel();
            return Ok(true);
        }
        "import" => {
            if auth::bundled() {
                return Err("This build already includes Google sign-in.".into());
            }
            if !auth::import(app.clone(), &s).await? {
                return Ok(false);
            }
        }
        "connect" => auth::connect(&s, full, None).await?,
        "reconnect" => auth::connect(&s, identities::reconnect(&s.db, &uid)?, Some(&uid)).await?,
        "switch" => {
            let _guard = s.automation.lock().unwrap();
            identities::activate(&s.db, &uid)?;
        }
        "disconnect" => auth::disconnect(&s, security::id(&uid)?).await?,
        _ => return Err("Invalid account action.".into()),
    }
    vault::lock(&app, &s);
    app.emit("changed", ()).map_err(err)?;
    Ok(true)
}
#[tauri::command]
async fn preferences(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    local: bool,
    patch: Val,
) -> R<()> {
    let _guard = s.config.lock().unwrap();
    let k = if local {
        s.validate(&uid)?;
        format!("local:{uid}")
    } else {
        "prefs".into()
    };
    let mut v = s.db.read(&k);
    if !v.is_object() {
        v = json!({})
    }
    for (key, value) in patch.as_object().ok_or("Invalid settings.")? {
        if !local {
            match key.as_str() {
                "explorer" | "startup" => {
                    native::registry(key, value.as_bool().ok_or("Expected a switch.")?)?
                }
                "spotlight" => {
                    native::spotlight(&app, value == true)?;
                }
                "hotkey" => {
                    native::shortcut(&app, value.as_str().ok_or("Expected a shortcut.")?)?;
                    s.db.write("warning", Val::Null)?
                }
                "top" => {
                    if let Some(w) = app.get_webview_window("quick") {
                        w.set_always_on_top(value == true).map_err(err)?
                    }
                }
                _ => (),
            }
        }
        v[key] = value.clone()
    }
    s.db.write(&k, v)?;
    s.wake.notify_one();
    app.emit("changed", ()).map_err(err)
}
#[tauri::command]
async fn drive_action(s: State<'_, App>, uid: String, action: drive::Action) -> R<Val> {
    s.validate(&uid)?;
    let v = drive::action(&s, &uid, action).await;
    if let Ok(result) = &v {
        if result["storageQuota"].is_object() {
            let _ = catalog::quota(&s.db, &uid, &result["storageQuota"]);
        }
    }
    if let Err(e) = &v {
        log_error(&s, "Drive request failed");
        if e.contains("authorization expired") {
            s.tokens.lock().await.remove(&uid);
        }
    }
    v
}
#[tauri::command]
async fn preview_file(
    s: State<'_, App>,
    uid: String,
    file: String,
    thumb: bool,
    version: String,
) -> R<tauri::ipc::Response> {
    s.validate(&uid)?;
    Ok(tauri::ipc::Response::new(
        preview::preview(&s, &uid, &file, thumb, &version).await?,
    ))
}
#[tauri::command]
async fn pick(app: AppHandle, kind: String) -> R<Vec<PathBuf>> {
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<App>();
        let paths = native::pick(&app, &s, &kind)?;
        s.allowed.lock().unwrap().extend(paths.clone());
        if kind == "directory" {
            app.emit("changed", ()).map_err(err)?
        }
        Ok(paths)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn upload_files(
    app: AppHandle,
    uid: String,
    paths: Vec<PathBuf>,
    options: queue::Options,
    start_at: Option<i64>,
) -> R<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<App>();
        s.validate(&uid)?;
        let mut jobs = queue::plan(&s, &uid, paths, options)?;
        for job in &mut jobs {
            job.start_at = start_at.unwrap_or(0).max(0);
        }
        s.validate(&uid)?;
        queue::enqueue(&s, &app, jobs)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn download_file(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    file: String,
    format: String,
) -> R<()> {
    s.validate(&uid)?;
    let j = download::prepare(&s, &app, &uid, &file, &format).await?;
    queue::enqueue(&s, &app, vec![j])
}
#[tauri::command]
async fn command(
    app: AppHandle,
    s: State<'_, App>,
    uid: String,
    action: String,
    value: String,
) -> R<()> {
    match action.as_str() {
        "web" => return security::browser(&value),
        "quick" | "main" => return native::show(&app, &action),
        "copy" => return native::copy(&value),
        "clearCache" => {
            s.db.conn()
                .execute_batch("DELETE FROM cache; DELETE FROM scans;")
                .map_err(err)?;
            return Ok(());
        }
        "clearWarning" => return s.db.write("warning", Val::Null),
        _ => s.validate(&uid)?,
    }
    match action.as_str() {
        "collectDownload" => {
            let p = s
                .jobs
                .lock()
                .unwrap()
                .get(&value)
                .filter(|j| j.owner == uid && j.download() && j.state == "Completed")
                .map(|j| j.path.clone())
                .ok_or("Download unavailable.")?;
            if !desk::valid(&p) || !p.is_file() {
                return Err("This download has moved or is unavailable.".into());
            }
            s.allowed.lock().unwrap().insert(p.clone());
            desk::desk(app, s, "add".into(), vec![p])?;
            Ok(())
        }
        "reveal" | "open" => {
            let jobs = s.jobs.lock().unwrap();
            let j = jobs
                .get(&value)
                .filter(|j| j.owner == uid && j.download() && j.state == "Completed")
                .ok_or("Download unavailable.")?;
            native::open(&j.path, action == "reveal")
        }
        "clearHistory" => {
            let mut jobs = s.jobs.lock().unwrap();
            if jobs.values().any(|j| j.owner == uid && !j.finished()) {
                return Err("Finish or cancel pending transfers before clearing history.".into());
            }
            s.db.conn()
                .execute("DELETE FROM history WHERE owner=?", [&uid])
                .map_err(err)?;
            s.db.conn()
                .execute("DELETE FROM transfers WHERE owner=?", [&uid])
                .map_err(err)?;
            jobs.retain(|_, j| j.owner != uid);
            app.emit("changed", ()).map_err(err)
        }
        _ => queue::control(&s, &app, &uid, &value, &action),
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            let _ = native::show(app, "main");
            if let Err(e) = native::incoming(app, args) {
                let _ = app.emit("problem", e);
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .register_asynchronous_uri_scheme_protocol("relaymedia", |ctx, req, res| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                let r = preview::stream(&app.state::<App>(), req)
                    .await
                    .unwrap_or_else(|_| {
                        tauri::http::Response::builder()
                            .status(416)
                            .body(Vec::new())
                            .unwrap()
                    });
                res.respond(r)
            });
        })
        .setup(|a| {
            let dir = a.path().app_local_data_dir()?;
            release::boot(&dir);
            let db = db::Db::open(&dir).map_err(std::io::Error::other)?;
            identities::startup(&db).map_err(std::io::Error::other)?;
            let jobs = queue::restore(&db).map_err(std::io::Error::other)?;
            let http = reqwest::Client::builder()
                .https_only(true)
                .redirect(reqwest::redirect::Policy::custom(|attempt| {
                    if attempt.status().as_u16() == 308 {
                        return attempt.stop();
                    }
                    let dest = attempt.url();
                    if attempt.previous().len() < 4
                        && dest.scheme() == "https"
                        && dest.host_str().is_some_and(|h| {
                            h.ends_with(".googleusercontent.com")
                                || h.ends_with(".googleapis.com")
                                || h == "drive.google.com"
                        })
                    {
                        attempt.follow()
                    } else {
                        attempt.stop()
                    }
                }))
                .connect_timeout(Duration::from_secs(20))
                .read_timeout(Duration::from_secs(90))
                .build()?;
            a.manage(App {
                vault: Default::default(),
                recorder: Default::default(),
                indexing: Default::default(),
                scanning: Default::default(),
                pool: tasks::Pool::new(&db),
                shelf: Mutex::new(shelf::restore(&db).map_err(std::io::Error::other)?),
                dir,
                db,
                http,
                jobs: Mutex::new(jobs),

                automation: Mutex::default(),
                allowed: Mutex::default(),
                tokens: Default::default(),
                wake: Default::default(),
                sync_gates: Default::default(),
                gate: tokio::sync::Mutex::new(tokio::time::Instant::now()),
                config: Mutex::new(()),
                clipboard: Default::default(),
            });
            let s = a.state::<App>();
            let handle = a.handle();
            native::tray(handle)?;
            native::restore_window(handle)?;
            let warning = native::shortcut(
                handle,
                s.db.read("prefs")["hotkey"]
                    .as_str()
                    .unwrap_or("Ctrl+Shift+U"),
            )
            .err();
            let warning = warning.or_else(|| {
                native::spotlight(handle, s.db.read("prefs")["spotlight"] == true).err()
            });
            let _ = s.db.write("warning", json!(warning));
            if let Err(e) = native::incoming(handle, std::env::args().collect()) {
                let _ = s.db.write("warning", json!(e));
            }
            tauri::async_runtime::spawn(vault::monitor(handle.clone()));
            tauri::async_runtime::spawn(sync::scheduler(handle.clone()));
            tauri::async_runtime::spawn(automation::run(handle.clone()));
            tauri::async_runtime::spawn(queue::schedule(handle.clone()));
            s.wake.notify_one();
            Ok(())
        })
        .on_window_event(native::window)
        .invoke_handler(tauri::generate_handler![
            snapshot,
            release::maintenance,
            vault::vault_action,
            identities::personalize,
            recorder::recorder,
            capture::copy_png,
            capture::canvas_image,
            capture::canvas_export,
            sync::reconcile,
            sync::sync_pairs,
            catalog::catalog,
            catalog::local_index,
            tasks::work,
            automation::workflows,
            desk::desk,
            shelf::shelves,
            rename::rename_local,
            desk::tool,
            desk::replace_file,
            desk::index_drive,
            desk::cloud,
            auth::recent_client,
            account,
            command,
            pick,
            upload_files,
            download_file,
            drive_action,
            preview_file,
            preferences
        ])
        .run(tauri::generate_context!())
        .expect("Rivlea could not initialize. Check WebView2 and the local app data directory.");
}
