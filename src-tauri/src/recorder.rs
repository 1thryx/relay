//! Interactive capture. Each resume opens a new segment. Paused time is
//! excluded from the output and the device handles are released while paused.
use crate::*;
use serde::{Deserialize, Serialize};
use std::{path::Path, process::Stdio, time::Instant};
use tokio::{
    io::AsyncWriteExt,
    sync::mpsc,
    time::{sleep, timeout},
};
#[derive(Serialize, Deserialize, Default, Clone, PartialEq)]
pub struct Area {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}
#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Options {
    consent: bool,
    mode: String,
    area: Area,
    title: String,
    audio: String,
    fps: u32,
    height: u32,
    seconds: u32,
    delay: u32,
    quality: u32,
    format: String,
    cursor: bool,
}
#[derive(Clone, Copy, PartialEq)]
enum Action {
    Pause,
    Resume,
    Stop,
}
#[derive(Default)]
pub struct Recorder(Mutex<Option<mpsc::Sender<Action>>>);
impl Recorder {
    pub fn active(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }
    pub fn stop(&self) {
        if let Some(tx) = &*self.0.lock().unwrap() {
            let _ = tx.try_send(Action::Stop);
        }
    }
}
struct Reset<'a>(&'a Recorder, &'a AppHandle);
impl Drop for Reset<'_> {
    fn drop(&mut self) {
        self.0 .0.lock().unwrap().take();
        let _ = self.1.emit("capture-state", Val::Null);
    }
}
fn monitors(a: &AppHandle) -> R<Vec<Area>> {
    Ok(a.available_monitors()
        .map_err(err)?
        .iter()
        .map(|m| Area {
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
        })
        .collect())
}
fn valid(o: &Options, displays: &[Area], shot: bool) -> R<()> {
    if !o.consent || !(1..=15).contains(&o.delay) {
        return Err("Confirm capture and choose a 1–15 second countdown.".into());
    }
    let a = &o.area;
    let rect = a.width >= 16
        && a.width <= 12000
        && a.height >= 16
        && a.height <= 12000
        && a.x.unsigned_abs() <= 50000
        && a.y.unsigned_abs() <= 50000;
    match o.mode.as_str() {
        "desktop" => (),
        "monitor" if rect && displays.contains(a) => (),
        "region"
            if rect
                && displays.iter().any(|d| {
                    a.x >= d.x
                        && a.y >= d.y
                        && a.x as i64 + a.width as i64 <= d.x as i64 + d.width as i64
                        && a.y as i64 + a.height as i64 <= d.y as i64 + d.height as i64
                }) =>
        {
            ()
        }
        "window"
            if !o.title.trim().is_empty()
                && o.title.len() <= 320
                && !o.title.chars().any(char::is_control) =>
        {
            ()
        }
        _ => return Err(
            "Choose a display, enter a valid window title, or keep the region inside one display."
                .into(),
        ),
    }
    if !shot
        && (!matches!(o.fps, 15 | 24 | 30 | 60)
            || !matches!(o.height, 0 | 720 | 1080 | 1440)
            || !matches!(o.quality, 18 | 23 | 28)
            || !(1..=3600).contains(&o.seconds)
            || !matches!(o.format.as_str(), "mp4" | "webm" | "gif")
            || o.audio.len() > 300
            || o.audio.contains([':', '\n', '\r', '\0'])
            || (!o.audio.is_empty() && o.format == "gif"))
    {
        return Err("Choose valid recording options.".into());
    }
    Ok(())
}
fn base(exe: &Path, dir: &Path) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(exe);
    c.args(["-hide_banner", "-loglevel", "error", "-n"])
        .current_dir(dir)
        .kill_on_drop(true)
        .creation_flags(0x08000000)
        .env_remove("RELAY_CLIENT_SECRET")
        .env_remove("RELAY_CLIENT_ID")
        .env_remove("FFREPORT")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    c
}
fn inputs(o: &Options, shot: bool) -> Vec<String> {
    let mut args = vec![
        "-f".into(),
        "gdigrab".into(),
        "-draw_mouse".into(),
        u8::from(o.cursor).to_string(),
        "-framerate".into(),
        if shot { "5".into() } else { o.fps.to_string() },
    ];
    if matches!(o.mode.as_str(), "region" | "monitor") {
        let a = &o.area;
        args.extend([
            "-offset_x".into(),
            a.x.to_string(),
            "-offset_y".into(),
            a.y.to_string(),
            "-video_size".into(),
            format!("{}x{}", a.width, a.height),
        ])
    }
    args.extend([
        "-i".into(),
        if o.mode == "window" {
            format!("title={}", o.title)
        } else {
            "desktop".into()
        },
    ]);
    if !shot && !o.audio.is_empty() {
        args.extend([
            "-f".into(),
            "dshow".into(),
            "-i".into(),
            format!("audio={}", o.audio),
        ])
    }
    args
}
fn codec(o: &Options, part: &str) -> Vec<String> {
    let scale = if o.height > 0 {
        format!("scale=-2:trunc(min(ih\\,{})/2)*2", o.height)
    } else {
        "scale=trunc(iw/2)*2:trunc(ih/2)*2".into()
    };
    let mut args: Vec<String> = [
        "-vf",
        &scale,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        &o.quality.to_string(),
        "-pix_fmt",
        "yuv420p",
    ]
    .iter()
    .map(|v| v.to_string())
    .collect();
    if !o.audio.is_empty() {
        args.extend(["-c:a".into(), "aac".into(), "-ar".into(), "48000".into()])
    } else {
        args.push("-an".into())
    }
    args.push(part.into());
    args
}
fn combine(format: &str) -> R<Vec<&'static str>> {
    let mut a = vec!["-f", "concat", "-safe", "1", "-i", "segments.txt"];
    match format {
        "mp4" => a.extend(["-c", "copy", "-movflags", "+faststart", "Recording.mp4"]),
        "webm" => a.extend([
            "-c:v",
            "libvpx-vp9",
            "-deadline",
            "realtime",
            "-cpu-used",
            "5",
            "-c:a",
            "libopus",
            "Recording.webm",
        ]),
        "gif" => a.extend([
            "-vf",
            "fps=12,scale=min(iw\\,960):-2:flags=lanczos",
            "-an",
            "Recording.gif",
        ]),
        _ => return Err("Unsupported output format.".into()),
    }
    Ok(a)
}
fn notify(a: &AppHandle, phase: &str, seconds: u64, audio: bool) {
    let _ = a.emit(
        "capture-state",
        json!({"phase":phase,"seconds":seconds,"audio":audio}),
    );
}
const FAIL: &str =
    "Capture failed. Verify FFmpeg, device permissions, window title and available disk space.";
async fn finish(c: &mut tokio::process::Command, duration: u64) -> R<()> {
    let mut child = c.spawn().map_err(|_| FAIL)?;
    let _job = worker::contain(&child)?;
    drop(child.stdin.take());
    if !timeout(Duration::from_secs(duration), child.wait())
        .await
        .map_err(|_| FAIL)?
        .map_err(|_| FAIL)?
        .success()
    {
        return Err(FAIL.into());
    }
    Ok(())
}
async fn run(app: &AppHandle, s: &App, o: Options, shot: bool) -> R<Val> {
    valid(&o, &monitors(app)?, shot)?;
    let exe = desk::on_path("ffmpeg.exe")
        .ok_or("Install FFmpeg with gdigrab support and restart Rivlea.")?;
    let (tx, mut rx) = mpsc::channel(8);
    {
        let mut x = s.recorder.0.lock().unwrap();
        if x.is_some() {
            return Err("A capture is already running.".into());
        }
        *x = Some(tx);
    }
    let _reset = Reset(&s.recorder, app);
    let audio = !shot && !o.audio.is_empty();
    for left in (1..=o.delay).rev() {
        notify(app, "Countdown", left as u64, audio);
        tokio::select! {_=sleep(Duration::from_secs(1))=>{},_=rx.recv()=>return Err("Countdown cancelled.".into())}
    }
    valid(&o, &monitors(app)?, shot)?;
    let dir = s.dir.join("workshop").join(uuid());
    tokio::fs::create_dir_all(&dir).await.map_err(err)?;
    let output = if shot {
        notify(app, "Saving screenshot", 0, false);
        finish(
            base(&exe, &dir)
                .args(inputs(&o, true))
                .args(["-frames:v", "1", "Screen.png"]),
            30,
        )
        .await?;
        dir.join("Screen.png")
    } else {
        let mut parts = Vec::new();
        let mut elapsed = Duration::ZERO;
        let limit = Duration::from_secs(o.seconds as u64);
        'session: loop {
            if !vault::unlocked() {
                break;
            }
            valid(&o, &monitors(app)?, false)?;
            let part = format!("Part-{}.mkv", parts.len());
            let mut child = base(&exe, &dir)
                .args(inputs(&o, false))
                .args(["-t", &(limit - elapsed).as_secs_f64().to_string()])
                .args(codec(&o, &part))
                .spawn()
                .map_err(|_| FAIL)?;
            let _job = worker::contain(&child)?;
            let start = Instant::now();
            let finish = loop {
                let total = elapsed + start.elapsed();
                notify(app, "Recording", total.as_secs(), audio);
                if total >= limit || !vault::unlocked() {
                    break true;
                }
                tokio::select! {
                cmd=rx.recv()=>match cmd{Some(Action::Pause)=>break false,Some(Action::Resume)=>continue,_=>break true},
                v=child.wait()=>{if !v.map_err(|_|FAIL)?.success(){return Err(FAIL.into())}break true},
                _=sleep(Duration::from_millis(500))=>{}
                }
            };
            elapsed += start.elapsed();
            if let Some(mut input) = child.stdin.take() {
                let _ = input.write_all(b"q\n").await;
            }
            let result = timeout(Duration::from_secs(15), child.wait())
                .await
                .map_err(|_| FAIL)?
                .map_err(|_| FAIL)?;
            if !result.success() || !dir.join(&part).is_file() {
                return Err(FAIL.into());
            }
            parts.push(part);
            if finish || elapsed >= limit || parts.len() >= 120 {
                break;
            }
            notify(app, "Paused", elapsed.as_secs(), audio);
            loop {
                match rx.recv().await {
                    Some(Action::Resume) => break,
                    Some(Action::Pause) => (),
                    _ => break 'session,
                }
            }
        }
        if parts.is_empty() {
            return Err("Capture cancelled.".into());
        }
        notify(app, "Saving recording", elapsed.as_secs(), audio);
        let file = dir.join("segments.txt");
        tokio::fs::write(
            &file,
            parts
                .iter()
                .map(|p| format!("file '{p}'\n"))
                .collect::<String>(),
        )
        .await
        .map_err(err)?;
        finish(base(&exe, &dir).args(combine(&o.format)?), 3600).await?;
        let result = dir.join(format!("Recording.{}", o.format));
        if result.metadata().map_err(err)?.len() == 0 {
            return Err(FAIL.into());
        }
        for part in parts {
            let _ = tokio::fs::remove_file(dir.join(part)).await;
        }
        let _ = tokio::fs::remove_file(file).await;
        result
    };
    s.allowed.lock().unwrap().insert(output.clone());
    Ok(json!({"files":[output]}))
}

#[tauri::command]
pub async fn recorder(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    options: Option<Options>,
) -> R<Val> {
    if action == "displays" {
        return Ok(json!(monitors(&app)?));
    }
    if action == "audio" {
        let exe = desk::on_path("ffmpeg.exe").ok_or("Install FFmpeg with DirectShow support.")?;
        let out = timeout(
            Duration::from_secs(12),
            tokio::process::Command::new(exe)
                .args([
                    "-hide_banner",
                    "-list_devices",
                    "true",
                    "-f",
                    "dshow",
                    "-i",
                    "dummy",
                ])
                .kill_on_drop(true)
                .creation_flags(0x08000000)
                .env_remove("FFREPORT")
                .output(),
        )
        .await
        .map_err(|_| FAIL)?
        .map_err(|_| FAIL)?;
        let v = String::from_utf8_lossy(&out.stderr);
        let devices = v
            .lines()
            .filter(|l| l.contains("(audio)"))
            .filter_map(|l| l.split('"').nth(1))
            .filter(|l| !l.contains(':'))
            .collect::<Vec<_>>();
        return Ok(json!(devices));
    }
    if matches!(action.as_str(), "record" | "capture") {
        let shot = action == "capture";
        let o = options.ok_or("Choose capture options first.")?;
        return tasks::run(
            &app,
            &s,
            "Capture",
            if shot { "Screenshot" } else { "Recording" },
            0,
            run(&app, &s, o, shot),
        )
        .await;
    }
    let cmd = match action.as_str() {
        "pause" => Action::Pause,
        "resume" => Action::Resume,
        "stop" => Action::Stop,
        _ => return Err("Invalid capture command.".into()),
    };
    let tx = s
        .recorder
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or("No recording in progress.")?;
    tx.send(cmd)
        .await
        .map_err(|_| "Recording already stopped.")?;
    Ok(Val::Null)
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn consent_and_region_bounds() {
        let display = Area {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        };
        let mut o = Options {
            mode: "region".into(),
            area: display.clone(),
            delay: 3,
            format: "mp4".into(),
            quality: 23,
            seconds: 8,
            fps: 30,
            ..Default::default()
        };
        let screens = [display];
        assert!(valid(&o, &screens, false).is_err());
        o.consent = true;
        assert!(valid(&o, &screens, false).is_ok());
        assert!(inputs(&o, false).contains(&"-1920".to_string()));
        o.area.width += 1;
        assert!(valid(&o, &screens, false).is_err());
        o.mode = "desktop".into();
        o.format = "gif".into();
        o.audio = "mic".into();
        assert!(valid(&o, &screens, false).is_err());
        assert!(combine("bad").is_err());
    }
    #[tokio::test]
    async fn generated_frames_export_without_device_capture() {
        let Some(exe) = desk::on_path("ffmpeg.exe") else {
            return;
        };
        let root = std::env::temp_dir().join(uuid());
        fs::create_dir(&root).unwrap();
        let o = Options {
            height: 720,
            quality: 23,
            ..Default::default()
        };
        for i in 0..2 {
            let file = format!("Part-{i}.mkv");
            finish(
                base(&exe, &root)
                    .args([
                        "-f",
                        "lavfi",
                        "-i",
                        "testsrc2=duration=0.4:size=320x180:rate=15",
                    ])
                    .args(codec(&o, &file)),
                30,
            )
            .await
            .unwrap();
        }
        fs::write(
            root.join("segments.txt"),
            "file 'Part-0.mkv'\nfile 'Part-1.mkv'\n",
        )
        .unwrap();
        for ext in ["mp4", "webm", "gif"] {
            finish(base(&exe, &root).args(combine(ext).unwrap()), 45)
                .await
                .unwrap();
            let file = root.join(format!("Recording.{ext}"));
            assert!(file.metadata().unwrap().len() > 100);
            fs::remove_file(file).unwrap();
        }
        for f in ["Part-0.mkv", "Part-1.mkv", "segments.txt"] {
            fs::remove_file(root.join(f)).unwrap()
        }
        fs::remove_dir(root).unwrap()
    }
}
