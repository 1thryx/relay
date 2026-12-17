use crate::*;
use std::path::{Path, PathBuf};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

pub fn copy(text: &str) -> R<()> {
    if text.is_empty() || text.len() > 2_000_000 {
        return Err("Choose files with available sharing links.".into());
    }
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text))
        .map_err(|_| "Clipboard unavailable. Copy the link again.".into())
}
pub fn paste(s: &App) -> R<Vec<PathBuf>> {
    let mut c = arboard::Clipboard::new().map_err(err)?;
    if let Ok(paths) = c.get().file_list() {
        if !paths.is_empty() {
            return Ok(paths);
        }
    }
    let img = c
        .get_image()
        .map_err(|_| "Copy files in Explorer or take a screenshot, then press Ctrl+V.")?;
    let dir = s.dir.join("paste");
    std::fs::create_dir_all(&dir).map_err(err)?;
    let prefix = security::local(
        s.db.read("prefs")["screenshot"]
            .as_str()
            .unwrap_or("Screenshot"),
    );
    let p = dir.join(format!(
        "{} {}-{}.png",
        prefix,
        chrono::Local::now().format("%Y-%m-%d %H%M%S"),
        &uuid()[..5]
    ));
    image::save_buffer(
        &p,
        &img.bytes,
        img.width as u32,
        img.height as u32,
        image::ColorType::Rgba8,
    )
    .map_err(err)?;
    Ok(vec![p])
}
pub fn pick(a: &AppHandle, s: &App, kind: &str) -> R<Vec<PathBuf>> {
    let p = match kind {
        "paste" => return paste(s),
        "files" => a.dialog().file().blocking_pick_files(),
        "folder" => a.dialog().file().blocking_pick_folders(),
        "directory" => a.dialog().file().blocking_pick_folder().map(|p| vec![p]),
        _ => return Err("Invalid selection type.".into()),
    };
    let paths: Vec<_> = p
        .unwrap_or_default()
        .into_iter()
        .map(|p| p.into_path().map_err(err))
        .collect::<R<_>>()?;
    if kind == "directory" {
        if let Some(p) = paths.first() {
            s.db.write("download", json!(p))?
        }
        return Ok(vec![]);
    }
    Ok(paths)
}
pub fn open(p: &Path, reveal: bool) -> R<()> {
    if !p.is_file() && !(reveal && p.is_dir()) {
        return Err("File no longer exists at the download location.".into());
    }
    let ext = p
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if !reveal
        && !matches!(
            ext.as_str(),
            "jpg"
                | "jpeg"
                | "png"
                | "gif"
                | "bmp"
                | "webp"
                | "mp3"
                | "wav"
                | "m4a"
                | "mp4"
                | "mov"
                | "mkv"
                | "txt"
                | "pdf"
                | "docx"
                | "pptx"
                | "xlsx"
                | "csv"
                | "zip"
                | "md"
                | "json"
        )
    {
        return Err("Open this file manually from Explorer after checking its source.".into());
    }
    let mut cmd = std::process::Command::new("explorer.exe");
    if reveal {
        cmd.arg("/select,");
    }
    cmd.arg(p).spawn().map_err(err)?;
    Ok(())
}
pub fn show(a: &AppHandle, label: &str) -> R<()> {
    let win = if let Some(w) = a.get_webview_window(label) {
        w
    } else if label == "quick" {
        let top = a.state::<App>().db.read("prefs")["top"] != false;
        WebviewWindowBuilder::new(a, "quick", WebviewUrl::App("index.html?quick".into()))
            .title("Rivlea Quick Upload")
            .inner_size(414., 510.)
            .min_inner_size(380., 470.)
            .decorations(false)
            .always_on_top(top)
            .center()
            .build()
            .map_err(err)?
    } else {
        return Err("Rivlea window unavailable.".into());
    };
    win.show().map_err(err)?;
    win.unminimize().map_err(err)?;
    win.set_focus().map_err(err)
}
const SPOT: &str = "Ctrl+Shift+Space";
pub fn spotlight(a: &AppHandle, on: bool) -> R<()> {
    let shortcuts = a.global_shortcut();
    if on {
        if shortcuts.is_registered(SPOT) {
            return Err("Change the current Quick Upload shortcut first.".into());
        }
        shortcuts
            .on_shortcut(SPOT, |app, _, e| {
                if e.state == ShortcutState::Pressed {
                    let _ = show(app, "main");
                    let _ = app.emit_to("main", "spotlight", ());
                }
            })
            .map_err(|_| "Ctrl+Shift+Space is unavailable.")?;
    } else if a.state::<App>().db.read("prefs")["spotlight"] == true
        && shortcuts.is_registered(SPOT)
    {
        shortcuts.unregister(SPOT).map_err(err)?;
    }
    Ok(())
}
pub fn shortcut(a: &AppHandle, new: &str) -> R<()> {
    if new.eq_ignore_ascii_case(SPOT) {
        return Err("Ctrl+Shift+Space is reserved for Rivlea Spotlight.".into());
    }
    if new.split('+').count() < 2 {
        return Err("Choose a shortcut with a modifier.".into());
    }
    if a.global_shortcut().is_registered(new) {
        return Ok(());
    }
    a.global_shortcut()
        .on_shortcut(new, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                if let Err(e) = show(app, "quick") {
                    let _ = app.emit("problem", e);
                }
            }
        })
        .map_err(|_| "Global shortcut unavailable. Choose a different shortcut.")?;
    let prev = a.state::<App>().db.read("prefs");
    let old = prev["hotkey"].as_str().unwrap_or("Ctrl+Shift+U");
    if old != new && a.global_shortcut().is_registered(old) {
        a.global_shortcut().unregister(old).map_err(err)?
    }
    Ok(())
}
pub fn registry(setting: &str, on: bool) -> R<()> {
    let exe = std::env::current_exe().map_err(err)?;
    let path = exe.to_str().ok_or("Invalid application path.")?;
    let root = RegKey::predef(HKEY_CURRENT_USER);
    if setting == "startup" {
        let (run, _) = root
            .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
            .map_err(err)?;
        if on {
            run.set_value("RelayDrive", &format!("\"{path}\" --background"))
                .map_err(err)?
        } else if let Err(e) = run.delete_value("RelayDrive") {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(err(e));
            }
        }
    } else if setting == "explorer" {
        for ty in ["*", "Directory"] {
            let k = format!(r"Software\Classes\{ty}\shell\RelayUpload");
            if on {
                let (key, _) = root.create_subkey(&k).map_err(err)?;
                key.set_value("", &"Upload and share with Rivlea")
                    .map_err(err)?;
                key.set_value("Icon", &path).map_err(err)?;
                key.create_subkey("command")
                    .map_err(err)?
                    .0
                    .set_value("", &format!("\"{path}\" --share \"%1\""))
                    .map_err(err)?;
            } else if let Err(e) = root.delete_subkey_all(&k) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    return Err(err(e));
                }
            }
        }
    }
    Ok(())
}
pub fn incoming(a: &AppHandle, args: Vec<String>) -> R<()> {
    let s = a.state::<App>();
    if args.get(1).is_some_and(|v| v == "--share") && s.db.read("prefs")["explorer"] == true {
        let paths: Vec<_> = args
            .into_iter()
            .skip(2)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute() && p.exists())
            .collect();
        let user = s.db.read("active");
        let u = user.as_str().unwrap_or("");
        if !u.is_empty() && !paths.is_empty() {
            s.allowed.lock().unwrap().extend(paths.clone());
            let p = s.db.read(&format!("local:{u}"));
            let o = queue::Options {
                parent: p["destination"]["id"].as_str().unwrap_or("root").into(),
                group: String::new(),
                copy: p["copy"] != false,
                access: serde_json::from_value(p["access"].clone()).unwrap_or_default(),
                media: s.db.read("prefs")["media"].clone(),
            };
            queue::enqueue(&s, a, queue::plan(&s, u, paths, o)?)?;
        } else {
            return Err("Connect a Google account before using Explorer uploads.".into());
        }
    }
    Ok(())
}
pub fn tray(a: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(a, "open", "Open Rivlea", true, None::<&str>)?;
    let quick = MenuItem::with_id(a, "quick", "Quick Upload", true, None::<&str>)?;
    let quit = MenuItem::with_id(a, "quit", "Quit Rivlea", true, None::<&str>)?;
    let menu = Menu::with_items(a, &[&open, &quick, &quit])?;
    TrayIconBuilder::new()
        .icon(a.default_window_icon().unwrap().clone())
        .tooltip("Rivlea")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "quit" => app.exit(0),
            "quick" => {
                let _ = show(app, "quick");
            }
            _ => {
                let _ = show(app, "main");
            }
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                let _ = show(tray.app_handle(), "main");
            }
        })
        .build(a)?;
    Ok(())
}
// The webview starts in logical units. Fit its outer frame in physical pixels
// so a 125% display, a relocated taskbar or a removed monitor cannot cut it off.
fn fit_axis(origin: i32, length: u32, preferred: i32, size: u32, minimum: u32) -> (i32, u32) {
    let size = size.max(minimum).min(length);
    let last = origin.saturating_add(length.saturating_sub(size) as i32);
    (preferred.clamp(origin, last), size)
}
fn valid_window_bounds([x, y, width, height]: &[i32; 4]) -> bool {
    // Minimized Windows frames can report a taskbar-sized rectangle at -32000.
    *width >= 640 && *height >= 460 && (*x, *y) != (-32000, -32000)
}
pub fn restore_window(a: &AppHandle) -> tauri::Result<()> {
    let w = a.get_webview_window("main").unwrap();
    let saved = serde_json::from_value::<[i32; 4]>(a.state::<App>().db.read("window"))
        .ok()
        .filter(valid_window_bounds);
    let monitors = w.available_monitors()?;
    let monitor = saved
        .and_then(|[x, y, width, height]| {
            let (cx, cy) = (x.saturating_add(width / 2), y.saturating_add(height / 2));
            monitors
                .iter()
                .find(|m| {
                    let p = m.position();
                    let sz = m.size();
                    cx >= p.x
                        && cy >= p.y
                        && cx < p.x + sz.width as i32
                        && cy < p.y + sz.height as i32
                })
                .cloned()
        })
        .or(w.current_monitor()?)
        .or(w.primary_monitor()?);
    if let Some(m) = monitor {
        let work = m.work_area();
        let res = work.size;
        let p = work.position;
        let scale = m.scale_factor();
        let px = |v: f64| (v * scale).round() as u32;
        let frame = w.outer_size()?;
        let client = w.inner_size()?;
        let dx = frame.width.saturating_sub(client.width);
        let dy = frame.height.saturating_sub(client.height);
        let (mw, mh) = (
            (px(760.) + dx).min(res.width),
            (px(560.) + dy).min(res.height),
        );
        let [x, y, width, height] = saved.unwrap_or_else(|| {
            let width = px(1200.).min(res.width.saturating_sub(px(48.))).max(mw);
            let height = px(800.).min(res.height.saturating_sub(px(40.))).max(mh);
            [
                p.x + ((res.width - width) / 2) as i32,
                p.y + ((res.height - height) / 2) as i32,
                width.saturating_sub(dx) as i32,
                height.saturating_sub(dy) as i32,
            ]
        });
        let (x, width) = fit_axis(p.x, res.width, x, width as u32 + dx, mw);
        let (y, height) = fit_axis(p.y, res.height, y, height as u32 + dy, mh);
        w.set_position(tauri::PhysicalPosition::new(x, y))?;
        w.set_size(tauri::PhysicalSize::new(
            width.saturating_sub(dx),
            height.saturating_sub(dy),
        ))?;
    }
    if !std::env::args().any(|v| v == "--background") {
        w.show()?
    }
    Ok(())
}
#[cfg(test)]
mod bounds_tests {
    use super::*;
    #[test]
    fn rejects_minimized_window_bounds() {
        assert!(!valid_window_bounds(&[-32000, -32000, 181, 24]));
        assert!(!valid_window_bounds(&[0, 0, 181, 24]));
        assert!(valid_window_bounds(&[-1500, 100, 1056, 600]));
    }
    #[test]
    fn fits_scaled_or_disconnected_displays() {
        assert_eq!(fit_axis(0, 840, -14, 1000, 700), (0, 840));
        assert_eq!(fit_axis(-1920, 1920, 12, 1240, 760), (-1240, 1240));
        assert_eq!(fit_axis(40, 1200, 12, 849, 760), (40, 849));
        assert_eq!(fit_axis(0, 1920, 119, 1200, 760), (119, 1200));
        assert_eq!(fit_axis(0, 600, 88, 420, 700), (0, 600));
    }
}
pub fn window(w: &tauri::Window, event: &tauri::WindowEvent) {
    use tauri::WindowEvent::*;
    let Some(s) = w.try_state::<App>() else {
        return;
    };
    match event {
        DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
            s.allowed.lock().unwrap().extend(paths.clone());
        }
        CloseRequested { api, .. } if w.label() == "main" => {
            s.recorder.stop();
            crate::vault::lock(w.app_handle(), &s);
            if !w.is_maximized().unwrap_or(false) && !w.is_minimized().unwrap_or(false) {
                if let (Ok(p), Ok(sz)) = (w.outer_position(), w.inner_size()) {
                    let bounds = [p.x, p.y, sz.width as i32, sz.height as i32];
                    if valid_window_bounds(&bounds) {
                        let _ = s.db.write("window", json!(bounds));
                    }
                }
            }
            if s.db.read("prefs")["background"] != false {
                api.prevent_close();
                let _ = w.hide();
            } else {
                w.app_handle().exit(0)
            }
        }
        Resized(_)
            if w.label() == "main"
                && w.is_minimized().unwrap_or(false)
                && s.db.read("prefs")["minTray"] == true =>
        {
            let _ = w.hide();
        }
        _ => {}
    }
}
