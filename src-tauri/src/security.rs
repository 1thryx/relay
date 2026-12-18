use crate::R;
use std::ptr::null_mut;
use windows_sys::Win32::{Foundation::GetLastError, Security::Credentials::*};

fn target(name: &str) -> Vec<u16> {
    format!("RelayDrive/{name}\0").encode_utf16().collect()
}
pub fn save(name: &str, secret: &str) -> R<()> {
    if secret.is_empty() || secret.len() > 2560 {
        return Err("Cannot store this credential in Windows Credential Manager.".into());
    }
    let mut key = target(name);
    let mut c: CREDENTIALW = unsafe { std::mem::zeroed() };
    c.Type = CRED_TYPE_GENERIC;
    c.TargetName = key.as_mut_ptr();
    c.Persist = CRED_PERSIST_LOCAL_MACHINE;
    c.CredentialBlobSize = secret.len() as u32;
    c.CredentialBlob = secret.as_ptr() as *mut u8;
    if unsafe { CredWriteW(&c, 0) } == 0 {
        return Err("Windows Credential Manager could not save the credential.".into());
    }
    Ok(())
}
pub fn get(name: &str) -> R<String> {
    let mut p = null_mut();
    if unsafe { CredReadW(target(name).as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) } == 0 {
        return Err("Credential unavailable. Connect your Google account again.".into());
    }
    unsafe {
        let s = String::from_utf8_lossy(std::slice::from_raw_parts(
            (*p).CredentialBlob,
            (*p).CredentialBlobSize as usize,
        ))
        .into_owned();
        CredFree(p.cast());
        Ok(s)
    }
}
pub fn remove(name: &str) -> R<()> {
    if unsafe { CredDeleteW(target(name).as_ptr(), CRED_TYPE_GENERIC, 0) } == 0
        && unsafe { GetLastError() } != 1168
    {
        return Err("Could not remove saved Windows credential.".into());
    }
    Ok(())
}
pub fn id(id: &str) -> R<&str> {
    if id.is_empty()
        || id.len() > 256
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    {
        Err("Invalid Drive identifier.".into())
    } else {
        Ok(id)
    }
}
pub fn name(s: &str) -> R<&str> {
    let n = s.trim();
    if n.is_empty()
        || n.len() > 250
        || n == "."
        || n == ".."
        || n.contains(['/', '\\'])
        || n.chars().any(char::is_control)
    {
        Err("Choose a shorter name without slashes or control characters.".into())
    } else {
        Ok(n)
    }
}
pub fn local(s: &str) -> String {
    let val: String = s
        .chars()
        .map(|c| {
            if r#"<>:"/\|?*"#.contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .take(160)
        .collect();
    let val = val.trim_matches(['.', ' ']);
    if val.is_empty() {
        return "download".into();
    }
    let stem = val.split('.').next().unwrap().trim().to_uppercase();
    if matches!(&*stem, "CON" | "NUL" | "AUX" | "PRN" | "CONIN$" | "CONOUT$")
        || ["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix)
                .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
        })
    {
        format!("_{val}")
    } else {
        val.to_string()
    }
}
pub fn session(s: &str) -> R<&str> {
    let u = url::Url::parse(s).map_err(|_| "Invalid upload session.")?;
    if u.scheme() == "https"
        && u.host_str() == Some("www.googleapis.com")
        && u.path().starts_with("/upload/drive/v3/files")
    {
        Ok(s)
    } else {
        Err("Unexpected Drive upload host.".into())
    }
}
pub fn browser(s: &str) -> R<()> {
    let u = url::Url::parse(s).map_err(|_| "Invalid URL.")?;
    if u.scheme() != "https"
        || !matches!(
            u.host_str(),
            Some(
                "accounts.google.com"
                    | "drive.google.com"
                    | "docs.google.com"
                    | "console.cloud.google.com"
                    | "myaccount.google.com"
                    | "developers.google.com"
                    | "ffmpeg.org"
                    | "slides.google.com"
                    | "sheets.google.com"
            )
        )
    {
        return Err("Untrusted link. Open the file from Google Drive.".into());
    }
    open_link(u.as_str())
}
pub fn draft(to: &str, text: &str) -> R<()> {
    let mut uri = url::Url::parse(&format!("mailto:{to}")).map_err(crate::err)?;
    if uri.scheme() != "mailto"
        || uri.path() != to
        || uri.query().is_some()
        || uri.fragment().is_some()
    {
        return Err("Invalid support address.".into());
    }
    let encoded = url::form_urlencoded::byte_serialize(text.as_bytes())
        .collect::<String>()
        .replace('+', "%20");
    uri.set_query(Some(&format!(
        "subject=Rivlea%20beta%20feedback&body={encoded}"
    )));
    if uri.as_str().len() > 1900 {
        return Err("Your email app may shorten this report. Use Copy report instead.".into());
    }
    open_link(uri.as_str())
}
fn open_link(link: &str) -> R<()> {
    let link: Vec<u16> = link.encode_utf16().chain(std::iter::once(0)).collect();
    // Callers restrict this to trusted HTTPS URLs or a draft for the publisher.
    let result = unsafe {
        windows_sys::Win32::UI::Shell::ShellExecuteW(
            std::ptr::null_mut(),
            std::ptr::null(),
            link.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    if result as isize <= 32 {
        return Err("Windows could not open your browser.".into());
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn windows_credential_roundtrip() {
        let key = format!("test/{}", crate::uuid());
        save(&key, "temporary value").unwrap();
        let read = get(&key);
        remove(&key).unwrap();
        assert_eq!(read.unwrap(), "temporary value");
        assert!(get(&key).is_err());
    }
    #[test]
    fn traversal() {
        assert!(id("../a").is_err());
        assert!(name("..").is_err());
        assert_eq!(local("../../a:b"), "_.._a_b");
        assert_eq!(local("nul.txt"), "_nul.txt");
        assert_eq!(local("company.csv"), "company.csv");
        assert_eq!(local("LPT1.pdf"), "_LPT1.pdf");
        assert_eq!(local(" . . "), "download");
    }
    #[test]
    fn host() {
        assert!(session("https://www.googleapis.com.evil.test/upload/drive/v3/files").is_err());
        assert!(session("https://www.googleapis.com/upload/drive/v3/files?upload_id=foo").is_ok());
    }
}
