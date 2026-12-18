use crate::{drive::api, err, now, security as vault, App, Val, R};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use rusqlite::params;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use tauri_plugin_dialog::DialogExt;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    time::{timeout, Duration},
};
use url::Url;

#[derive(Deserialize, serde::Serialize)]
pub struct Client {
    client_id: String,
    client_secret: String,
}
const CLIENT: &str = include_str!(concat!(env!("OUT_DIR"), "/desktop-client.json"));
static SIGN_IN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static CANCEL: tokio::sync::Notify = tokio::sync::Notify::const_new();

pub fn cancel() {
    CANCEL.notify_waiters();
}
pub fn logging_in() -> bool {
    SIGN_IN.try_lock().is_err()
}
fn distributed(data: &str) -> Option<Client> {
    let client: Client = serde_json::from_str(data).ok()?;
    (client.client_id.ends_with(".apps.googleusercontent.com") && !client.client_secret.is_empty())
        .then_some(client)
}
pub fn bundled() -> bool {
    distributed(CLIENT).is_some()
}
pub fn client() -> R<Client> {
    if let (Ok(client_id), Ok(client_secret)) = (
        std::env::var("RELAY_CLIENT_ID"),
        std::env::var("RELAY_CLIENT_SECRET"),
    ) {
        return Ok(Client {
            client_id,
            client_secret,
        });
    }
    // A refresh token belongs to the original client. Upgrades must retain local overrides.
    if let Ok(saved) = vault::get("desktop") {
        return distributed(&saved)
            .ok_or_else(|| "Reconnect the existing Google client in Settings.".into());
    }
    distributed(CLIENT)
        .ok_or_else(|| "Google sign-in is unavailable in this developer build.".into())
}

pub async fn import(app: tauri::AppHandle, s: &App) -> R<bool> {
    let file = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .add_filter("Google Desktop app", &["json"])
            .blocking_pick_file()
    })
    .await
    .map_err(err)?;
    let Some(path) = file else { return Ok(false) };
    let p = path.into_path().map_err(err)?;
    install(s, &tokio::fs::read(checked_path(&p)?).await.map_err(err)?)?;
    Ok(true)
}
fn checked_path(p: &std::path::Path) -> R<&std::path::Path> {
    if p.metadata().map_err(err)?.len() > 65536 {
        return Err("Select the small client JSON downloaded from Google Cloud.".into());
    }
    Ok(p)
}
fn parse_client(data: &[u8]) -> R<(Client, String)> {
    let v: Val = serde_json::from_slice(data).map_err(|_| "This file is not valid JSON.")?;
    let cfg: Client = serde_json::from_value(v["installed"].clone())
        .map_err(|_| "Choose Desktop app credentials, including a client secret.")?;
    if !cfg.client_id.ends_with(".apps.googleusercontent.com") || cfg.client_secret.is_empty() {
        return Err("Invalid OAuth desktop credentials.".into());
    }
    let project = v["installed"]["project_id"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    Ok((cfg, project))
}
fn install(s: &App, data: &[u8]) -> R<()> {
    let (cfg, _) = parse_client(data)?;
    if !s.db.profiles()?.is_empty() && client().is_ok_and(|old| old.client_id != cfg.client_id) {
        return Err("Disconnect existing accounts before changing OAuth clients.".into());
    }
    vault::save("desktop", &json!(cfg).to_string())
}
// Never pass the JSON, OAuth client secret, or a user-supplied path across IPC.
pub fn client_file(p: &std::path::Path) -> bool {
    let name = p
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    (name.starts_with("client_secret_") && name.ends_with(".json"))
        || name == "rclone.conf"
        || name.starts_with("rclone.conf.")
}
fn discover(dir: &std::path::Path) -> Option<(Vec<u8>, String, String)> {
    let mut files: Vec<_> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let p = entry.path();
            if !client_file(&p) {
                return None;
            }
            let meta = p.symlink_metadata().ok()?;
            if !meta.is_file()
                || meta.len() > 65536
                || std::os::windows::fs::MetadataExt::file_attributes(&meta) & 1024 != 0
            {
                return None;
            }
            let time = meta.modified().ok()?;
            if time.elapsed().ok()?.as_secs() > 86400 {
                return None;
            }
            Some((time, p))
        })
        .collect();
    files.sort_by_key(|a| std::cmp::Reverse(a.0));
    files.into_iter().take(12).find_map(|(_, path)| {
        let bytes = std::fs::read(path).ok()?;
        let (_, project) = parse_client(&bytes).ok()?;
        if project.is_empty()
            || !project
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        {
            return None;
        }
        let digest = B64.encode(Sha256::digest(&bytes));
        Some((bytes, project, digest))
    })
}
#[tauri::command]
pub async fn recent_client(app: tauri::AppHandle, fingerprint: Option<String>) -> R<Val> {
    use tauri::{Emitter, Manager};
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<App>();
        if client().is_ok() {
            return Ok(Val::Null);
        }
        let candidate = discover(&app.path().download_dir().map_err(err)?);
        if let Some(expected) = fingerprint {
            let (bytes, _, digest) = candidate
                .filter(|(_, _, d)| d == &expected)
                .ok_or("The download changed. Check the project or choose the JSON manually.")?;
            install(&s, &bytes)?;
            app.emit("changed", ()).map_err(err)?;
            return Ok(json!({"installed":true,"fingerprint":digest}));
        }
        Ok(candidate
            .map(|(_, project, digest)| json!({"project":project,"fingerprint":digest}))
            .unwrap_or_default())
    })
    .await
    .map_err(err)?
}
#[cfg(test)]
mod setup_tests {
    use super::*;
    #[test]
    fn finds_only_recent_google_desktop_downloads() {
        let path = std::env::temp_dir().join(crate::uuid());
        std::fs::create_dir(&path).unwrap();
        let cfg=json!({"installed":{"project_id":"test-project","client_id":"test.apps.googleusercontent.com","client_secret":"unit-test"}}).to_string();
        std::fs::write(path.join("other.json"), &cfg).unwrap();
        std::fs::write(path.join("client_secret_web.json"), "{}").unwrap();
        assert!(discover(&path).is_none());
        std::fs::write(path.join("client_secret_test.json"), cfg).unwrap();
        let (_, name, digest) = discover(&path).unwrap();
        assert_eq!(name, "test-project");
        assert_eq!(digest.len(), 43);
        std::fs::remove_dir_all(path).unwrap();
    }
}
fn random() -> String {
    B64.encode(rand::random::<[u8; 32]>())
}
fn challenge(verifier: &str) -> String {
    B64.encode(Sha256::digest(verifier.as_bytes()))
}
fn code(line: &str, state: &str) -> R<Option<String>> {
    let Some(path) = line
        .strip_prefix("GET ")
        .and_then(|p| p.split_whitespace().next())
    else {
        return Ok(None);
    };
    if !path.starts_with("/?") {
        return Ok(None);
    }
    let u =
        Url::parse(&format!("http://127.0.0.1{path}")).map_err(|_| "Invalid OAuth response.")?;
    let get = |n| {
        u.query_pairs()
            .find(|(k, _)| k == n)
            .map(|(_, v)| v.into_owned())
    };
    if get("state").as_deref() != Some(state) {
        return Ok(None);
    }
    get("code")
        .map(Some)
        .ok_or("Google sign-in was declined. You can try again.".into())
}
async fn callback(listener: TcpListener, state: &str) -> R<String> {
    use tokio::io::AsyncReadExt;
    loop {
        let (mut stream, _) = listener.accept().await.map_err(err)?;
        let mut line = String::new();
        if !matches!(
            timeout(
                Duration::from_secs(3),
                BufReader::new((&mut stream).take(12000)).read_line(&mut line)
            )
            .await,
            Ok(Ok(_))
        ) {
            continue;
        }
        let res = code(&line, state);
        let msg = if matches!(res, Ok(Some(_))) {
            "Authorization received. Return to Rivlea to finish connecting."
        } else {
            "No authorization received. Return to Rivlea."
        };
        let _=stream.write_all(format!("HTTP/1.1 200 OK\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n\r\n{}",msg.len(),msg).as_bytes()).await;
        if let Some(c) = res? {
            return Ok(c);
        }
    }
}
async fn exchange(s: &App, c: &Client, mut fields: Vec<(&str, &str)>) -> R<Val> {
    fields.extend([
        ("client_id", &*c.client_id),
        ("client_secret", &*c.client_secret),
    ]);
    let response = s
        .http
        .post("https://oauth2.googleapis.com/token")
        .form(&fields)
        .send()
        .await
        .map_err(crate::drive::network)?;
    let v: Val = response
        .json()
        .await
        .map_err(|_| "Invalid response from Google sign-in.")?;
    if v["access_token"].is_string() {
        return Ok(v);
    }
    Err(match v["error"].as_str() {
        Some("invalid_grant") => {
            "Google authorization expired or was revoked. Reconnect in Google Accounts."
        }
        Some("invalid_client") if bundled() => {
            "Google did not accept this build. Contact Rivlea support."
        }
        Some("invalid_client") => "Check your Google Desktop app credentials.",
        _ => "Google sign-in failed. Check that your account is invited to the private beta.",
    }
    .into())
}
pub async fn connect(s: &App, full: bool, expected: Option<&str>) -> R<()> {
    let _sign = SIGN_IN
        .try_lock()
        .map_err(|_| "Google sign-in is already open in your browser.")?;
    let c = client()?;
    if full && expected.is_none() && bundled() {
        return Err("This release supports access to Rivlea files only.".into());
    }
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(err)?;
    let redirect = format!("http://{}/", listener.local_addr().map_err(err)?);
    let verifier = random();
    let state = random();
    let scope = if full {
        "https://www.googleapis.com/auth/drive"
    } else {
        "https://www.googleapis.com/auth/drive.file"
    };
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    url.query_pairs_mut().extend_pairs([
        ("client_id", &*c.client_id),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("scope", scope),
        ("code_challenge", &challenge(&verifier)),
        ("code_challenge_method", "S256"),
        ("state", &state),
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
    ]);
    let cancelled = CANCEL.notified();
    vault::browser(url.as_str())?;
    let code = tokio::select! {
        _ = cancelled => return Err("Google sign-in cancelled.".into()),
        result = timeout(Duration::from_secs(300),callback(listener,&state))=>result.map_err(|_|"Sign-in timed out. Return to Rivlea and try again.")??,
    };
    if client()?.client_id != c.client_id {
        return Err("Sign-in settings changed. Try again.".into());
    }
    let tok = exchange(
        s,
        &c,
        vec![
            ("grant_type", "authorization_code"),
            ("redirect_uri", &redirect),
            ("code", &code),
            ("code_verifier", &verifier),
        ],
    )
    .await?;
    if !tok["scope"]
        .as_str()
        .unwrap_or("")
        .split_whitespace()
        .any(|v| v == scope)
    {
        return Err("Requested Drive access was not granted.".into());
    }
    let v = api(s
        .http
        .get("https://www.googleapis.com/drive/v3/about?fields=user,storageQuota")
        .bearer_auth(tok["access_token"].as_str().unwrap()))
    .await?;
    let user = &v["user"];
    let uid = vault::id(
        user["permissionId"]
            .as_str()
            .ok_or("Google did not return an account ID.")?,
    )?;
    verify_account(expected, uid)?;
    let mut tokens = s.tokens.lock().await;
    let _guard = s.automation.lock().unwrap();
    if expected.is_some() {
        crate::identities::reconnect(&s.db, uid)?;
    }
    vault::save(
        &format!("oauth/{uid}"),
        tok["refresh_token"]
            .as_str()
            .ok_or("No refresh token. Revoke Rivlea access in Google and try again.")?,
    )?;
    let profile = json!({"id":uid,"name":user["displayName"],"email":user["emailAddress"],"full":full,"quota":v["storageQuota"]});
    s.db.conn()
        .execute(
            "INSERT OR REPLACE INTO accounts VALUES(?,?)",
            params![uid, profile.to_string()],
        )
        .map_err(err)?;
    s.db.conn()
        .execute("DELETE FROM cache WHERE owner=?", [uid])
        .map_err(err)?;
    s.db.conn()
        .execute("DELETE FROM scans WHERE owner=?", [uid])
        .map_err(err)?;
    tokens.insert(
        uid.to_string(),
        (
            tok["access_token"].as_str().unwrap().into(),
            now() + 3300000,
        ),
    );
    if expected.is_none() {
        s.db.write("active", json!(uid))?;
    }
    Ok(())
}
fn verify_account(expected: Option<&str>, actual: &str) -> R<()> {
    if expected.is_some_and(|id| id != actual) {
        return Err(
            "Select the same Google account to reconnect. No credentials were replaced.".into(),
        );
    }
    Ok(())
}
pub async fn token(s: &App, uid: &str) -> R<String> {
    vault::id(uid)?;
    let mut lock = s.tokens.lock().await;
    if let Some((t, expires)) = lock.get(uid) {
        if *expires > now() {
            return Ok(t.clone());
        }
    }
    let refresh = vault::get(&format!("oauth/{uid}"))?;
    let tok = exchange(
        s,
        &client()?,
        vec![("grant_type", "refresh_token"), ("refresh_token", &refresh)],
    )
    .await?;
    let t = tok["access_token"].as_str().unwrap().to_owned();
    lock.insert(
        uid.into(),
        (
            t.clone(),
            now() + tok["expires_in"].as_i64().unwrap_or(3600) * 1000 - 90000,
        ),
    );
    Ok(t)
}
pub async fn disconnect(s: &App, uid: &str) -> R<()> {
    let mut tokens = s.tokens.lock().await;
    let _guard = s.automation.lock().unwrap();
    if s.jobs
        .lock()
        .unwrap()
        .values()
        .any(|j| j.owner == uid && !j.finished())
    {
        return Err("Cancel pending transfers before disconnecting.".into());
    }
    s.db.write(&format!("watch:{uid}"), json!([]))?;
    vault::remove(&format!("oauth/{uid}"))?;
    tokens.remove(uid);
    s.db.conn()
        .execute("DELETE FROM accounts WHERE id=?", [uid])
        .map_err(err)?;
    s.db.conn()
        .execute("DELETE FROM cache WHERE owner=?", [uid])
        .map_err(err)?;
    s.db.conn()
        .execute("DELETE FROM scans WHERE owner=?", [uid])
        .map_err(err)?;
    s.db.conn()
        .execute("DELETE FROM usage_samples WHERE owner=?", [uid])
        .map_err(err)?;
    s.db.conn()
        .execute("DELETE FROM workflow_runs WHERE owner=?", [uid])
        .map_err(err)?;
    crate::identities::clear(&s.db, uid)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn release_is_preconfigured_if_required() {
        if option_env!("RIVLEA_REQUIRE_GOOGLE") == Some("1") {
            assert!(bundled());
            let v: Val = serde_json::from_str(CLIENT).unwrap();
            assert_eq!(v.as_object().unwrap().len(), 2);
            assert!(v["refresh_token"].is_null());
        }
    }
    #[test]
    fn desktop_config_excludes_incomplete_or_web_credentials() {
        assert!(distributed("").is_none());
        assert!(distributed(r#"{"web":{"client_id":"no"}}"#).is_none());
        assert!(distributed(r#"{"client_id":"no","client_secret":"secret"}"#).is_none());
        assert!(distributed(
            r#"{"client_id":"demo.apps.googleusercontent.com","client_secret":"example"}"#
        )
        .is_some());
        assert!(code("GET /?code=unexpected&state=x HTTP/1.1", "different")
            .unwrap()
            .is_none());
    }
    #[tokio::test]
    async fn real_loopback() {
        use tokio::io::AsyncReadExt;
        let socket = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = socket.local_addr().unwrap();
        let listener = tokio::spawn(callback(socket, "one-time-state"));
        let mut browser = tokio::net::TcpStream::connect(address).await.unwrap();
        browser
            .write_all(b"GET /?code=accepted&state=one-time-state HTTP/1.1\r\n\r\n")
            .await
            .unwrap();
        let mut msg = String::new();
        let _ = browser.read_to_string(&mut msg).await;
        assert_eq!(
            timeout(Duration::from_secs(3), listener)
                .await
                .unwrap()
                .unwrap()
                .unwrap(),
            "accepted"
        );
        assert!(!msg.contains("one-time-state"));
    }
    #[test]
    fn reauthentication_requires_same_google_identity() {
        assert!(verify_account(Some("personal"), "studio").is_err());
        assert!(verify_account(Some("studio"), "studio").is_ok());
        assert!(verify_account(None, "studio").is_ok());
    }
    #[test]
    fn pkce() {
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }
    #[test]
    fn csrf() {
        assert!(code("GET /?state=x&code=test HTTP/1.1", "y")
            .unwrap()
            .is_none());
        assert_eq!(
            code("GET /?state=x&code=a%2Fb HTTP/1.1", "x")
                .unwrap()
                .unwrap(),
            "a/b"
        );
    }
}
