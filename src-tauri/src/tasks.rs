//! One supervisor for non-Drive jobs. Credentials, tool arguments and worker
//! stdout never enter the history. The Drive scheduler owns resumable transfers.
use crate::*;
use rusqlite::params;
use tokio::sync::{oneshot, Semaphore};
pub struct Pool {
    permits: Semaphore,
    stop: Mutex<HashMap<String, oneshot::Sender<()>>>,
}
impl Pool {
    pub fn new(db: &db::Db) -> Self {
        let n = db.read("prefs")["workers"]
            .as_u64()
            .unwrap_or(2)
            .clamp(1, 4);
        Self {
            permits: Semaphore::new(n as usize),
            stop: Mutex::default(),
        }
    }
}
fn changed(app: &AppHandle) {
    let _ = app.emit("work", ());
}
pub async fn run<F>(app: &AppHandle, s: &App, kind: &str, label: &str, bytes: u64, job: F) -> R<Val>
where
    F: std::future::Future<Output = R<Val>>,
{
    let id = uuid();
    let (tx, mut rx) = oneshot::channel::<()>();
    {
        let mut pool = s.pool.stop.lock().unwrap();
        if pool.len() >= 32 {
            return Err("Too many tasks. Wait for another task to finish.".into());
        }
        s.db.conn().execute("INSERT INTO work(id,kind,label,created,updated,state,bytes_in) VALUES(?1,?2,?3,?4,?4,'Queued',?5)",params![id,kind,label,now(),bytes]).map_err(err)?;
        pool.insert(id.clone(), tx);
    }
    changed(app);
    let start = async {
        let _slot = if kind == "Capture" {
            s.pool
                .permits
                .try_acquire()
                .map_err(|_| "Workers are busy. Start capture again when a slot is available.")?
        } else {
            s.pool.permits.acquire().await.map_err(err)?
        };
        s.db.conn()
            .execute(
                "UPDATE work SET state='Running',updated=? WHERE id=?",
                params![now(), id],
            )
            .map_err(err)?;
        changed(app);
        job.await
    };
    let (status, result) = tokio::select! {
        biased;
        r=start=> (if r.is_ok(){"Completed"}else{"Failed"},r),
        _=&mut rx=> ("Cancelled",Err("Task cancelled. Check the destination for partial results.".into()))
    };
    s.pool.stop.lock().unwrap().remove(&id);
    let mut outputs = Vec::new();
    let mut size = 0u64;
    if kind == "File tools" || kind == "Capture" || kind == "Cloud Bridge" {
        if let Ok(v) = &result {
            outputs =
                serde_json::from_value::<Vec<PathBuf>>(v["files"].clone()).unwrap_or_default();
            size = outputs
                .iter()
                .filter_map(|p| p.metadata().ok())
                .map(|m| m.len())
                .sum();
        }
    }
    let message = match status {
        "Failed" => "Review the inputs, dependency setup and destination before retrying.",
        "Cancelled" => "Review any partial outputs.",
        _ => "",
    };
    s.db.conn()
        .execute(
            "UPDATE work SET state=?,updated=?,error=?,outputs=?,bytes_out=? WHERE id=?",
            params![status, now(), message, json!(outputs).to_string(), size, id],
        )
        .map_err(err)?;
    changed(app);
    result
}
#[tauri::command]
pub async fn work(app: AppHandle, s: State<'_, App>, action: String, id: String) -> R<Val> {
    match action.as_str() {
        "list"=>return Ok(json!(s.db.rows("SELECT json_object('id',id,'kind',kind,'name',label,'state',state,'created',created,'updated',updated,'error',error,'count',json_array_length(outputs),'input',bytes_in,'output',bytes_out) FROM work WHERE id<>? ORDER BY state IN ('Running','Queued') DESC,created DESC LIMIT 500","")?)),
        "cancel"=> {s.pool.stop.lock().unwrap().remove(&id).ok_or("This task already ended.")?.send(()).map_err(|_|"The task just ended.")?;},
        "clear"=>{s.db.conn().execute("DELETE FROM work WHERE state='Completed'",[]).map_err(err)?;changed(&app);},
        "collect"|"reveal"=>{
            let raw:String=s.db.conn().query_row("SELECT outputs FROM work WHERE id=? AND state='Completed'",[id],|r|r.get(0)).map_err(err)?;
            let paths:Vec<PathBuf>=serde_json::from_str(&raw).map_err(err)?;
            let root=s.dir.join("workshop").canonicalize().map_err(err)?;
            if paths.is_empty()||paths.iter().any(|p|!p.is_file()||!desk::valid(p)||!p.canonicalize().is_ok_and(|q|q.starts_with(&root))){return Err("The original outputs are unavailable.".into())}
            if action=="reveal" {native::open(&paths[0],true)?}
            else {s.allowed.lock().unwrap().extend(paths.clone()); return desk::desk(app,s,"add".into(),paths)}
        },
        _=>return Err("Unsupported task action.".into())
    }
    Ok(Val::Null)
}
