use crate::{
    drive::{check, network},
    *,
};
use reqwest::header::RANGE;
use tauri::http::{Request, Response};
pub async fn preview(s: &App, u: &str, f: &str, thumb: bool, version: &str) -> R<Vec<u8>> {
    let key = format!("thumb:{}:{version}", security::id(f)?);
    if thumb {
        if let Some(data) = s.db.cached(u, &key) {
            return Ok(data);
        }
    }
    let meta = drive::get(s, u, f).await?;
    let mime = meta["mimeType"].as_str().unwrap_or("");
    let limit = if thumb {
        2 * 1024 * 1024
    } else if mime == "application/pdf"
        || mime.starts_with("image/")
        || mime.starts_with("application/vnd.google-apps.")
    {
        32 * 1024 * 1024
    } else {
        1024 * 1024
    };
    let req = if thumb {
        let url = url::Url::parse(
            meta["thumbnailLink"]
                .as_str()
                .ok_or("Thumbnail unavailable.")?,
        )
        .map_err(err)?;
        let host = url.host_str().unwrap_or("");
        if url.scheme() != "https"
            || !(host.ends_with(".googleusercontent.com")
                || host == "drive.google.com"
                || host.ends_with(".ggpht.com"))
        {
            return Err("Unsupported Drive thumbnail.".into());
        }
        s.http.get(url).bearer_auth(auth::token(s, u).await?)
    } else {
        if download::size(&meta) > limit {
            return Err(
                "File exceeds the local preview limit. Open it in Google Drive or download it."
                    .into(),
            );
        }
        let (fmt, _) = download::format(mime, "")?;
        download::request(s, u, f, fmt).await?
    };
    let mut res = check(req.send().await.map_err(network)?).await?;
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(network)? {
        if (data.len() + chunk.len()) as u64 > limit {
            return Err("Preview exceeds the size limit.".into());
        }
        data.extend_from_slice(&chunk);
    }
    if thumb {
        s.db.cache(u, &key, &data)?
    }
    Ok(data)
}
pub async fn stream(s: &App, request: Request<Vec<u8>>) -> R<Response<Vec<u8>>> {
    let mut fields = request.uri().path().trim_start_matches('/').split('/');
    let u = fields.next().ok_or("Missing user")?;
    let f = fields.next().ok_or("Missing file")?;
    s.validate(u)?;
    let range = request
        .headers()
        .get(RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("bytes="))
        .unwrap_or("0-");
    let (start, last) = range.split_once('-').ok_or("Invalid range")?;
    let start = start.parse::<u64>().map_err(err)?;
    let end = last
        .parse::<u64>()
        .unwrap_or(u64::MAX)
        .min(start.saturating_add(4194303));
    let mut r = check(
        download::request(s, u, f, "")
            .await?
            .header(RANGE, format!("bytes={start}-{end}"))
            .send()
            .await
            .map_err(network)?,
    )
    .await?;
    let content = r
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    if !content.starts_with("audio/") && !content.starts_with("video/") {
        return Err("Unsupported media.".into());
    }
    let mut b = Response::builder()
        .status(r.status().as_u16())
        .header("Accept-Ranges", "bytes")
        .header("Content-Type", content)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store");
    if let Some(v) = r.headers().get("Content-Range") {
        b = b.header("Content-Range", v)
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(network)? {
        if bytes.len() + chunk.len() > 4194304 {
            return Err("Too large.".into());
        }
        bytes.extend_from_slice(&chunk)
    }
    b.header("Content-Length", bytes.len())
        .body(bytes)
        .map_err(err)
}
