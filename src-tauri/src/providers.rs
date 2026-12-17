//! Operations exposed by Rivlea's adapters, not every upstream capability.
use crate::*;
#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    browse: bool,
    send: bool,
    copy: bool,
    permissions: bool,
    revisions: bool,
    search: bool,
    trash: bool,
}
pub trait Provider {
    fn capabilities(&self) -> Capabilities;
}
pub struct Google;
impl Provider for Google {
    fn capabilities(&self) -> Capabilities {
        Capabilities {
            browse: true,
            send: true,
            copy: true,
            permissions: true,
            revisions: true,
            search: true,
            trash: true,
        }
    }
}
pub struct Remote<'a>(pub &'a str, pub &'a str);
impl Provider for Remote<'_> {
    fn capabilities(&self) -> Capabilities {
        Capabilities {
            browse: true,
            send: true,
            copy: true,
            permissions: false,
            revisions: false,
            search: false,
            trash: false,
        }
    }
}
pub fn remote(name: &str, kind: &str) -> Option<Val> {
    if !matches!(
        kind,
        "drive"
            | "onedrive"
            | "dropbox"
            | "box"
            | "s3"
            | "webdav"
            | "pcloud"
            | "b2"
            | "mega"
            | "google cloud storage"
            | "protondrive"
            | "crypt"
            | "sftp"
    ) {
        return None;
    }
    let r = Remote(name, kind);
    Some(json!({"name":r.0,"kind":r.1,"capabilities":r.capabilities()}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scope() {
        assert!(remote("home", "local").is_none());
        assert!(Google.capabilities().revisions);
        assert!(!Remote("secondary", "s3").capabilities().permissions);
    }
}
