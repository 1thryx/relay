import { listen } from "@tauri-apps/api/event";
import { useState, useEffect } from "react";
import {
  FolderOpen,
  ArrowRightLeft,
  Upload,
  Download,
  Check,
  AlertCircle,
} from "lucide-react";
import {
  call,
  task,
  ask,
  toast,
  get,
  go,
  native,
  useApp,
  modal,
} from "./store";
import { useBusy } from "./ui";
import { targets } from "./workspace";
type Diff = {
  digest: string;
  count: number;
  rows: { name: string; action: string }[];
};
type Pair = {
  source: string;
  parent: string;
  mode: string;
  include: string;
  exclude: string;
  maximum: number;
};
type Schedule = {
  id: string;
  pair: Pair;
  minutes: number;
  enabled: boolean;
  last: number;
  next: number;
  summary: string;
  queued: number;
};
const interval = (m: number) =>
  m < 60 ? m + " min" : m === 1440 ? "24 hours" : m / 60 + " hr";
const directionLabel = (mode: string) =>
  mode === "upload"
    ? "Upload only"
    : mode === "download"
      ? "Download only"
      : "Both ways";
const control = <T,>(
  uid: string,
  action: string,
  id = "",
  extra: Record<string, unknown> = {},
) => {
  if (uid !== get().active) throw Error("The active account changed.");
  return call<T>("sync_pairs", { uid, action, id, ...extra });
};
export default function Sync() {
  const { local, active, accounts } = useApp(),
    { busy, run, error } = useBusy();
  const [source, folder] = useState(""),
    [parent, dest] = useState("root"),
    [mode, direction] = useState("both"),
    [diff, show] = useState<Diff>(),
    [filter, choose] = useState("All");
  const folders = targets(local.destination, local.pins);
  const account = accounts.find((a) => a.id === active);

  const [plans, saved] = useState<Schedule[]>([]),
    [include, only] = useState(""),
    [exclude, skip] = useState(""),
    [maximum, cap] = useState(0),
    [minutes, every] = useState(15),
    [reviewing, inspect] = useState("");
  const pair = { source, parent, mode, include, exclude, maximum };
  const label = (p: string) => folders.find((f) => f.id === p)?.name || p;
  const update = (action: string, id = "") =>
    control<Schedule[]>(active, action, id).then(saved);
  useEffect(() => {
    if (!active || !native) return;
    task(update("list"));
    const off = listen("sync-changed", () => {
      if (get().active === active) task(update("list"));
    });
    return () => {
      off.then((unsub) => unsub());
    };
  }, [active]);
  async function review(id: string) {
    const p = await control<Pair>(active, "review", id);
    folder(p.source);
    direction(p.mode);
    dest(p.parent);
    only(p.include);
    skip(p.exclude);
    cap(p.maximum);
    inspect(id);
    show(undefined);
    await compare(undefined, p);
  }
  async function schedule() {
    if (!diff) return;
    saved(
      await control<Schedule[]>(active, "schedule", "", {
        pair,
        minutes,
        digest: diff.digest,
      }),
    );
    show(undefined);
    toast("Sync enabled. Rivlea will check for stable files before copying.");
  }
  async function compare(preview?: string, selection = pair) {
    if (active !== get().active) throw Error("Select the original account.");
    const result = await call<Diff>("reconcile", {
      pair: selection,
      uid: active,
      preview,
    });
    if (!preview) {
      show(result);
      choose("All");
    } else {
      show(undefined);
      toast(
        result.count
          ? result.count +
              (result.count === 1 ? " transfer queued" : " transfers queued")
          : "Baseline saved",
      );
    }
  }
  return (
    <div className="workspace bench scroll">
      <div className="row between flex-wrap">
        <h1>Folder Sync</h1>
        <button onClick={() => go("Automations")}>Scheduled uploads</button>
      </div>
      <p className="intro">
        Compare one folder level by checksum. Apply copies missing files only.
        Changed files, potential deletions, duplicates and subfolders stay
        untouched.
      </p>
      {plans.length > 0 && (
        <section className="pairList">
          <div className="row between">
            <h2>Saved pairs</h2>
            <button className="subtle" onClick={() => go("Activity")}>
              View activity
            </button>
          </div>
          {plans.map((p) => (
            <article className="savedPair" key={p.id}>
              <div className="row between flex-wrap">
                <b className="truncate" title={p.pair.source}>
                  {p.pair.source}
                </b>
                <span className={p.enabled ? "success" : ""}>
                  {p.enabled ? "Active" : "Paused"}
                </span>
              </div>
              <small className="truncate">
                {directionLabel(p.pair.mode)} · {label(p.pair.parent)} · Every{" "}
                {interval(p.minutes)}
              </small>
              <p>{p.summary}</p>
              <small>
                Last check{" "}
                {p.last ? new Date(p.last).toLocaleString() : "pending"}
                {p.enabled
                  ? " · Next " +
                    (p.next <= Date.now()
                      ? "due now"
                      : new Date(p.next).toLocaleString())
                  : ""}
              </small>
              <div className="row flex-wrap">
                <button disabled={busy} onClick={() => run(() => review(p.id))}>
                  Review
                </button>
                {p.enabled && (
                  <button
                    disabled={busy}
                    onClick={() => run(() => update("now", p.id))}
                  >
                    Check now
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    p.enabled
                      ? run(() => update("pause", p.id))
                      : ask(
                          "Resume scheduled copies?",
                          p.pair.source +
                            " · " +
                            directionLabel(p.pair.mode) +
                            " · " +
                            label(p.pair.parent) +
                            ". Future files matching the pair’s filters can be copied automatically.",
                          () => update("resume", p.id),
                        )
                  }
                >
                  {p.enabled ? "Pause" : "Resume"}
                </button>
                <button
                  disabled={busy}
                  className="subtle"
                  onClick={() =>
                    ask(
                      "Remove sync schedule?",
                      "Stops future checks for this pair. Files, baseline and transfers already queued stay in place.",
                      () => update("remove", p.id),
                    )
                  }
                >
                  Remove
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
      <h2>{reviewing ? "Review pair" : "Compare folders"}</h2>
      <div
        className="well stack"
        onChange={() => {
          show(undefined);
          inspect("");
        }}
      >
        <div className="row">
          <button
            disabled={busy}
            onClick={() =>
              task(
                run(async () => {
                  const [p] = await call<string[]>("pick", { kind: "folder" });
                  if (p) {
                    folder(p);
                    inspect("");
                    show(undefined);
                  }
                }),
              )
            }
          >
            <FolderOpen />
            Browse
          </button>
          <span className="truncate" title={source}>
            {source || "Select a local folder"}
          </span>
        </div>
        {account ? (
          <div className="row flex-wrap">
            <select
              aria-label="Drive folder"
              disabled={busy}
              value={parent}
              onChange={(e) => {
                dest(e.target.value);
                show(undefined);
              }}
            >
              {!folders.some((f) => f.id === parent) && (
                <option value={parent}>{parent}</option>
              )}
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <span className="truncate">
              {account.email}
              {!account.full ? " · Limited Drive visibility" : ""}
            </span>
          </div>
        ) : (
          <button onClick={() => modal("account")}>Connect Drive</button>
        )}
        <div className="row flex-wrap">
          <select
            aria-label="Direction"
            value={mode}
            disabled={busy}
            onChange={(e) => {
              direction(e.target.value);
              show(undefined);
            }}
          >
            <option value="both">Add missing files both ways</option>
            <option value="upload">Upload missing files</option>
            <option value="download">Download missing files</option>
          </select>
          <button
            className="primary"
            disabled={busy || !active || !source}
            onClick={() => task(run(() => compare()))}
          >
            <ArrowRightLeft />
            {busy ? "Comparing…" : "Preview changes"}
          </button>
        </div>
        <details>
          <summary>Filter by file type or size</summary>
          <div className="pairFilters">
            <label>
              Only extensions
              <input
                disabled={busy}
                value={include}
                placeholder="jpg, png, pdf"
                onChange={(e) => only(e.target.value)}
              />
            </label>
            <label>
              Skip extensions
              <input
                disabled={busy}
                value={exclude}
                placeholder="bak, zip"
                onChange={(e) => skip(e.target.value)}
              />
            </label>
            <label>
              Max MiB · 0 for any size
              <input
                type="number"
                disabled={busy}
                min={0}
                max={1048576}
                value={maximum}
                onChange={(e) =>
                  cap(
                    Math.min(
                      1048576,
                      Math.max(0, Math.floor(+e.target.value) || 0),
                    ),
                  )
                }
              />
            </label>
          </div>
        </details>
        <small>
          Pin a Drive folder to use it here. Choose a dedicated folder without
          sensitive files. A limited account may miss existing Drive files with
          the same name.
        </small>
      </div>
      {error && <p className="error">{error}</p>}
      {diff && (
        <>
          <div className="row between flex-wrap">
            <select
              aria-label="Show changes"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              {["All", ...new Set(diff.rows.map((r) => r.action))].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button
              disabled={busy || diff.count > 250}
              onClick={() =>
                ask(
                  "Apply reviewed comparison?",
                  diff.count +
                    (diff.count === 1 ? " new copy. " : " new copies. ") +
                    "Drive uploads inherit destination access. Downloads stay local. Saves a baseline for matched files. Existing files are kept.",
                  () => compare(diff.digest),
                )
              }
            >
              {diff.count
                ? "Queue " +
                  diff.count +
                  (diff.count === 1 ? " copy" : " copies")
                : "Save matches"}
            </button>
          </div>
          {!reviewing && (
            <div className="well stack pairSchedule">
              <b>Automatic copies</b>
              <small>
                Checks for new files while Rivlea is running with this account
                active. Two stable scans are required. Conflicting changes,
                possible deletions and large batches pause the schedule. Uploads
                inherit folder access.
              </small>
              <div className="row flex-wrap">
                <select
                  aria-label="Check interval"
                  value={minutes}
                  onChange={(e) => every(Number(e.target.value))}
                >
                  {[1, 5, 15, 30, 60, 360, 1440].map((m) => (
                    <option key={m} value={m}>
                      Every {interval(m)}
                    </option>
                  ))}
                </select>
                <button
                  className="primary"
                  disabled={busy || diff.count > 250}
                  onClick={() =>
                    ask(
                      "Enable automatic copies?",
                      account?.email +
                        " · " +
                        label(parent) +
                        " · " +
                        source +
                        " · " +
                        directionLabel(mode) +
                        " every " +
                        interval(minutes) +
                        ". Applies to existing and future matching files. No deletions. A shared Drive folder can expose uploads to other people.",
                      schedule,
                    )
                  }
                >
                  Enable schedule
                </button>
              </div>
            </div>
          )}
          {!diff.rows.length && (
            <p className="intro">Both folders are empty.</p>
          )}
          {diff.count > 250 && (
            <p>Compare a smaller folder with up to 250 new files.</p>
          )}
          {diff.rows
            .filter((r) => filter === "All" || filter === r.action)
            .map((r) => {
              const I =
                r.action === "Upload"
                  ? Upload
                  : r.action === "Download"
                    ? Download
                    : r.action === "Matched"
                      ? Check
                      : AlertCircle;
              return (
                <div className="logRow" key={r.name}>
                  <I size={15} />
                  <b className="truncate flex-1">{r.name}</b>
                  <span>{r.action}</span>
                </div>
              );
            })}
        </>
      )}
    </div>
  );
}
