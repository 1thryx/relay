use crate::*;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::Read, os::windows::ffi::OsStrExt, path::Path};

#[derive(Deserialize)]
pub struct Edit {
    path: PathBuf,
    name: String,
    stamp: String,
}
#[derive(Serialize, Deserialize, Clone)]
struct Change {
    from: PathBuf,
    to: PathBuf,
    digest: String,
}
pub fn stamp(p: &Path) -> String {
    p.metadata()
        .ok()
        .and_then(|m| {
            Some(format!(
                "{}-{}",
                m.len(),
                m.modified()
                    .ok()?
                    .duration_since(std::time::UNIX_EPOCH)
                    .ok()?
                    .as_nanos()
            ))
        })
        .unwrap_or_default()
}
fn digest(p: &Path) -> R<String> {
    let mut file = std::fs::File::open(p).map_err(err)?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 262144];
    loop {
        let n = file.read(&mut buf).map_err(err)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
fn destination(p: &Path, name: &str) -> R<PathBuf> {
    let n = security::name(name)?;
    let stem = n.split('.').next().unwrap().trim().to_ascii_uppercase();
    if n != name
        || n.ends_with('.')
        || n.contains(['<', '>', ':', '"', '|', '?', '*'])
        || matches!(
            stem.as_str(),
            "CON" | "AUX" | "PRN" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || ["COM", "LPT"].iter().any(|pre| {
            stem.strip_prefix(pre)
                .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s))
        })
    {
        return Err("Invalid or reserved Windows filename.".into());
    }
    let target = p.with_file_name(name);
    if target.extension() != p.extension() {
        return Err("Keep the file extension unchanged.".into());
    }
    Ok(target)
}
fn move_unique(from: &Path, to: &Path) -> R<()> {
    // MOVEFILE_REPLACE_EXISTING is deliberately absent, including after preflight.
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
    }
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let (a, b) = (wide(from), wide(to));
    if unsafe { MoveFileExW(a.as_ptr(), b.as_ptr(), 0) } == 0 {
        return Err(err(std::io::Error::last_os_error()));
    }
    Ok(())
}
fn verify(c: &Change) -> R<()> {
    if !desk::valid(&c.from)
        || !c.from.is_file()
        || c.from.parent() != c.to.parent()
        || c.from == c.to && c.from.as_os_str() == c.to.as_os_str()
    {
        return Err("A source is missing or unsafe.".into());
    }
    if c.to.try_exists().map_err(err)? && !c.from.as_os_str().eq_ignore_ascii_case(c.to.as_os_str())
    {
        return Err(format!("Already exists: {}", c.to.display()));
    }
    if digest(&c.from)? != c.digest {
        return Err("A file changed. Review the selection again.".into());
    }
    Ok(())
}
fn last(db: &db::Db, id: &str) -> R<Option<(String, Vec<Change>)>> {
    let row:Option<(String,String)>=db.conn().query_row("SELECT id,changes FROM rename_log WHERE json_extract(changes,'$.shelf')=? ORDER BY rowid DESC LIMIT 1",[id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(err)?;
    row.map(|(id, data)| {
        let raw: Val = serde_json::from_str(&data).map_err(err)?;
        Ok((
            id,
            serde_json::from_value(raw["done"].clone()).map_err(err)?,
        ))
    })
    .transpose()
}
pub fn undo_count(db: &db::Db) -> R<usize> {
    Ok(last(db, &shelf::current(db))?
        .map(|r| r.1.len())
        .unwrap_or(0))
}
fn apply(s: &App, id: &str, edits: Vec<Edit>, undo: bool) -> R<Val> {
    let refs = s.shelf.lock().unwrap().clone();
    if shelf::current(&s.db) != id {
        return Err("Refresh the shelf.".into());
    }
    let mut batch = uuid();
    let mut changes = Vec::new();
    if undo {
        let (prior, rows) = last(&s.db, id)?.ok_or("No previous rename.")?;
        batch = prior;
        for c in rows.into_iter().rev() {
            changes.push(Change {
                from: c.to,
                to: c.from,
                digest: c.digest,
            })
        }
    } else {
        if edits.is_empty() || edits.len() > 500 {
            return Err("Choose 1 to 500 files.".into());
        }
        for e in edits {
            if !refs.contains(&e.path)
                || !desk::valid(&e.path)
                || !e.path.is_file()
                || e.stamp != stamp(&e.path)
            {
                return Err("The selection changed. Refresh the shelf first.".into());
            }
            let to = destination(&e.path, &e.name)?;
            changes.push(Change {
                digest: digest(&e.path)?,
                from: e.path,
                to,
            });
        }
    }
    let mut sources = HashSet::new();
    let mut targets = HashSet::new();
    for c in &changes {
        if !refs.contains(&c.from)
            || !sources.insert(&c.from)
            || !targets.insert(c.to.to_string_lossy().to_lowercase())
            || !desk::valid(&c.from)
            || c.to.parent() != c.from.parent()
        {
            return Err("Remove duplicate or missing files before renaming.".into());
        }
        if c.to.try_exists().map_err(err)?
            && !c.from.as_os_str().eq_ignore_ascii_case(c.to.as_os_str())
        {
            return Err(format!("Already exists: {}", c.to.display()));
        }
    }
    let mut done = 0;
    for c in &changes {
        if let Err(e) = verify(c) {
            return Err(format!("{done} of {} renamed. {e}", changes.len()));
        }
        let mut items = s.shelf.lock().unwrap();
        if shelf::current(&s.db) != id || !items.contains(&c.from) {
            return Err(format!("Shelf changed. {done} renamed."));
        }
        let mut next = items.clone();
        let i = next.iter().position(|p| p == &c.from).unwrap();
        next[i] = c.to.clone();
        let mut db = s.db.conn();
        let tx = db.transaction().map_err(err)?;
        tx.execute(
            "UPDATE shelves SET paths=? WHERE id=?",
            params![json!(next).to_string(), id],
        )
        .map_err(err)?;
        let records = if undo {
            changes[done + 1..]
                .iter()
                .rev()
                .map(|r| Change {
                    from: r.to.clone(),
                    to: r.from.clone(),
                    digest: r.digest.clone(),
                })
                .collect()
        } else {
            changes[..=done].to_vec()
        };
        if records.is_empty() {
            tx.execute("DELETE FROM rename_log WHERE id=?", [&batch])
                .map_err(err)?;
        } else {
            tx.execute(
                "INSERT OR REPLACE INTO rename_log VALUES(?,?,?)",
                params![batch, now(), json!({"shelf":id,"done":records}).to_string()],
            )
            .map_err(err)?;
        }
        move_unique(&c.from, &c.to).map_err(|e| format!("{done} renamed. {e}"))?;
        if let Err(e) = tx.commit() {
            let rollback = move_unique(&c.to, &c.from);
            return Err(format!(
                "Could not save rename. Rollback succeeded: {}. {e}",
                rollback.is_ok()
            ));
        }
        *items = next;
        done += 1;
    }
    Ok(json!({"count":done}))
}
#[tauri::command]
pub async fn rename_local(app: AppHandle, id: String, edits: Vec<Edit>, undo: bool) -> R<Val> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = apply(&app.state::<App>(), &id, edits, undo);
        let _ = app.emit("shelf", ());
        result
    })
    .await
    .map_err(err)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_replace() {
        let dir = std::env::temp_dir().join(uuid());
        std::fs::create_dir(&dir).unwrap();
        let a = dir.join("a.txt");
        let b = dir.join("b.txt");
        std::fs::write(&a, "a").unwrap();
        std::fs::write(&b, "b").unwrap();
        for bad in [
            "NUL.txt", "COM1.txt", "x:y.txt", "../a.txt", "a.exe", "x.txt.",
        ] {
            assert!(destination(&a, bad).is_err())
        }
        assert!(move_unique(&a, &b).is_err());
        assert_eq!(std::fs::read(&b).unwrap(), b"b");
        let target = destination(&a, "Company.txt").unwrap();
        let c = Change {
            from: a.clone(),
            to: target,
            digest: digest(&a).unwrap(),
        };
        verify(&c).unwrap();
        std::fs::write(&a, "new").unwrap();
        assert!(verify(&c).is_err());
        std::fs::remove_dir_all(&dir).unwrap()
    }
}
