use crate::{err, now, Val, R};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::json;
use std::{
    path::Path,
    sync::{Mutex, MutexGuard},
};

pub struct Db(Mutex<Connection>);
impl Db {
    pub fn open(dir: &Path) -> R<Self> {
        std::fs::create_dir_all(dir).map_err(err)?;
        let c = Connection::open(dir.join("relay.sqlite")).map_err(err)?;
        c.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON;",
        )
        .map_err(err)?;
        let version: i32 = c
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if !(0..=3).contains(&version) {
            return Err("This database needs a newer version of Rivlea.".into());
        }
        if version == 1 || version == 2 {
            let dest = dir.join(format!("before-workspace-{}.sqlite", crate::uuid()));
            c.execute(
                "VACUUM INTO ?1",
                [dest.to_str().ok_or("Invalid backup location.")?],
            )
            .map_err(err)?;
            let check =
                Connection::open_with_flags(&dest, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .map_err(err)?;
            if check
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .map_err(err)?
                != "ok"
            {
                return Err("Could not verify the database backup.".into());
            }
        }
        if version == 0 {
            c.execute_batch(include_str!("../migrations/001_init.sql"))
                .map_err(err)?;
        }
        if version < 2 {
            c.execute_batch(include_str!("../migrations/002_workspace.sql"))
                .map_err(err)?;
        }
        if version < 3 {
            c.execute_batch(include_str!("../migrations/003_discovery.sql"))
                .map_err(err)?;
        }
        c.execute("UPDATE work SET state='Interrupted',error='Rivlea exited before completion. Review outputs before trying again.',updated=? WHERE state IN ('Queued','Running')",[now()]).map_err(err)?;
        Ok(Self(Mutex::new(c)))
    }
    pub fn conn(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn read(&self, key: &str) -> Val {
        self.conn()
            .query_row("SELECT value FROM settings WHERE key=?", [key], |r| {
                r.get::<_, String>(0)
            })
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(Val::Null)
    }
    pub fn write(&self, key: &str, v: Val) -> R<()> {
        self.conn()
            .execute(
                "INSERT OR REPLACE INTO settings VALUES(?,?)",
                params![key, v.to_string()],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn profiles(&self) -> R<Vec<Val>> {
        self.rows(
            "SELECT json_patch(profile,coalesce((SELECT value FROM settings WHERE key='identity:'||accounts.id),'{}')) FROM accounts WHERE id<>? ORDER BY rowid",
            "",
        )
    }
    pub fn rows(&self, q: &str, arg: &str) -> R<Vec<Val>> {
        let c = self.conn();
        let mut stmt = c.prepare(q).map_err(err)?;
        let rows = stmt
            .query_map([arg], |r| r.get::<_, String>(0))
            .map_err(err)?;
        rows.map(|s| serde_json::from_str(&s.map_err(err)?).map_err(err))
            .collect()
    }
    pub fn log(&self, user: &str, file: &str, event: &str) -> R<()> {
        self.conn()
            .execute(
                "INSERT INTO history VALUES(?,?,?,?)",
                params![user, now(), file, event],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn snapshot(&self) -> R<Val> {
        let a = self.read("active");
        let uid = a.as_str().unwrap_or("");
        let accounts = self.profiles()?;
        let transfers = self.rows(
            "SELECT payload FROM transfers WHERE owner=? ORDER BY created DESC",
            uid,
        )?;
        let history=self.rows("SELECT json_object('at',at,'file',file,'action',action) FROM history WHERE owner=? ORDER BY at DESC LIMIT 1000",uid)?;
        Ok(
            json!({"startupAccount":self.read("startupAccount"),"accounts":accounts,"active":a,"settings":self.read("prefs"),"local":self.read(&format!("local:{uid}")),"folder":self.read("download"),"transfers":transfers,"history":history,"configured":crate::auth::client().is_ok()}),
        )
    }
    pub fn cached(&self, user: &str, k: &str) -> Option<Vec<u8>> {
        self.conn()
            .query_row(
                "SELECT data FROM cache WHERE owner=? AND key=?",
                params![user, k],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten()
    }
    pub fn cache(&self, user: &str, k: &str, bytes: &[u8]) -> R<()> {
        let max = self.read("prefs")["cache"]
            .as_i64()
            .unwrap_or(128)
            .clamp(0, 2048)
            * 1048576;
        let c = self.conn();
        c.execute(
            "INSERT OR REPLACE INTO cache VALUES(?,?,?,?)",
            params![user, k, now(), bytes],
        )
        .map_err(err)?;
        c.execute("DELETE FROM cache WHERE rowid IN (SELECT rowid FROM (SELECT rowid,sum(length(data)) OVER (ORDER BY used DESC,rowid DESC) AS total FROM cache) WHERE total>?)",[max]).map_err(err)?;
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrates_and_recovers() {
        let dir = std::env::temp_dir().join(crate::uuid());
        std::fs::create_dir(&dir).unwrap();
        let c = Connection::open(dir.join("relay.sqlite")).unwrap();
        c.execute_batch(include_str!("../migrations/001_init.sql"))
            .unwrap();
        c.execute("INSERT INTO transfers VALUES('abc','u',1,'{}')", [])
            .unwrap();
        drop(c);
        let db = Db::open(&dir).unwrap();
        assert_eq!(
            db.rows("SELECT payload FROM transfers WHERE owner=?", "u")
                .unwrap()
                .len(),
            1
        );
        db.conn().execute("INSERT INTO work(id,kind,label,created,updated,state) VALUES('id','tool','ZIP',0,0,'Running')",[]).unwrap();
        drop(db);
        let db = Db::open(&dir).unwrap();
        assert_eq!(
            db.conn()
                .query_row("SELECT state FROM work", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "Interrupted"
        );
        db.conn().execute_batch("PRAGMA user_version=9").unwrap();
        drop(db);
        assert!(Db::open(&dir).is_err());
        assert_eq!(
            std::fs::read_dir(&dir)
                .unwrap()
                .flatten()
                .filter(|e| e
                    .file_name()
                    .to_string_lossy()
                    .starts_with("before-workspace-"))
                .count(),
            1
        );
        std::fs::remove_dir_all(dir).unwrap()
    }
    #[test]
    fn reopen() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        {
            let d = Db::open(&dir).unwrap();
            d.write("prefs", json!({"theme":"Nord"})).unwrap();
            d.log("a", "f", "Shared").unwrap();
            d.write("active", json!("a")).unwrap();
            d.cache("a", "f", b"abcd").unwrap();
            assert_eq!(d.cached("b", "f"), None);
        }
        let d = Db::open(&dir).unwrap();
        let data = d.snapshot().unwrap();
        assert_eq!(data["settings"]["theme"], "Nord");
        assert_eq!(data["history"][0]["file"], "f");
        drop(d);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
