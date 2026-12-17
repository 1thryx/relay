use crate::{queue::Job, *};
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};
pub fn configure(j: &mut Job, p: &Path, v: &Val) -> R<()> {
    let mime = mime_guess::from_path(p).first_or_octet_stream().to_string();
    let ext = if matches!(
        mime.as_str(),
        "image/png" | "image/jpeg" | "image/webp" | "image/bmp"
    ) {
        match v["image"].as_str() {
            Some("webp") => "webp",
            Some("jpeg") => "jpg",
            Some("png") => "png",
            _ => return Ok(()),
        }
    } else if mime.starts_with("video/") && v["video"] == true {
        "mp4"
    } else {
        return Ok(());
    };
    j.media = v.clone();
    j.media["ext"] = json!(ext);
    j.name = p
        .with_extension(ext)
        .file_name()
        .unwrap()
        .to_string_lossy()
        .into();
    Ok(())
}
pub fn output(s: &App, j: &Job) -> PathBuf {
    s.dir.join("optimized").join(format!(
        "{}.{}",
        j.id,
        j.media["ext"].as_str().unwrap_or("tmp")
    ))
}
fn exe(name: &str) -> R<Command> {
    let path = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .map(|p| p.join(name))
        .find(|p| p.is_file())
        .ok_or("Install FFmpeg and ffprobe on PATH or turn off optimization.")?;
    let mut cmd = Command::new(path);
    cmd.kill_on_drop(true).creation_flags(0x08000000);
    Ok(cmd)
}
pub async fn process(s: &App, a: &AppHandle, j: &mut Job) -> R<PathBuf> {
    let dest = output(s, j);
    if dest.exists() && j.percent == 100.0 {
        return Ok(dest);
    }
    tokio::fs::create_dir_all(dest.parent().unwrap())
        .await
        .map_err(err)?;
    j.percent = 0.;
    j.status(s, a, "Processing")?;
    let video = j.media["ext"] == "mp4";
    let q = j.media["quality"].as_u64().unwrap_or(80).clamp(10, 100);
    let width = j.media["width"].as_u64().unwrap_or(1920).clamp(160, 7680);
    let mut seconds = 0.;
    let mut cmd = exe("ffmpeg.exe")?;
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
    ])
    .arg(&j.path);
    cmd.args(["-vf", &format!("scale='min({width},iw)':-2")]);
    if video {
        let probe = exe("ffprobe.exe")?
            .args([
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-show_entries",
                "format=duration",
                "-of",
                "default=nw=1:nk=1",
            ])
            .arg(&j.path)
            .output()
            .await
            .map_err(err)?;
        seconds = String::from_utf8_lossy(&probe.stdout)
            .trim()
            .parse::<f64>()
            .unwrap_or(0.);
        let kbps = (width * q * q / 3000).clamp(300, 35000);
        j.estimate = (seconds * (kbps + 128) as f64 * 125.) as u64;
        cmd.args([
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-b:v",
            &format!("{kbps}k"),
            "-preset",
            "fast",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
        ]);
    } else {
        cmd.args(["-frames:v", "1"]);
        if j.media["ext"] == "webp" {
            cmd.args(["-quality", &q.to_string()]);
        }
        if j.media["ext"] == "jpg" {
            cmd.args(["-q:v", &(2 + (100 - q) / 4).to_string()]);
        }
    }
    if j.media["strip"] != false {
        cmd.args(["-map_metadata", "-1"]);
    }
    let mut child = cmd
        .args(["-progress", "pipe:1"])
        .arg(&dest)
        .stderr(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .map_err(err)?;
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    while let Some(l) = lines.next_line().await.map_err(err)? {
        if let Some(n) = l
            .strip_prefix("out_time_us=")
            .and_then(|n| n.parse::<f64>().ok())
        {
            if seconds > 0. {
                j.percent = (n / 10000. / seconds).clamp(0., 99.9);
                j.persist(s, a)?
            }
        }
    }
    if !child.wait().await.map_err(err)?.success() {
        return Err(
            "FFmpeg could not convert this file. Check the codec or upload the original.".into(),
        );
    }
    j.percent = 100.;
    j.size = dest.metadata().map_err(err)?.len();
    j.persist(s, a)?;
    Ok(dest)
}
