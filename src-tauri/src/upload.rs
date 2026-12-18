use crate::{
    drive::{check, network, FIELDS},
    queue::{Job, Rate},
    *,
};
use md5::{Digest, Md5};
use reqwest::header::{CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, LOCATION, RANGE};
use tauri::AppHandle;
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt},
    time::{sleep, Duration, Instant},
};
fn offset(range: Option<&str>, total: u64) -> R<u64> {
    let Some(v) = range else { return Ok(0) };
    v.strip_prefix("bytes=0-")
        .and_then(|v| v.parse::<u64>().ok())
        .and_then(|n| n.checked_add(1))
        .filter(|n| *n <= total)
        .ok_or("Invalid upload offset from Drive.".into())
}
async fn start(s: &App, j: &Job, parent: &str, mime: &str) -> R<String> {
    let endpoint = "https://www.googleapis.com/upload/drive/v3/files";
    let (req, meta) = if j.replacement.is_empty() {
        (
            s.http.post(endpoint),
            json!({"name":j.name,"parents":[security::id(parent)?],"appProperties":{"relayJob":j.id}}),
        )
    } else {
        (
            s.http
                .patch(format!("{endpoint}/{}", security::id(&j.replacement)?)),
            json!({"appProperties":{"relayJob":j.id}}),
        )
    };
    let r = req
        .bearer_auth(auth::token(s, &j.owner).await?)
        .query(&[
            ("uploadType", "resumable"),
            ("supportsAllDrives", "true"),
            ("fields", FIELDS),
        ])
        .header("X-Upload-Content-Type", mime)
        .header("X-Upload-Content-Length", j.size)
        .json(&meta)
        .send()
        .await
        .map_err(network)?;
    let r = check(r).await?;
    Ok(security::session(
        r.headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or("Missing resumable URL.")?,
    )?
    .into())
}
pub async fn run(s: &App, a: &AppHandle, j: &mut Job, parent: &str) -> R<()> {
    if queue::stamp(&j.path)? != j.modified {
        return Err("The source changed. Cancel this upload and choose the file again.".into());
    }
    let path = if j.media.is_null() {
        j.path.clone()
    } else {
        media::process(s, a, j).await?
    };
    let mime = mime_guess::from_path(&j.name)
        .first_or_octet_stream()
        .to_string();
    let mut f = File::open(&path).await.map_err(err)?;
    if j.size == 0 {
        // Drive can create an empty binary file from metadata alone.
        let q = format!(
            "trashed=false and appProperties has {{ key='relayJob' and value='{}' }}",
            j.id
        );
        let found = drive::list(s, &j.owner, &q, "createdTime desc", "").await?;
        if found["files"][0]["id"].is_string() {
            return accepted(s, a, j, &found["files"][0]);
        }
        let metadata=drive::api(drive::req(s,&j.owner,reqwest::Method::POST,"files").await?.query(&[("fields",FIELDS)]).json(&json!({"name":j.name,"mimeType":mime,"parents":[security::id(parent)?],"appProperties":{"relayJob":j.id}}))).await?;
        return accepted(s, a, j, &metadata);
    }
    let key = format!("session/{}", j.id);
    let mut url = security::get(&key).unwrap_or_default();
    let mut probe = !url.is_empty();
    if !url.is_empty() {
        security::session(&url)?;
    }
    if url.is_empty() {
        url = start(s, j, parent, &mime).await?;
        security::save(&key, &url)?;
        j.done = 0;
    }
    let limit = s.db.read("prefs")["bandwidth"]
        .as_u64()
        .unwrap_or(0)
        .min(1000000)
        * 1024;
    let sync = j.sync_kib.saturating_mul(1024);
    let chunk_limit = match (sync, limit) {
        (0, v) | (v, 0) => v,
        _ => sync.min(limit),
    };
    let chunk = if chunk_limit == 0 {
        4 * 1024 * 1024
    } else {
        (chunk_limit / 262144).clamp(1, 16) as usize * 262144
    };
    let mut rate = Rate::new(j);
    j.status(s, a, "Uploading")?;
    loop {
        let mut r = s
            .http
            .put(&url)
            .bearer_auth(auth::token(s, &j.owner).await?);
        let start_byte = j.done;
        if probe || j.size == 0 {
            r = r
                .header(CONTENT_LENGTH, 0)
                .header(CONTENT_RANGE, format!("bytes */{}", j.size));
        } else {
            let n = chunk.min(j.size.saturating_sub(j.done) as usize);
            if n == 0 {
                return Err("Temporary upload finalization delay.".into());
            }
            f.seek(std::io::SeekFrom::Start(j.done))
                .await
                .map_err(err)?;
            let mut data = vec![0; n];
            f.read_exact(&mut data).await.map_err(err)?;
            let slot = j.next_sync_slot(s, n);
            if limit > 0 {
                let when = {
                    let mut gate = s.gate.lock().await;
                    *gate = (*gate).max(Instant::now())
                        + Duration::from_secs_f64(n as f64 / limit as f64);
                    *gate
                };
                sleep(when.max(slot).saturating_duration_since(Instant::now())).await
            } else if j.sync_kib > 0 {
                tokio::time::sleep_until(slot).await
            }
            r = r
                .header(CONTENT_TYPE, &mime)
                .header(
                    CONTENT_RANGE,
                    format!("bytes {}-{}/{}", j.done, j.done + n as u64 - 1, j.size),
                )
                .body(data);
        }
        let res = r.send().await.map_err(network)?;
        match res.status().as_u16() {
            308 => {
                j.done = offset(
                    res.headers().get(RANGE).and_then(|v| v.to_str().ok()),
                    j.size,
                )?;
                if !probe && j.done <= start_byte {
                    return Err("Temporary upload interruption.".into());
                }
                if probe {
                    rate = Rate::new(j)
                }
                probe = false;
                rate.tick(s, a, j)?;
            }
            404 | 410 => {
                let q = format!(
                    "trashed=false and appProperties has {{ key='relayJob' and value='{}' }}",
                    j.id
                );
                let found = drive::list(s, &j.owner, &q, "createdTime desc", "").await?;
                if found["files"][0]["id"].is_string() {
                    return accepted(s, a, j, &found["files"][0]);
                }
                security::remove(&key)?;
                j.done = 0;
                return Err("Temporary upload session expired. Restarting from disk.".into());
            }
            _ => {
                let meta: Val = check(res).await?.json().await.map_err(network)?;
                return accepted(s, a, j, &meta);
            }
        }
    }
}
fn accepted(s: &App, a: &AppHandle, j: &mut Job, file: &Val) -> R<()> {
    if !j.replacement.is_empty() && file["id"] != j.replacement {
        return Err("Unexpected replacement file ID.".into());
    }
    j.remote = file["id"]
        .as_str()
        .ok_or("Drive did not confirm an uploaded file.")?
        .to_owned();
    j.checksum = file["md5Checksum"].as_str().unwrap_or_default().into();
    j.done = j.size;
    j.status(s, a, "Processing")?;
    security::remove(&format!("session/{}", j.id))
}
pub async fn verify(s: &App, j: &Job) -> R<()> {
    let path = if j.media.is_null() {
        j.path.clone()
    } else {
        media::output(s, j)
    };
    let mut f = File::open(path).await.map_err(err)?;
    let mut md5 = Md5::new();
    let mut buf = vec![0; 1024 * 1024];
    loop {
        let n = f.read(&mut buf).await.map_err(err)?;
        if n == 0 {
            break;
        }
        md5.update(&buf[..n])
    }
    if md5
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>()
        != j.checksum
    {
        return Err(
            "Checksum mismatch. Sharing stopped. Inspect the private upload in Drive.".into(),
        );
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resume() {
        assert_eq!(offset(Some("bytes=0-262143"), 524288).unwrap(), 262144);
        assert_eq!(offset(None, 100).unwrap(), 0);
        assert!(offset(Some("bytes=0-100"), 50).is_err())
    }
}
