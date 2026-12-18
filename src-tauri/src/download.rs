use crate::{
    drive::{check, network},
    queue::{Job, Rate},
    *,
};
use reqwest::Method;
use std::{
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use tokio::io::AsyncWriteExt;
pub fn part(j: &Job) -> PathBuf {
    j.path
        .parent()
        .unwrap_or(Path::new(""))
        .join(format!(".relay-{}.part", j.id))
}
pub fn format(mime: &str, fmt: &str) -> R<(&'static str, &'static str)> {
    match (
        mime.strip_prefix("application/vnd.google-apps.")
            .unwrap_or(""),
        fmt,
    ) {
        ("document" | "spreadsheet" | "presentation" | "drawing", "pdf" | "") => {
            Ok(("application/pdf", "pdf"))
        }
        ("document", "docx") => Ok((
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "docx",
        )),
        ("spreadsheet", "xlsx") => Ok((
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "xlsx",
        )),
        ("presentation", "pptx") => Ok((
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "pptx",
        )),
        ("spreadsheet", "csv") => Ok(("text/csv", "csv")),
        ("document", "txt") => Ok(("text/plain", "txt")),
        ("folder", _) => Ok(("zip", "zip")),
        ("", _) => Ok(("", "")),
        _ => Err("Open this item in Google Drive to download it.".into()),
    }
}
pub async fn prepare(s: &App, a: &AppHandle, u: &str, f: &str, fmt: &str) -> R<Job> {
    let file = drive::get(s, u, f).await?;
    let (target, ext) = format(file["mimeType"].as_str().unwrap_or(""), fmt)?;
    let mut n = security::local(file["name"].as_str().unwrap_or("download"));
    if !ext.is_empty() {
        n.push('.');
        n.push_str(ext)
    }
    let mut j = Job::new(u, "download", &n);
    let dir = if let Some(p) = s.db.read("download").as_str() {
        PathBuf::from(p)
    } else {
        a.path().download_dir().map_err(err)?
    };
    if !dir.is_dir() {
        return Err("Select a valid download directory in Settings.".into());
    }
    j.path = dir.join(n);
    j.remote = f.into();
    j.format = target.into();
    j.size = size(&file);
    j.checksum = file["md5Checksum"].as_str().unwrap_or("").into();
    Ok(j)
}
pub fn size(f: &Val) -> u64 {
    f["size"].as_str().and_then(|n| n.parse().ok()).unwrap_or(0)
}
pub async fn request(s: &App, u: &str, f: &str, fmt: &str) -> R<reqwest::RequestBuilder> {
    let p = format!("files/{}", security::id(f)?);
    if fmt.is_empty() {
        Ok(drive::req(s, u, Method::GET, &p)
            .await?
            .query(&[("alt", "media")]))
    } else {
        Ok(s.http
            .get(format!("{}/{p}/export", drive::API))
            .bearer_auth(auth::token(s, u).await?)
            .query(&[("mimeType", fmt)]))
    }
}
pub async fn run(s: &App, a: &AppHandle, j: &mut Job) -> R<()> {
    let temp = part(j);
    if j.format == "zip" {
        archive(s, a, j, &temp).await?
    } else {
        let n = tokio::fs::metadata(&temp)
            .await
            .map(|v| v.len())
            .unwrap_or(0);
        let mut r = request(s, &j.owner, &j.remote, &j.format).await?;
        if n > 0 && n < j.size && j.format.is_empty() {
            r = r.header("Range", format!("bytes={n}-"))
        }
        let mut res = check(r.send().await.map_err(network)?).await?;
        let resume = res.status().as_u16() == 206;
        j.done = if resume { n } else { 0 };
        if let Some(len) = res.content_length() {
            j.size = len + j.done
        }
        let mut file = tokio::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(!resume)
            .append(resume)
            .open(&temp)
            .await
            .map_err(err)?;
        let mut rate = Rate::new(j);
        j.status(s, a, "Downloading")?;
        while let Some(chunk) = res.chunk().await.map_err(network)? {
            if j.sync_kib > 0 {
                tokio::time::sleep_until(j.next_sync_slot(s, chunk.len())).await;
            }
            file.write_all(&chunk).await.map_err(err)?;
            j.done += chunk.len() as u64;
            rate.tick(s, a, j)?;
        }
        file.flush().await.map_err(err)?;
        drop(file);
        if j.size > 0 && j.done != j.size {
            return Err("Temporary incomplete download.".into());
        }
        j.size = j.done;
        if !j.checksum.is_empty() {
            j.status(s, a, "Processing")?;
            let mut check = j.clone();
            check.path = temp.clone();
            if upload::verify(s, &check).await.is_err() {
                let _ = tokio::fs::remove_file(&temp).await;
                return Err("Checksum mismatch. Download the latest version again.".into());
            }
        }
    }
    if crate::sync::finish_download(j, &temp).await? {
        return Ok(());
    }
    let dir = j
        .path
        .parent()
        .ok_or("Invalid download location.")?
        .to_owned();
    for i in 0..10000 {
        let p = dir.join(distinct(&j.name, i));
        match tokio::fs::hard_link(&temp, &p).await {
            Ok(()) => {
                j.path = p;
                return Ok(());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => {
                // Reserve this name atomically on volumes without hard link support.
                match tokio::fs::OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(&p)
                    .await
                {
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(e) => return Err(err(e)),
                    Ok(reservation) => drop(reservation),
                }
                if let Err(e) = tokio::fs::rename(&temp, &p).await {
                    let _ = tokio::fs::remove_file(&p).await;
                    return Err(err(e));
                }
                j.path = p;
                return Ok(());
            }
        }
    }
    Err("Too many files with the same name.".into())
}
fn distinct(n: &str, i: usize) -> String {
    if i == 0 {
        return n.into();
    }
    let (base, ext) = n.rfind('.').map(|x| n.split_at(x)).unwrap_or((n, ""));
    format!("{base} ({i}){ext}")
}
async fn archive(s: &App, a: &AppHandle, j: &mut Job, temp: &Path) -> R<()> {
    let mut zip = zip::ZipWriter::new(std::fs::File::create(temp).map_err(err)?);
    let opt = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Stored)
        .large_file(true);
    let mut stack = vec![(j.remote.clone(), String::new())];
    j.done = 0;
    j.size = 0;
    let mut rate = Rate::new(j);
    j.status(s, a, "Downloading")?;
    while let Some((folder, path)) = stack.pop() {
        let mut seen = std::collections::HashSet::new();
        let mut cursor = String::new();
        loop {
            let page = drive::list(
                s,
                &j.owner,
                &format!("'{}' in parents and trashed=false", security::id(&folder)?),
                "name",
                &cursor,
            )
            .await?;
            for f in page["files"].as_array().into_iter().flatten() {
                let (fmt, ext) = format(f["mimeType"].as_str().unwrap_or(""), "")?;
                let mut base = security::local(f["name"].as_str().unwrap_or_default());
                if !ext.is_empty() && fmt != "zip" {
                    base += &format!(".{ext}")
                }
                let mut n = base.clone();
                let mut i = 0;
                while !seen.insert(n.to_lowercase()) {
                    i += 1;
                    n = distinct(&base, i)
                }
                let key = format!("{path}{n}");
                let fid = f["id"].as_str().ok_or("Missing Drive ID.")?;
                if fmt == "zip" {
                    zip.add_directory(format!("{key}/"), opt).map_err(err)?;
                    stack.push((fid.into(), format!("{key}/")));
                    continue;
                }
                zip.start_file(key, opt).map_err(err)?;
                let mut res = check(
                    request(s, &j.owner, fid, fmt)
                        .await?
                        .send()
                        .await
                        .map_err(network)?,
                )
                .await?;
                while let Some(chunk) = res.chunk().await.map_err(network)? {
                    zip.write_all(&chunk).map_err(err)?;
                    j.done += chunk.len() as u64;
                    rate.tick(s, a, j)?;
                }
            }
            if let Some(c) = page["nextPageToken"].as_str() {
                cursor = c.into()
            } else {
                break;
            }
        }
    }
    zip.finish().map_err(err)?;
    j.size = j.done;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exports() {
        assert_eq!(
            format("application/vnd.google-apps.document", "docx")
                .unwrap()
                .1,
            "docx"
        );
        assert!(format("application/vnd.google-apps.shortcut", "").is_err());
        assert_eq!(distinct("z.tar.gz", 1), "z.tar (1).gz")
    }
}
