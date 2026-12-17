use crate::*;
use rusqlite::params;

pub fn current(db: &db::Db) -> String {
    db.read("shelf").as_str().unwrap_or("main").to_string()
}
fn load(db: &db::Db, id: &str) -> R<Vec<PathBuf>> {
    let paths: String = db
        .conn()
        .query_row("SELECT paths FROM shelves WHERE id=?", [id], |r| r.get(0))
        .map_err(err)?;
    serde_json::from_str(&paths).map_err(err)
}
pub fn restore(db: &db::Db) -> R<Vec<PathBuf>> {
    load(db, &current(db))
}
pub fn persist(db: &db::Db, items: &[PathBuf]) -> R<()> {
    let id = current(db);
    let n = db
        .conn()
        .execute(
            "UPDATE shelves SET paths=? WHERE id=?",
            params![serde_json::to_string(items).map_err(err)?, id],
        )
        .map_err(err)?;
    if n != 1 {
        return Err("This shelf is unavailable.".into());
    }
    Ok(())
}
pub fn list(db: &db::Db) -> R<Vec<Val>> {
    db.rows("SELECT json_object('id',id,'name',name,'pinned',pinned,'count',json_array_length(paths)) FROM shelves WHERE id<>? ORDER BY pinned DESC,rowid","")
}
fn change(db: &db::Db, items: &mut Vec<PathBuf>, action: &str, id: &str, name: &str) -> R<()> {
    let name = name.trim();
    let old = current(db);
    if action != "select" && old != id {
        return Err("The current shelf changed. Try again.".into());
    }
    if matches!(action, "create" | "rename")
        && (name.is_empty() || name.chars().count() > 48 || name.chars().any(char::is_control))
    {
        return Err("Use a name of 1 to 48 characters.".into());
    }
    let mut next = old.clone();
    let mut refs = None;
    if action == "select" {
        refs = Some(load(db, id)?);
        next = id.into()
    }
    if action == "delete" {
        if id == "main" {
            return Err("Keep the default shelf.".into());
        }
        next = "main".into();
        refs = Some(load(db, &next)?);
    }
    let mut c = db.conn();
    let tx = c.transaction().map_err(err)?;
    match action {
        "select" => (),
        "delete" => {
            tx.execute("DELETE FROM shelves WHERE id=?", [id])
                .map_err(err)?;
        }
        "pin" => {
            tx.execute("UPDATE shelves SET pinned=1-pinned WHERE id=?", [id])
                .map_err(err)?;
        }
        "rename" => {
            tx.execute("UPDATE shelves SET name=? WHERE id=?", params![name, id])
                .map_err(|_| "Choose a different shelf name.")?;
        }
        "create" => {
            next = uuid();
            tx.execute(
                "INSERT INTO shelves(id,name) VALUES(?,?)",
                params![next, name],
            )
            .map_err(|_| "Could not create shelf. Try a different name.")?;
            refs = Some(vec![])
        }
        _ => return Err("Unknown shelf action.".into()),
    }
    tx.execute(
        "INSERT OR REPLACE INTO settings VALUES('shelf',?)",
        [json!(next).to_string()],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    if let Some(paths) = refs {
        *items = paths
    }
    Ok(())
}
#[tauri::command]
pub fn shelves(
    app: AppHandle,
    s: State<'_, App>,
    action: String,
    id: String,
    name: String,
) -> R<()> {
    change(&s.db, &mut s.shelf.lock().unwrap(), &action, &id, &name)?;
    app.emit("shelf", ()).map_err(err)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separate_references() {
        let dir = std::env::temp_dir().join(uuid());
        let db = db::Db::open(&dir).unwrap();
        let mut refs = vec![dir.join("one")];
        persist(&db, &refs).unwrap();
        change(&db, &mut refs, "create", "main", "Work").unwrap();
        assert!(refs.is_empty());
        let id = current(&db);
        assert!(change(&db, &mut refs, "create", &id, "work").is_err());
        change(&db, &mut refs, "pin", &id, "").unwrap();
        assert_eq!(list(&db).unwrap()[0]["name"], "Work");
        refs.push(dir.join("two"));
        persist(&db, &refs).unwrap();
        drop(db);
        let db = db::Db::open(&dir).unwrap();
        assert_eq!(restore(&db).unwrap(), refs);
        change(&db, &mut refs, "delete", &id, "").unwrap();
        assert_eq!(refs, vec![dir.join("one")]);
        drop(db);
        std::fs::remove_dir_all(dir).unwrap()
    }
}
