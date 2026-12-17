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
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const jobs = transfers.filter(running);
  const count = work.filter(live).length + jobs.length;
  const speed = jobs.reduce((total, j) => total + j.speed, 0);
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
        className="icon taskButton"
        title={
          count +
          (count === 1 ? " task in progress" : " tasks in progress") +
          (speed ? " · " + bytes(speed) + "/s" : "")
        }
        aria-label="Task activity"
        onClick={() => go("Activity")}
      >
        <Pulse size={16} />
        {count > 0 && <small>{count > 99 ? "99+" : count}</small>}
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
        title={
          !online
            ? "Offline · Switch account"
            : current
              ? "Switch account · " + current.email
              : "Connect Drive"
        }
        onClick={() => modal("account")}
      >
        {!online ? (
          <CloudOff size={16} aria-label="Offline" />
        ) : current ? (
          <Avatar profile={current} />
        ) : (
          <UserRound size={16} />
        )}
      </button>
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
