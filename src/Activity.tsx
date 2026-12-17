import { Avatar } from "./AccountList";
import { useState, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Activity as Pulse,
  FolderOpen,
  Layers2,
  X,
  UploadCloud,
  Bell,
  UserRound,
  CheckCircle2,
  AlertCircle,
  CloudOff,
} from "lucide-react";
import {
  useApp,
  call,
  task,
  ask,
  go,
  modal,
  set,
  bytes,
  running,
  native,
  toast,
  get,
  cmd,
} from "./store";
import { IconButton } from "./ui";
import { type Work, live } from "./workModel";
const dispatch = (action: string, id = "") =>
  call<Work[]>("work", { action, id });
export function useWork() {
  useEffect(() => {
    if (!native) return;
    let token = 0,
      done = false;
    const refresh = () => {
      const g = ++token;
      task(
        dispatch("list").then((work) => {
          if (!done && g === token) set({ work });
        }),
      );
    };
    const off = listen("work", refresh);
    off.then(refresh).catch(() => toast("Activity updates unavailable", true));
    return () => {
      done = true;
      off.then((f) => f());
    };
  }, []);
}
export function TopActions() {
  const { work, transfers, active, accounts } = useApp();
  const current = accounts.find((a) => a.id === active);
  const count = work.filter(live).length + transfers.filter(running).length;
  const issues = [...work, ...transfers].filter((x) =>
    ["Interrupted", "Failed"].includes(x.state),
  ).length;
  return (
    <div className="row tight titleTools">
      <IconButton
        title="Quick upload"
        icon={UploadCloud}
        click={() => task(cmd("quick"))}
      />
      <button
        className="icon"
        title={
          count + (count === 1 ? " task in progress" : " tasks in progress")
        }
        aria-label="Task activity"
        onClick={() => go("Activity")}
      >
        <Pulse size={16} />
        {count > 0 && <small>{count}</small>}
      </button>
      <IconButton
        title={
          issues
            ? issues +
              (issues === 1 ? " task needs attention" : " tasks need attention")
            : "Activity and notifications"
        }
        icon={Bell}
        active={issues > 0}
        click={() => {
          go("Activity");
          set({ activityFilter: issues ? "Needs attention" : "All" });
        }}
      />
      <button
        className="icon"
        aria-label="Switch account"
        title={current ? "Switch account · " + current.email : "Connect Drive"}
        onClick={() => modal("account")}
      >
        {current ? <Avatar profile={current} /> : <UserRound size={16} />}
      </button>
    </div>
  );
}
export function Status() {
  const {
    active,
    selected,
    transfers,
    work,
    quota: q,
    accounts,
    warning,
  } = useApp();
  const [online, connect] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => connect(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const all = transfers.filter(running),
    rate = all.reduce((n, j) => n + j.speed, 0),
    count = all.length + work.filter(live).length;
  const recording = work.find((w) => live(w) && w.kind === "Capture");
  return (
    <div className="statusLine">
      <button onClick={() => modal("account")}>
        {!online ? (
          <CloudOff size={13} />
        ) : (
          <i className={active && !warning ? "ok" : ""} />
        )}{" "}
        {!online
          ? "Offline"
          : !active
            ? "Local only"
            : accounts.find((a) => a.id === active)?.full
              ? "Drive connected"
              : "Relay files only"}
      </button>
      <button
        className={recording ? "error" : ""}
        onClick={() => go("Activity")}
      >
        {recording
          ? "Screen capture · " + recording.state
          : count
            ? count +
              " active or queued" +
              (work.some((w) => live(w) && w.kind === "Sync")
                ? " · Syncing"
                : "")
            : "No active tasks"}{" "}
        {rate > 0 && " · " + bytes(rate) + "/s"}
      </button>
      <span className="flex-1" />
      {!!selected.length && <span>{selected.length} selected</span>}
      {q?.limit && +q.limit > 0 && (
        <button onClick={() => go("Storage")}>
          {bytes(Math.max(0, +q.limit - Number(q.usage))) + " free on Drive"}
        </button>
      )}
    </div>
  );
}
export default function Activity() {
  const { transfers, work, history, activityFilter } = useApp();
  const [q, query] = useState(""),
    [limit, more] = useState(100);
  const rows = [
    ...work.map((w) => ({ ...w, local: true })),
    ...transfers.map((j) => ({
      ...j,
      local: false,
      count: 0,
      input: 0,
      output: 0,
      updated: j.created,
      kind: "Drive " + j.kind,
    })),
    ...history.map((h, i) => ({
      id: "h" + i,
      kind: "Drive activity",
      name: h.file,
      state: h.action,
      created: h.at,
      updated: h.at,
      error: "",
      local: false,
      input: 0,
      output: 0,
      count: 0,
    })),
  ].sort((a, b) => b.created - a.created);
  const matches = rows.filter(
    (r) =>
      [r.kind, r.state, r.name]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      (activityFilter === "All" ||
        (activityFilter === "Needs attention"
          ? ["Failed", "Interrupted"].includes(r.state)
          : activityFilter === "Active"
            ? ["Running", "Queued"].includes(r.state) ||
              transfers.some((t) => t.id === r.id && running(t))
            : activityFilter === r.kind)),
  );
  return (
    <div className="workspace bench scroll">
      <div className="row between flex-wrap">
        <h1>Activity</h1>
        <button
          onClick={() => {
            set({ mode: "All" });
            go("Uploads");
          }}
        >
          Manage transfers
        </button>
      </div>
      <p className="intro">
        Drive events for this account and background tasks on this computer.
      </p>
      <div className="row flex-wrap">
        <input
          placeholder="Filter activity"
          aria-label="Filter activity"
          value={q}
          onChange={(e) => query(e.target.value)}
        />
        <select
          aria-label="Activity type"
          value={activityFilter}
          onChange={(e) => set({ activityFilter: e.target.value })}
        >
          {[
            ...new Set([
              "All",
              "Active",
              "Needs attention",
              ...rows.map((w) => w.kind),
            ]),
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <button
          disabled={!work.some((w) => w.state === "Completed")}
          onClick={() =>
            ask(
              "Clear completed tasks?",
              "Removes local task records. Files and Drive history are kept.",
              () => dispatch("clear"),
            )
          }
        >
          Clear completed tasks
        </button>
      </div>
      <div className="logRows">
        {matches.slice(0, limit).map((w) => (
          <div className="logRow" key={w.id}>
            {w.error ? (
              <AlertCircle className="error" size={16} />
            ) : w.state === "Completed" ? (
              <CheckCircle2 className="success" size={16} />
            ) : (
              <Pulse size={16} />
            )}
            <div className="min-w-0 flex-1">
              <b className="truncate" title={w.name}>
                {w.name || w.kind}
              </b>
              <small>
                {w.kind} · {new Date(w.created).toLocaleString()}
                {w.count > 0 &&
                  " · " +
                    bytes(w.output) +
                    (w.input ? " from " + bytes(w.input) : "")}
              </small>
              {w.error && <p className="error">{w.error}</p>}
            </div>
            <span>{w.state}</span>
            {w.local ? (
              live(w) ? (
                <IconButton
                  title="Cancel task"
                  icon={X}
                  click={() => task(dispatch("cancel", w.id))}
                />
              ) : w.count > 0 ? (
                <>
                  <IconButton
                    title="Show output"
                    icon={FolderOpen}
                    click={() => task(dispatch("reveal", w.id))}
                  />
                  <IconButton
                    title="Add outputs to shelf"
                    icon={Layers2}
                    click={() =>
                      task(
                        dispatch("collect", w.id).then(() =>
                          toast("Added to the current shelf"),
                        ),
                      )
                    }
                  />
                </>
              ) : null
            ) : (
              w.kind !== "Drive activity" && (
                <button
                  onClick={() => {
                    set({ mode: "All" });
                    go("Uploads");
                  }}
                >
                  Transfers
                </button>
              )
            )}
          </div>
        ))}
        {!matches.length && (
          <p className="intro">
            No matching tasks. Run a tool or transfer a file to see it here.
          </p>
        )}
        {matches.length > limit && (
          <button onClick={() => more(limit + 100)}>Show more</button>
        )}
      </div>
    </div>
  );
}
