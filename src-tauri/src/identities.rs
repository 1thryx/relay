//! Account preferences are local. Never use a label as a Drive identity.
use crate::*;
use rusqlite::params;

fn checked(db: &db::Db, id: &str) -> R<Val> {
    security::id(id)?;
    db.profiles()?
        .into_iter()
        .find(|p| p["id"] == id)
        .ok_or("That account is no longer connected.".into())
}
pub fn startup(db: &db::Db) -> R<()> {
    let id = db.read("startupAccount");
    if let Some(id) = id.as_str().filter(|id| !id.is_empty()) {
        if checked(db, id).is_ok() {
            db.write("active", json!(id))?;
        } else {
            db.write("startupAccount", Val::Null)?;
        }
    }
    Ok(())
}
pub fn activate(db: &db::Db, id: &str) -> R<()> {
    checked(db, id)?;
    db.write("active", json!(id))
}
pub fn reconnect(db: &db::Db, id: &str) -> R<bool> {
    Ok(checked(db, id)?["full"] == true)
}
fn change(db: &db::Db, id: &str, label: &str, color: &str, default: bool) -> R<()> {
    checked(db, id)?;
    let label = label.trim();
    if label.chars().count() > 36
        || label
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
    {
        return Err("Use a label of up to 36 characters.".into());
    }
    if color.len() != 7
        || !color.starts_with('#')
        || !color[1..].bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err("Choose a valid account color.".into());
    }
    let mut conn = db.conn();
    let t = conn.transaction().map_err(err)?;
    t.execute(
        "INSERT OR REPLACE INTO settings VALUES(?,?)",
        params![
            format!("identity:{id}"),
            json!({"alias":label,"color":color}).to_string()
        ],
    )
    .map_err(err)?;
    if default {
        t.execute(
            "INSERT OR REPLACE INTO settings VALUES('startupAccount',?)",
            [json!(id).to_string()],
        )
        .map_err(err)?;
    } else {
        t.execute(
            "DELETE FROM settings WHERE key='startupAccount' AND value=?",
            [json!(id).to_string()],
        )
        .map_err(err)?;
    }
    t.commit().map_err(err)
}

#[tauri::command]
pub fn personalize(
    app: AppHandle,
    s: State<'_, App>,
    id: String,
    label: String,
    color: String,
    startup: bool,
) -> R<()> {
    let _guard = s.automation.lock().unwrap();
    change(&s.db, &id, &label, &color, startup)?;
    drop(_guard);
    app.emit("changed", ()).map_err(err)
}
pub fn clear(db: &db::Db, id: &str) -> R<()> {
    db.conn()
        .execute(
            "DELETE FROM settings WHERE key IN (?1,?2) OR (key='startupAccount' AND value=?3)",
            params![
                format!("identity:{id}"),
                format!("syncPairs:{id}"),
                json!(id).to_string()
            ],
        )
        .map_err(err)?;
    if db.read("active") == id {
        let items = db.profiles()?;
        let pref = db.read("startupAccount");
        let next = items
            .iter()
            .find(|v| v["id"] == pref)
            .or_else(|| items.first());
        db.write("active", next.map(|v| v["id"].clone()).unwrap_or(Val::Null))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switching_keeps_drive_data_and_startup_separate() {
        let root = std::env::temp_dir().join(uuid());
        std::fs::create_dir(&root).unwrap();
        {
            let db = db::Db::open(&root).unwrap();
            for id in ["personal", "work"] {
                db.conn()
                    .execute(
                        "INSERT INTO accounts VALUES(?,?)",
                        params![
                            id,
                            json!({"id":id,"name":"Person","full":id=="work"}).to_string()
                        ],
                    )
                    .unwrap();
                db.write(&format!("local:{id}"), json!({"destination":{"id":id}}))
                    .unwrap();
                db.conn()
                    .execute(
                        "INSERT INTO transfers VALUES(?1,?1,0,?2)",
                        params![id, json!({"owner":id,"state":"Queued"}).to_string()],
                    )
                    .unwrap();
            }
            activate(&db, "personal").unwrap();
            change(&db, "work", "Studio", "#55aaff", true).unwrap();
            assert_eq!(db.read("active"), "personal");
            assert!(activate(&db, "ghost").is_err());
            assert!(change(&db, "personal", "x", "#zxxxxx", false).is_err());
            assert!(change(&db, "personal", "x\u{202e}", "sidebar", true).is_err());
            startup(&db).unwrap();
            let view = db.snapshot().unwrap();
            assert_eq!(view["active"], "work");
            assert_eq!(view["accounts"][1]["alias"], "Studio");
            assert_eq!(view["local"]["destination"]["id"], "work");
            assert_eq!(view["transfers"][0]["owner"], "work");
            assert!(reconnect(&db, "work").unwrap());
            activate(&db, "personal").unwrap();
            assert_eq!(db.snapshot().unwrap()["transfers"][0]["owner"], "personal");
            change(&db, "work", "Studio", "#55aaff", false).unwrap();
            startup(&db).unwrap();
            assert_eq!(db.read("active"), "personal");
            db.conn()
                .execute("DELETE FROM accounts WHERE id='personal'", [])
                .unwrap();
            clear(&db, "personal").unwrap();
            assert_eq!(db.read("active"), "work");
        }
        std::fs::remove_file(root.join("relay.sqlite")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
