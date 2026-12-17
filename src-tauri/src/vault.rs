//! File encryption uses stock rclone crypt. KDBX 4 wraps only the random
//! remote credentials, independently of the user-facing passphrase.
use crate::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use keepass::{config::KdfConfig, db::fields, Database, DatabaseKey};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, process::Stdio, sync::Arc};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    sync::watch,
};
use zeroize::Zeroizing;
type Secret = Zeroizing<String>;
const LOCKED: &str = "Unlock the vault to continue.";
const BAD: &str = "Incorrect password, damaged key file or wrong vault.";
#[derive(Clone, Serialize, Deserialize)]
struct Meta {
    id: String,
    name: String,
    remote: String,
    path: String,
    minutes: i64,
}
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Input {
    id: String,
    name: String,
    remote: String,
    path: String,
    target: String,
    minutes: i64,
    password: String,
    new_password: String,
    recovery: bool,
    files: Vec<PathBuf>,
    folder: PathBuf,
}
struct Keys {
    password: Secret,
    salt: Secret,
}
struct Open {
    item: Meta,
    keys: Arc<Keys>,
    expires: i64,
    cancel: watch::Sender<bool>,
}
#[derive(Default)]
pub struct Lockbox {
    session: Mutex<Option<Open>>,
    gate: tokio::sync::Mutex<()>,
    generation: std::sync::atomic::AtomicU64,
}
fn random() -> Secret {
    use rand::TryRngCore;
    let mut bytes = Zeroizing::new([0u8; 32]);
    rand::rngs::OsRng
        .try_fill_bytes(&mut *bytes)
        .expect("Windows random generator unavailable");
    Zeroizing::new(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(*bytes))
}
fn strong(p: &str) -> R<()> {
    if p.trim().chars().count() < 14 || p.len() > 512 || p.chars().collect::<HashSet<_>>().len() < 6
    {
        return Err("Use a unique passphrase with at least 14 characters.".into());
    }
    Ok(())
}
fn seal(item: &Meta, keys: &Keys, password: &str) -> R<Vec<u8>> {
    strong(password)?;
    let mut db = Database::new();
    db.config.kdf_config = KdfConfig::Argon2id {
        iterations: 3,
        memory: 64 * 1024 * 1024,
        parallelism: 2,
        version: argon2::Version::Version13,
    };
    {
        let mut root = db.root_mut();
        let mut entry = root.add_entry();
        entry.set_unprotected(fields::TITLE, "Rivlea • rclone crypt");
        entry.set_unprotected("Vault", item.id.clone());
        entry.set_unprotected("Remote", item.remote.clone());
        entry.set_unprotected("Path", item.path.clone());
        entry.set_protected(fields::PASSWORD, keys.password.as_str());
        entry.set_protected("password2", keys.salt.as_str());
    }
    let mut bytes = Vec::new();
    db.save(&mut bytes, DatabaseKey::new().with_password(password))
        .map_err(|_| "Cannot protect the vault keys.")?;
    let verify = unseal(item, &bytes, password)?;
    if verify.password != keys.password || verify.salt != keys.salt {
        return Err("Key verification failed.".into());
    }
    Ok(bytes)
}
fn unseal(item: &Meta, data: &[u8], password: &str) -> R<Keys> {
    if data.len() > 65536 || password.len() > 512 {
        return Err(BAD.into());
    }
    let db = Database::parse(data, DatabaseKey::new().with_password(password)).map_err(|_| BAD)?;
    let root = db.root();
    let e = root.entries().next().ok_or(BAD)?;
    if e.get("Vault") != Some(item.id.as_str())
        || e.get("Remote") != Some(item.remote.as_str())
        || e.get("Path") != Some(item.path.as_str())
    {
        return Err(BAD.into());
    }
    Ok(Keys {
        password: Zeroizing::new(e.get_password().ok_or(BAD)?.into()),
        salt: Zeroizing::new(e.get("password2").ok_or(BAD)?.into()),
    })
}
fn valid_path(v: &str, empty: bool) -> R<()> {
    if v.is_empty() && empty {
        return Ok(());
    }
    if v.len() > 1500
        || v.split('/').any(|x| {
            x.is_empty()
                || x.len() > 120
                || security::local(x) != x
                || x.starts_with('-')
                || x.ends_with('.')
        })
    {
        return Err("Use simple, relative names separated by /.".into());
    }
    Ok(())
}
fn key(db: &db::Db, id: &str) -> R<Meta> {
    if uuid::Uuid::parse_str(id).is_err() {
        return Err("Invalid vault identifier.".into());
    }
    let meta: Meta = serde_json::from_value(db.read(&format!("vault:{id}")))
        .map_err(|_| "Vault unavailable.")?;
    if meta.id != id || !(1..=60).contains(&meta.minutes) {
        return Err(BAD.into());
    }
    Ok(meta)
}
fn source(dir: &Path, m: &Meta) -> R<String> {
    if m.remote.is_empty() {
        Ok(dir
            .join("vaults")
            .join(&m.id)
            .join("objects")
            .to_string_lossy()
            .into())
    } else {
        valid_path(&m.path, false)?;
        desk::remote_path(&m.remote, &m.path)
    }
}
fn read_keys(db: &db::Db, id: &str, backup: bool) -> R<Vec<u8>> {
    let k = if backup { "recovery" } else { "keys" };
    let value = db.read(&format!("{k}:{id}"));
    let blob = value.as_str().ok_or(BAD)?;
    if blob.len() > 96000 {
        return Err(BAD.into());
    }
    STANDARD.decode(blob).map_err(|_| BAD.into())
}
fn save_keys(db: &db::Db, item: &Meta, bytes: &[u8], recovery: Option<&[u8]>) -> R<()> {
    let mut c = db.conn();
    let t = c.transaction().map_err(err)?;
    let mut rows = vec![
        ("vault", json!(item)),
        ("keys", json!(STANDARD.encode(bytes))),
    ];
    if let Some(blob) = recovery {
        rows.push(("recovery", json!(STANDARD.encode(blob))))
    }
    for (field, v) in rows {
        t.execute(
            "INSERT OR REPLACE INTO settings VALUES(?,?)",
            rusqlite::params![format!("{field}:{}", item.id), v.to_string()],
        )
        .map_err(err)?;
    }
    t.commit().map_err(err)
}
pub(crate) fn unlocked() -> bool {
    use windows_sys::Win32::System::RemoteDesktop::*;
    unsafe {
        let mut data = std::ptr::null_mut();
        let mut size = 0;
        if WTSQuerySessionInformationW(
            std::ptr::null_mut(),
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut data,
            &mut size,
        ) == 0
            || data.is_null()
        {
            return false;
        }
        let ok = if size as usize >= std::mem::size_of::<WTSINFOEXW>() {
            let w = &*data.cast::<WTSINFOEXW>();
            w.Level == 1
                && w.Data.WTSInfoExLevel1.SessionState == WTSActive
                && w.Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_UNLOCK as i32
        } else {
            false
        };
        WTSFreeMemory(data.cast());
        ok
    }
}
impl Lockbox {
    fn revision(&self) -> u64 {
        self.generation.load(std::sync::atomic::Ordering::SeqCst)
    }
    fn close(&self) -> bool {
        let mut guard = self.session.lock().unwrap();
        self.generation
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if let Some(v) = guard.take() {
            let _ = v.cancel.send(true);
            true
        } else {
            false
        }
    }
    fn state(&self) -> Val {
        let guard = self.session.lock().unwrap();
        match guard.as_ref() {
            Some(v) if v.expires > now() => json!({"id":v.item.id,"expires":v.expires}),
            _ => Val::Null,
        }
    }
    fn open(&self, rev: u64, item: Meta, keys: Keys) -> R<()> {
        let mut guard = self.session.lock().unwrap();
        if self.revision() != rev || !unlocked() {
            return Err(LOCKED.into());
        }
        let expires = now() + item.minutes * 60000;
        if let Some(v) = guard.take() {
            let _ = v.cancel.send(true);
        }
        *guard = Some(Open {
            item,
            keys: Arc::new(keys),
            expires,
            cancel: watch::channel(false).0,
        });
        Ok(())
    }
}
pub fn lock(app: &AppHandle, s: &App) {
    if s.vault.close() {
        let _ = app.emit("vault-locked", ());
    }
}
pub async fn monitor(app: AppHandle) {
    let mut previous = now();
    loop {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let s = app.state::<App>();
        let current = now();
        let due = {
            let x = s.vault.session.lock().unwrap();
            x.as_ref().is_some_and(|v| {
                current >= v.expires
                    || current - previous > 6500
                    || current < previous
                    || !unlocked()
            })
        };
        if due {
            lock(&app, &s);
        }
        previous = current;
    }
}

fn exe(root: &Path) -> R<PathBuf> {
    let p = root.join("tools/rclone.exe");
    if !p.is_file() {
        return Err("Install the Rivlea cloud pack to use Vault.".into());
    }
    Ok(p)
}
fn command(root: &Path) -> R<tokio::process::Command> {
    let mut c = tokio::process::Command::new(exe(root)?);
    for (n, _) in std::env::vars_os() {
        let k = n.to_string_lossy().to_uppercase();
        if k.starts_with("RELAY_")
            || (k.starts_with("RCLONE_") && k != "RCLONE_CONFIG" && k != "RCLONE_CONFIG_PASS")
        {
            c.env_remove(n);
        }
    }
    c.creation_flags(0x08000000)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .args([
            "--ask-password=false",
            "--retries",
            "1",
            "--low-level-retries",
            "1",
            "--log-level",
            "ERROR",
        ]);
    Ok(c)
}
async fn obscure(root: &Path) -> R<Secret> {
    let mut cmd = command(root)?;
    let mut child = cmd
        .args(["--config", "NUL", "obscure", "-"])
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|_| "Cannot start the cloud pack.")?;
    child
        .stdin
        .take()
        .ok_or("Key input unavailable.")?
        .write_all(random().as_bytes())
        .await
        .map_err(|_| "Key input failed.")?;
    let o = child
        .wait_with_output()
        .await
        .map_err(|_| "Key setup failed.")?;
    if !o.status.success() {
        return Err("Key setup failed.".into());
    }
    let mut val = Zeroizing::new(String::from_utf8(o.stdout).map_err(|_| "Key setup failed.")?);
    while val.ends_with(['\r', '\n']) {
        val.pop();
    }
    if val.len() < 48 || val.len() > 128 {
        return Err("Key setup failed.".into());
    }
    Ok(val)
}
async fn crypt(root: &Path, item: &Meta, keys: &Keys, args: &[&str], raw: bool) -> R<Vec<u8>> {
    let mut cmd = command(root)?;
    if item.remote.is_empty() {
        cmd.args(["--config", "NUL"]);
    }
    if !raw {
        cmd.env("RCLONE_CONFIG_RELAYLOCKED_TYPE", "crypt")
            .env("RCLONE_CONFIG_RELAYLOCKED_REMOTE", source(root, item)?)
            .env("RCLONE_CONFIG_RELAYLOCKED_PASSWORD", keys.password.as_str())
            .env("RCLONE_CONFIG_RELAYLOCKED_PASSWORD2", keys.salt.as_str())
            .env("RCLONE_CONFIG_RELAYLOCKED_FILENAME_ENCRYPTION", "standard")
            .env(
                "RCLONE_CONFIG_RELAYLOCKED_DIRECTORY_NAME_ENCRYPTION",
                "true",
            );
    }
    let mut child = cmd
        .args(args)
        .spawn()
        .map_err(|_| "Cannot start the cloud pack.")?;
    let mut data = Vec::new();
    child
        .stdout
        .take()
        .ok_or("Missing vault response.")?
        .take(4 * 1024 * 1024 + 1)
        .read_to_end(&mut data)
        .await
        .map_err(|_| "Unable to read encrypted storage.")?;
    if data.len() > 4 * 1024 * 1024 {
        return Err("Folder too large. Choose a smaller folder.".into());
    }
    if !child
        .wait()
        .await
        .map_err(|_| "Vault process failed.")?
        .success()
    {
        return Err("Operation failed. Check the provider, filename, existing copies and integrity of the encrypted data.".into());
    }
    Ok(data)
}

fn output_folder(s: &App, p: &Path) -> R<PathBuf> {
    if !s.allowed.lock().unwrap().contains(p)
        || !p.is_dir()
        || !desk::valid(p)
        || p.canonicalize()
            .map_err(err)?
            .starts_with(s.dir.canonicalize().map_err(err)?)
    {
        return Err("Pick an output folder outside Rivlea's private profile.".into());
    }
    let path = p.join(format!("Rivlea-{}", uuid()));
    fs::create_dir(&path).map_err(err)?;
    Ok(path)
}
async fn operation(
    s: &App,
    app: &AppHandle,
    owner: &str,
    m: &Meta,
    k: &Keys,
    action: &str,
    input: Input,
) -> R<Val> {
    let dir = &s.dir;
    valid_path(&input.path, true)?;
    let here = format!("relaylocked:{}", input.path);
    match action {
        "list" => {
            let bytes = crypt(
                dir,
                m,
                k,
                &["lsjson", "--no-mimetype", "--no-modtime", &here],
                false,
            )
            .await?;
            let entries: Vec<Val> =
                serde_json::from_slice(&bytes).map_err(|_| "Invalid provider response.")?;
            let rows = entries
                .iter()
                .filter_map(|v| {
                    let name = v["Name"].as_str()?;
                    if name.contains('/') || valid_path(name, false).is_err() {
                        return None;
                    }
                    Some(json!({"name":name,"folder":v["IsDir"],"size":v["Size"]}))
                })
                .collect::<Vec<_>>();
            return Ok(json!({"items":rows,"skipped":entries.len()-rows.len()}));
        }
        "usage" => {
            let v: Val = serde_json::from_slice(
                &crypt(dir, m, k, &["size", "--json", &source(dir, m)?], true).await?,
            )
            .map_err(|_| "Storage usage unavailable.")?;
            return Ok(json!({"bytes":v["bytes"],"count":v["count"]}));
        }
        "mkdir" => {
            valid_path(&input.path, false)?;
            crypt(dir, m, k, &["mkdir", &here], false).await?;
        }
        "move" => {
            valid_path(&input.path, false)?;
            valid_path(&input.target, false)?;
            if input.path.eq_ignore_ascii_case(&input.target) {
                return Err("Choose a new name.".into());
            }
            let dest = format!("relaylocked:{}", input.target);
            let stat: Val = serde_json::from_slice(
                &crypt(dir, m, k, &["lsjson", "--stat", &here], false).await?,
            )
            .map_err(err)?;
            if stat["IsDir"] != false {
                return Err("Select an individual file.".into());
            }
            crypt(dir, m, k, &["moveto", "--immutable", &here, &dest], false).await?;
        }
        "add" => {
            if input.files.is_empty() || input.files.len() > 100 {
                return Err("Choose 1 to 100 files.".into());
            }
            let mut names = HashSet::new();
            let mut batch = Vec::new();
            for p in &input.files {
                if !s.allowed.lock().unwrap().contains(p) || !desk::valid(p) || !p.is_file() {
                    return Err("Use the file picker to select regular files.".into());
                }
                let name = p
                    .file_name()
                    .and_then(|v| v.to_str())
                    .ok_or("Invalid file name.")?;
                valid_path(name, false)?;
                if !names.insert(name.to_lowercase()) {
                    return Err("Choose files with distinct names.".into());
                }
                batch.push((
                    p.to_str().ok_or("Unsupported path.")?,
                    format!(
                        "relaylocked:{}{}",
                        if input.path.is_empty() {
                            String::new()
                        } else {
                            format!("{}/", input.path)
                        },
                        name
                    ),
                ));
            }
            for (p, dest) in batch {
                crypt(dir, m, k, &["copyto", "--immutable", p, &dest], false).await?;
            }
        }
        "export" => {
            valid_path(&input.path, false)?;
            let out = output_folder(s, &input.folder)?;
            let file = out.join(input.path.rsplit('/').next().unwrap());
            let temp = out.join(format!(".{}.part", uuid()));
            struct Partial(PathBuf);
            impl Drop for Partial {
                fn drop(&mut self) {
                    let _ = fs::remove_file(&self.0);
                }
            }
            let _handle = Partial(temp.clone());
            let stat: Val = serde_json::from_slice(
                &crypt(dir, m, k, &["lsjson", "--stat", &here], false).await?,
            )
            .map_err(err)?;
            if stat["IsDir"] != false {
                return Err("Select one file to decrypt.".into());
            }
            crypt(
                dir,
                m,
                k,
                &[
                    "copyto",
                    "--immutable",
                    &here,
                    temp.to_str().ok_or("Invalid path.")?,
                ],
                false,
            )
            .await?;
            if Some(fs::metadata(&temp).map_err(err)?.len()) != stat["Size"].as_u64() {
                return Err("Export size mismatch.".into());
            }
            fs::hard_link(&temp, &file).map_err(|_| "Export failed. Use a local NTFS folder.")?;
            let _ = native::open(&file, true);
        }
        "backup" | "drive" => {
            let path = if action == "drive" {
                s.validate(owner)?;
                security::id(&input.target)?;
                let p = dir.join("vault-backups").join(uuid());
                fs::create_dir_all(&p).map_err(err)?;
                p
            } else {
                output_folder(s, &input.folder)?
            };
            let objects = path.join("objects");
            fs::create_dir(&objects).map_err(err)?;
            for (file, backup) in [("Keys.kdbx", false), ("Recovery.kdbx", true)] {
                fs::write(path.join(file), read_keys(&s.db, &m.id, backup)?).map_err(err)?;
            }
            let dest = objects.to_str().ok_or("Invalid path.")?;
            let encrypted = source(dir, m)?;
            crypt(dir, m, k, &["copy", "--immutable", &encrypted, dest], true).await?;
            crypt(dir, m, k, &["check", "--download", &encrypted, dest], true).await?;
            if action == "drive" {
                s.validate(owner)?;
                let jobs = queue::plan_watch(
                    s,
                    owner,
                    vec![path],
                    queue::Options {
                        parent: input.target,
                        group: String::new(),
                        copy: false,
                        access: drive::Access {
                            role: "private".into(),
                            emails: vec![],
                        },
                        media: Val::Null,
                    },
                )?;
                s.validate(owner)?;
                queue::commit(s, app, jobs, None)?;
            } else {
                let _ = native::open(&path, true);
            }
        }
        _ => return Err("Unknown vault operation.".into()),
    }
    Ok(Val::Null)
}

// Only allow the bounded Argon2id parameters produced by seal(). The KDF
// must be checked before the KDBX reader allocates memory for an external file.
fn bounded_header(data: &[u8]) -> Option<()> {
    fn block<'a>(s: &mut &'a [u8]) -> Option<&'a [u8]> {
        let len = u32::from_le_bytes(s.get(..4)?.try_into().ok()?) as usize;
        let v = s.get(4..4 + len)?;
        *s = s.get(4 + len..)?;
        Some(v)
    }
    if data.len() > 65536
        || data.get(..8)? != b"\x03\xd9\xa2\x9a\x67\xfb\x4b\xb5"
        || data.get(10..12)? != [4, 0]
    {
        return None;
    }
    let mut header = data.get(12..)?;
    let mut seen = HashSet::new();
    loop {
        let (&tag, rest) = header.split_first()?;
        if !seen.insert(tag) {
            return None;
        }
        header = rest;
        let payload = block(&mut header)?;
        match tag {
            0 => break,
            2 if payload.len() == 16 => (),
            3 if payload.len() == 4 => (),
            4 if payload.len() == 32 => (),
            7 if [12, 16].contains(&payload.len()) => (),
            11 => {
                let mut vd = payload.get(2..)?;
                let mut params = HashSet::new();
                while vd.first() != Some(&0) {
                    let (&kind, rest) = vd.split_first()?;
                    vd = rest;
                    let name = block(&mut vd)?;
                    let value = block(&mut vd)?;
                    if !params.insert(name) {
                        return None;
                    }
                    match (name,kind){
                        (b"$UUID",0x42) if value==b"\x9e\x29\x8b\x19\x56\xdb\x47\x73\xb2\x3d\xfc\x3e\xc6\xf0\xa1\xe6"=>(),
                        (b"S",0x42) if value.len()==32=>(),
                        (b"M",5) if value==67108864u64.to_le_bytes()=>(),
                        (b"I",5) if value==3u64.to_le_bytes()=>(),
                        (b"P",4) if value==2u32.to_le_bytes()=>(),
                        (b"V",4) if value==19u32.to_le_bytes()=>(),
                        _=>return None,
                    }
                }
                if params.len() != 6 || vd.len() != 1 {
                    return None;
                }
            }
            _ => return None,
        }
    }
    (seen.len() == 6 && header.len() > 96).then_some(())
}
fn backup_keys(blob: &[u8], password: &str) -> R<Keys> {
    bounded_header(blob).ok_or("Use an original, unmodified Rivlea vault backup.")?;
    if password.len() > 512 || password.is_empty() {
        return Err(BAD.into());
    }
    let db = Database::parse(blob, DatabaseKey::new().with_password(password)).map_err(|_| BAD)?;
    let root = db.root();
    let entry = root.entries().next().ok_or(BAD)?;
    // Never use metadata from the external database to choose a path or remote.
    if entry.get("Vault").is_none() {
        return Err(BAD.into());
    }
    let extract = |value: Option<&str>| -> R<Secret> {
        let value = value.ok_or(BAD)?;
        if !(48..=128).contains(&value.len())
            || !value
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
        {
            return Err(BAD.into());
        }
        Ok(Zeroizing::new(value.into()))
    };
    Ok(Keys {
        password: extract(entry.get_password())?,
        salt: extract(entry.get("password2"))?,
    })
}
fn inspect_backup(dir: &Path, recovery: bool, password: &str) -> R<(Keys, usize)> {
    let file = dir.join(if recovery {
        "Recovery.kdbx"
    } else {
        "Keys.kdbx"
    });
    if !dir.is_absolute()
        || !dir.is_dir()
        || !automation::regular(dir)
        || !file.is_file()
        || !automation::regular(&file)
        || file.metadata().map_err(err)?.len() > 65536
    {
        return Err(
            "Select the backup folder containing the original encrypted key file and objects."
                .into(),
        );
    }
    let keys = backup_keys(&fs::read(file).map_err(err)?, password)?;
    let mut count = 0;
    let objects = dir.join("objects");
    if !objects.is_dir() || !automation::regular(&objects) {
        return Err("Missing encrypted objects folder.".into());
    }
    for item in walkdir::WalkDir::new(objects)
        .follow_root_links(false)
        .min_depth(1)
    {
        let e = item.map_err(err)?;
        if !automation::regular(e.path())
            || e.depth() > 128
            || !e
                .file_name()
                .to_string_lossy()
                .bytes()
                .all(|c| c.is_ascii_alphanumeric())
        {
            return Err("The backup contains an unexpected name, link or folder.".into());
        }
        if e.file_type().is_file() {
            count += 1;
        }
        if count > 10000 {
            return Err("Restore supports up to 10,000 encrypted files.".into());
        }
    }
    if count == 0 {
        return Err("No encrypted files to restore.".into());
    }
    Ok((keys, count))
}

async fn restore_objects(root: &Path, m: &Meta, k: &Keys, backup: &Path, count: usize) -> R<()> {
    let src = backup.join("objects");
    let from = src.to_str().ok_or(BAD)?;
    let dest = source(root, m)?;
    crypt(
        root,
        m,
        k,
        &[
            "copy",
            "--immutable",
            "--create-empty-src-dirs",
            from,
            &dest,
        ],
        true,
    )
    .await?;
    crypt(root, m, k, &["check", "--download", from, &dest], true).await?;
    // Force a complete authenticated read of each restored object. Plaintext
    // never leaves rclone. A skipped or undecipherable name fails the count.
    let data = Zeroizing::new(
        crypt(
            root,
            m,
            k,
            &["hashsum", "SHA-256", "--download", "relaylocked:"],
            false,
        )
        .await?,
    );
    let report = std::str::from_utf8(&data).map_err(|_| BAD)?;
    if report.lines().count() != count
        || !report.lines().all(|l| {
            l.as_bytes()
                .get(..64)
                .is_some_and(|v| v.iter().all(u8::is_ascii_hexdigit))
        })
    {
        return Err("Could not read all the restored objects. Check the original backup.".into());
    }
    Ok(())
}
async fn restore(s: &App, input: Input, password: Secret, next: Secret, rev: u64) -> R<Val> {
    strong(&next)?;
    let name = security::name(&input.name)?.to_owned();
    if name.chars().count() > 48 || !s.allowed.lock().unwrap().contains(&input.folder) {
        return Err("Choose a backup folder and a short name.".into());
    }
    let source_dir = input.folder.canonicalize().map_err(err)?;
    let profile = s.dir.canonicalize().map_err(err)?;
    if source_dir.starts_with(&profile) || profile.starts_with(&source_dir) {
        return Err("Choose a separate private copy of the backup outside this profile.".into());
    }
    let m = Meta {
        id: uuid(),
        name,
        remote: String::new(),
        path: String::new(),
        minutes: 5,
    };
    let item = m.clone();
    let backup = input.folder.clone();
    let (keys, count, blob, rec, code) = tauri::async_runtime::spawn_blocking(move || -> R<_> {
        let (keys, count) = inspect_backup(&backup, input.recovery, &password)?;
        let code = random();
        let blob = seal(&item, &keys, &next)?;
        let rec = seal(&item, &keys, &code)?;
        Ok((keys, count, blob, rec, code))
    })
    .await
    .map_err(|_| BAD)??;
    if rev != s.vault.revision() || !unlocked() {
        return Err(LOCKED.into());
    }
    let vaults = s.dir.join("vaults");
    fs::create_dir_all(&vaults).map_err(err)?;
    if !automation::regular(&vaults) || !vaults.canonicalize().map_err(err)?.starts_with(&profile) {
        return Err("Invalid vault storage path.".into());
    }
    let out = vaults.join(&m.id);
    fs::create_dir(&out).map_err(err)?;
    let result = async {
        fs::create_dir(out.join("objects")).map_err(err)?;
        restore_objects(&s.dir, &m, &keys, &input.folder, count).await?;
        if rev != s.vault.revision() || !unlocked() {
            return Err(LOCKED.into());
        }
        save_keys(&s.db, &m, &blob, Some(&rec))
    }
    .await;
    if let Err(e) = result {
        if automation::regular(&out)
            && out
                .canonicalize()
                .is_ok_and(|p| p == profile.join("vaults").join(&m.id))
        {
            let _ = fs::remove_dir_all(out);
        }
        return Err(e);
    }
    let id = m.id.clone();
    s.vault.open(rev, m, keys)?;
    Ok(json!({"id":id,"recovery":code.as_str(),"count":count}))
}
#[tauri::command]
pub async fn vault_action(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    mut input: Input,
    uid: String,
) -> R<Val> {
    let password = Zeroizing::new(std::mem::take(&mut input.password));
    let next = Zeroizing::new(std::mem::take(&mut input.new_password));
    let lockbox = &s.vault;
    if action == "lock" {
        lock(&app, &s);
        return Ok(Val::Null);
    }
    if action == "status" {
        let items = s.db.rows(
            "SELECT value FROM settings WHERE key LIKE ? ORDER BY rowid",
            "vault:%",
        )?;
        return Ok(json!({"items":items,"open":lockbox.state(),"installed":exe(&s.dir).is_ok()}));
    }
    if !unlocked() {
        lock(&app, &s);
        return Err("Unlock your Windows session before using Vault.".into());
    }
    let _permit = lockbox
        .gate
        .try_lock()
        .map_err(|_| "Wait for the current vault operation to finish.")?;
    let rev = lockbox.revision();
    if action == "restore" {
        return tasks::run(
            &app,
            &s,
            "Vault",
            "Restore encrypted backup",
            0,
            restore(&s, input, password, next, rev),
        )
        .await;
    }
    if action == "create" {
        strong(&password)?;
        let name = security::name(&input.name)?.to_owned();
        if name.chars().count() > 48 || !(1..=60).contains(&input.minutes) {
            return Err("Choose a shorter name and a lock time between 1 and 60 minutes.".into());
        }
        let id = uuid();
        let remote = input.remote;
        let path = if remote.is_empty() {
            fs::create_dir_all(s.dir.join("vaults").join(&id).join("objects")).map_err(err)?;
            String::new()
        } else {
            let remotes = desk::bridge(
                &s,
                "remotes".into(),
                String::new(),
                String::new(),
                String::new(),
                String::new(),
                None,
            )
            .await?;
            if remote.eq_ignore_ascii_case("relaylocked")
                || !remotes
                    .as_array()
                    .is_some_and(|rs| rs.iter().any(|v| v["name"] == remote))
            {
                return Err("Choose a configured remote.".into());
            }
            let path = input.path.trim_matches('/');
            valid_path(path, true)?;
            if path.is_empty() {
                format!("relay-{id}")
            } else {
                format!("{path}/relay-{id}")
            }
        };
        let m = Meta {
            id: id.clone(),
            name,
            remote,
            path,
            minutes: input.minutes,
        };
        let keys = Keys {
            password: obscure(&s.dir).await?,
            salt: obscure(&s.dir).await?,
        };
        let prepared = m.clone();
        let (keys, blob, rec, code) = tauri::async_runtime::spawn_blocking(move || -> R<_> {
            let code = random();
            let blob = seal(&prepared, &keys, &password)?;
            let rec = seal(&prepared, &keys, &code)?;
            Ok((keys, blob, rec, code))
        })
        .await
        .map_err(|_| "Key creation failed.")??;
        if rev != lockbox.revision() || !unlocked() {
            return Err(LOCKED.into());
        }
        crypt(&s.dir, &m, &keys, &["mkdir", "relaylocked:"], false).await?;
        if rev != lockbox.revision() || !unlocked() {
            return Err(LOCKED.into());
        }
        save_keys(&s.db, &m, &blob, Some(&rec))?;
        lockbox.open(rev, m, keys)?;
        return Ok(json!({"id":id,"recovery":code.as_str()}));
    }
    let m = key(&s.db, &input.id)?;
    if action == "unlock" || action == "change" {
        let change = action == "change";
        if input.recovery && !change {
            return Err("Set a new password when recovering.".into());
        }
        let blob = read_keys(&s.db, &m.id, input.recovery)?;
        let item = m.clone();
        let (keys, wrap) = tauri::async_runtime::spawn_blocking(move || -> R<_> {
            let keys = unseal(&item, &blob, &password)?;
            let wrap = if change {
                Some(seal(&item, &keys, &next)?)
            } else {
                None
            };
            Ok((keys, wrap))
        })
        .await
        .map_err(|_| BAD)??;
        if rev != lockbox.revision() || !unlocked() {
            return Err(LOCKED.into());
        }
        if let Some(wrap) = wrap {
            save_keys(&s.db, &m, &wrap, None)?
        }
        lockbox.open(rev, m, keys)?;
        return Ok(Val::Null);
    }
    let (keys, mut cancel) = {
        let mut guard = lockbox.session.lock().unwrap();
        let open = guard
            .as_mut()
            .filter(|v| v.item.id == m.id && v.expires > now())
            .ok_or(LOCKED)?;
        open.expires = now() + open.item.minutes * 60000;
        (open.keys.clone(), open.cancel.subscribe())
    };
    let label = match action.as_str() {
        "add" => "Encrypt files",
        "export" => "Decrypt file",
        "backup" | "drive" => "Encrypted backup",
        "move" => "Move encrypted file",
        "usage" => "Count encrypted objects",
        _ => "Vault operation",
    };
    let simple = matches!(action.as_str(), "list" | "mkdir");
    let job = async {
        tokio::select! {
        biased;
        _=cancel.changed()=>Err(LOCKED.into()),
        result=operation(&s,&app,&uid,&m,&keys,&action,input)=>result,
        }
    };
    if simple {
        job.await
    } else {
        tasks::run(&app, &s, "Vault", label, 0, job).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Meta {
        Meta {
            id: uuid(),
            name: "Test".into(),
            remote: "".into(),
            path: "".into(),
            minutes: 5,
        }
    }
    #[test]
    fn key_file_roundtrip_and_password_rotation() {
        let m = fixture();
        let keys = Keys {
            password: random(),
            salt: random(),
        };
        let pass = random();
        let recovery = random();
        let next = random();
        assert!(strong("123456789").is_err());
        let mut main = seal(&m, &keys, &pass).unwrap();
        let backup = seal(&m, &keys, &recovery).unwrap();
        assert!(!main
            .windows(keys.password.len())
            .any(|a| a == keys.password.as_bytes()));
        let parsed = Database::parse(&main, DatabaseKey::new().with_password(&pass)).unwrap();
        assert!(matches!(
            parsed.config.kdf_config,
            KdfConfig::Argon2id {
                memory: 67108864,
                iterations: 3,
                ..
            }
        ));
        assert!(unseal(&m, &main, "incorrect password").is_err());
        let at = main.len() - 78;
        main[at] ^= 1;
        assert!(unseal(&m, &main, &pass).is_err());
        let recovered = unseal(&m, &backup, &recovery).unwrap();
        let rotated = seal(&m, &recovered, &next).unwrap();
        assert!(unseal(&m, &rotated, &pass).is_err());
        assert!(unseal(&m, &rotated, &next).unwrap().password == keys.password);
        assert!(unseal(&fixture(), &rotated, &next).is_err());
    }
    #[test]
    fn refuses_unsafe_vault_paths() {
        for name in [
            "../export",
            "x/../z",
            "C:\\temp",
            "folder//entry",
            "a:ads",
            "CON.txt",
            "x/.",
            "/x",
            "-o",
            "\\server",
        ] {
            assert!(valid_path(name, false).is_err(), "{name}")
        }
        assert!(valid_path("Folder 1/صور.png", false).is_ok());
    }
    #[test]
    fn locking_revokes_inflight_access() {
        let lock = Lockbox::default();
        let (tx, rx) = watch::channel(false);
        let deadline = now() + 5000;
        *lock.session.lock().unwrap() = Some(Open {
            item: fixture(),
            keys: Arc::new(Keys {
                password: random(),
                salt: random(),
            }),
            expires: deadline,
            cancel: tx,
        });
        assert_eq!(lock.state()["expires"], deadline);
        assert!(lock.close());
        assert!(*rx.borrow() && lock.state().is_null());
    }
    #[tokio::test]
    async fn rclone_vault_integration() {
        let Some(src) = std::env::var_os("LOCALAPPDATA") else {
            return;
        };
        let installed = PathBuf::from(src).join("app.relay.drive/tools/rclone.exe");
        if !installed.is_file() {
            return;
        }
        let root = std::env::temp_dir().join(uuid());
        fs::create_dir(&root).unwrap();
        let safe_root = root.canonicalize().unwrap();
        assert_eq!(
            safe_root.parent().unwrap(),
            std::env::temp_dir().canonicalize().unwrap()
        );
        fs::create_dir(root.join("tools")).unwrap();
        fs::copy(installed, root.join("tools/rclone.exe")).unwrap();
        let m = fixture();
        let keys = Keys {
            password: obscure(&root).await.unwrap(),
            salt: obscure(&root).await.unwrap(),
        };
        let dest = source(&root, &m).unwrap();
        fs::create_dir_all(&dest).unwrap();
        let plain = root.join("note.txt");
        fs::write(&plain, vec![b'x'; 1024 * 1024 + 17]).unwrap();
        crypt(
            &root,
            &m,
            &keys,
            &[
                "copyto",
                "--immutable",
                plain.to_str().unwrap(),
                "relaylocked:note.txt",
            ],
            false,
        )
        .await
        .unwrap();
        let mut blobs = fs::read_dir(&dest).unwrap();
        let enc = blobs.next().unwrap().unwrap().path();
        assert_ne!(enc.file_name().unwrap(), "note.txt");
        let mut data = fs::read(&enc).unwrap();
        assert!(data.starts_with(b"RCLONE"));
        let list = crypt(&root, &m, &keys, &["lsjson", "relaylocked:"], false)
            .await
            .unwrap();
        let files: Val = serde_json::from_slice(&list).unwrap();
        assert_eq!(files[0]["Name"], "note.txt");
        let output = root.join("output.txt");
        crypt(
            &root,
            &m,
            &keys,
            &[
                "copyto",
                "--immutable",
                "relaylocked:note.txt",
                output.to_str().unwrap(),
            ],
            false,
        )
        .await
        .unwrap();
        assert_eq!(fs::read(output).unwrap(), fs::read(&plain).unwrap());
        let pass = "restore original backup fixture";
        let blob = seal(&m, &keys, pass).unwrap();
        assert!(bounded_header(&blob).is_some());
        assert!(backup_keys(&blob, "wrong test passphrase").is_err());
        let mut other = blob.clone();
        let field = other
            .windows(8)
            .position(|p| p == 67108864u64.to_le_bytes())
            .unwrap();
        other[field + 7] = 255;
        assert!(bounded_header(&other).is_none());
        let backup = Path::new(&dest).parent().unwrap();
        fs::write(backup.join("Recovery.kdbx"), blob).unwrap();
        let (recovered, count) = inspect_backup(backup, true, pass).unwrap();
        assert_eq!(count, 1);
        let mut fresh = fixture();
        fresh.id = uuid();
        fs::create_dir_all(source(&root, &fresh).unwrap()).unwrap();
        restore_objects(&root, &fresh, &recovered, backup, count)
            .await
            .unwrap();
        let restored = crypt(
            &root,
            &fresh,
            &recovered,
            &["cat", "relaylocked:note.txt"],
            false,
        )
        .await
        .unwrap();
        assert_eq!(restored, fs::read(&plain).unwrap());
        data[115] ^= 1;
        fs::write(&enc, data).unwrap();
        assert!(crypt(
            &root,
            &m,
            &keys,
            &[
                "copyto",
                "relaylocked:note.txt",
                root.join("broken").to_str().unwrap()
            ],
            false
        )
        .await
        .is_err());
        fresh.id = uuid();
        fs::create_dir_all(source(&root, &fresh).unwrap()).unwrap();
        assert!(restore_objects(&root, &fresh, &recovered, backup, count)
            .await
            .is_err());
        drop(blobs);
        assert_eq!(safe_root, root.canonicalize().unwrap());
        fs::remove_dir_all(safe_root).unwrap();
    }
}
