use crate::*;
use std::io::Read;
fn dimensions(bytes: &[u8]) -> R<()> {
    if bytes.len() < 33
        || bytes.len() > 25 * 1024 * 1024
        || &bytes[..8] != b"\x89PNG\r\n\x1a\n"
        || &bytes[12..16] != b"IHDR"
    {
        return Err("Select a PNG of at most 25 MiB.".into());
    }
    let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    if w == 0 || h == 0 || w > 12000 || h > 12000 || w.saturating_mul(h) > 18000000 {
        return Err("Use a screenshot up to 18 megapixels.".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn canvas_image(app: AppHandle, path: PathBuf) -> R<tauri::ipc::Response> {
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<App>();
        if !(s.shelf.lock().unwrap().contains(&path) || s.allowed.lock().unwrap().contains(&path))
            || !desk::valid(&path)
            || !path.is_file()
        {
            return Err("Choose a PNG on the shelf.".into());
        }
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .map_err(err)?
            .take(25 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(err)?;
        dimensions(&bytes)?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn canvas_export(app: AppHandle, request: tauri::ipc::Request<'_>) -> R<PathBuf> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected a PNG.".into());
    };
    dimensions(bytes)?;
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<App>();
        let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
            .map_err(err)?
            .to_rgb8();
        let dir = s.dir.join("workshop").join(uuid());
        std::fs::create_dir_all(&dir).map_err(err)?;
        let output = dir.join("Annotated.png");
        img.save(&output).map_err(err)?;
        s.allowed.lock().unwrap().insert(output.clone());
        Ok(output)
    })
    .await
    .map_err(err)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn png_bounds() {
        let mut b = [0; 33];
        assert!(dimensions(&b).is_err());
        b[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
        b[12..16].copy_from_slice(b"IHDR");
        b[18] = 2;
        b[22] = 2;
        dimensions(&b).unwrap();
        b[16] = 1;
        assert!(dimensions(&b).is_err())
    }
}
