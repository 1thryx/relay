import { listen } from "@tauri-apps/api/event";
import { useState, useEffect } from "react";
import {
  FolderOpen,
  ArrowRightLeft,
  Upload,
  Download,
  Check,
  AlertCircle,
  FolderTree,
  Archive,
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
  rows: {
    name: string;
    action: string;
    choices: string[];
    newFolder: boolean;
    missingFolder: boolean;
    target?: string;
  }[];
};
type Pair = {
  source: string;
  parent: string;
  mode: string;
  include: string;
  exclude: string;
  maximum: number;
  recursive: boolean;
  omit: string;
  contains: string;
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
  mode === "backup"
    ? "Versioned backup"
    : mode === "upload"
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
    [picks, resolve] = useState<Record<string, string>>({}),
    [query, search] = useState(""),
    [limit, more] = useState(120),
    [recursive, deep] = useState(false),
    [omit, excludeDirs] = useState(""),
    [contains, pattern] = useState(""),
    [filter, choose] = useState("All");
  const folders = targets(local.destination, local.pins);
  const account = accounts.find((a) => a.id === active);

  const [plans, saved] = useState<Schedule[]>([]),
    [include, only] = useState(""),
    [exclude, skip] = useState(""),
    [maximum, cap] = useState(0),
    [minutes, every] = useState(15),
    [reviewing, inspect] = useState("");
  const pair = {
    source,
    parent,
    mode,
    include,
    exclude,
    maximum,
    recursive,
    omit,
    contains,
  };
  const selected = Object.keys(picks).length,
    foldersToRestore = new Set(
      Object.entries(picks)
        .filter(([, v]) => v === "local")
        .flatMap(([name]) => {
          const parts = name.split("/");
          return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
        }),
    ),
    planned =
      (diff?.count ?? 0) +
      selected +
      (diff?.rows.filter(
        (r) => r.missingFolder && !r.newFolder && foldersToRestore.has(r.name),
      ).length ?? 0);
  const blocked = diff?.rows.some((r) =>
    [
      "Conflict",
      "Drive changed",
      "Local changed",
      "Possible deletion",
      "Name collision",
    ].includes(r.action),
  );
  const rows =
    diff?.rows.filter(
      (r) =>
        (filter === "All" || filter === r.action) &&
        r.name.toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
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
    deep(p.recursive);
    excludeDirs(p.omit);
    pattern(p.contains);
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
      resolutions: preview ? picks : {},
    });
    if (!preview) {
      show(result);
      resolve({});
      search("");
      more(120);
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
        Compare by checksum before copying. Review changes on either side or
        keep a separate backup of every version. Files are never automatically
        deleted.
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
                {directionLabel(p.pair.mode)}
                {p.pair.recursive ? " · Includes subfolders" : ""} ·{" "}
                {label(p.pair.parent)} · Every {interval(p.minutes)}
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
            <option value="backup">Back up changed versions</option>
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
        <label className="row syncRecursive">
          <input
            type="checkbox"
            checked={recursive}
            disabled={busy}
            onChange={(e) => deep(e.target.checked)}
          />
          Include subfolders
        </label>
        {mode === "backup" && (
          <small>
            Each distinct version gets a checksum in its Drive filename. No old
            backups are removed. Choose a separate backup folder.
          </small>
        )}
        <details>
          <summary>File and folder filters</summary>
          <div className="pairFilters">
            <label>
              Filename contains
              <input
                value={contains}
                maxLength={128}
                disabled={busy}
                placeholder="Invoice"
                onChange={(e) => pattern(e.target.value)}
              />
            </label>
            {recursive && (
              <label>
                Skip folders
                <input
                  value={omit}
                  maxLength={128}
                  disabled={busy}
                  placeholder="Drafts, Cache"
                  onChange={(e) => excludeDirs(e.target.value)}
                />
              </label>
            )}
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
            <input
              aria-label="Filter paths"
              placeholder="Filter paths"
              type="search"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                more(120);
              }}
            />
            <select
              aria-label="Show changes"
              value={filter}
              onChange={(e) => {
                choose(e.target.value);
                more(120);
              }}
            >
              {["All", ...new Set(diff.rows.map((r) => r.action))].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button
              disabled={busy || planned > 250}
              className="primary"
              onClick={() =>
                ask(
                  "Apply reviewed comparison?",
                  planned +
                    " items. " +
                    (selected
                      ? "Use local updates the existing Drive file and keeps its sharing settings. Use Drive saves the original in .rivlea-versions. Keep both puts your original beside the download. "
                      : "") +
                    "New uploads inherit folder access. Unresolved changes stay untouched.",
                  () => compare(diff.digest),
                )
              }
            >
              {planned
                ? "Queue " + planned + (planned === 1 ? " item" : " items")
                : "Save matches"}
            </button>
          </div>
          {blocked && (
            <div className="well stack pairSchedule">
              <b>
                {selected
                  ? selected + " decisions ready"
                  : "Review differences"}
              </b>
              <small>
                Use local updates the existing Drive revision. Use Drive saves
                the original in .rivlea-versions. Keep both places your original
                alongside the download. A later upload can include that copy.
                Possible deletions can only be restored. Resolve differences
                before scheduling.
              </small>
              {selected > 0 && (
                <button disabled={busy} onClick={() => resolve({})}>
                  Clear choices
                </button>
              )}
            </div>
          )}
          {!blocked && !reviewing && (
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
                        (recursive ? " including subfolders" : "") +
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
          {planned > 250 && (
            <p>Narrow the comparison to 250 items including new folders.</p>
          )}
          <small>
            {rows.length} of {diff.rows.length} entries
          </small>
          {rows.slice(0, limit).map((r) => {
            const I =
              r.action === "Folder"
                ? FolderTree
                : r.action === "Backup"
                  ? Archive
                  : r.action === "Upload"
                    ? Upload
                    : r.action === "Download"
                      ? Download
                      : ["Matched", "Backed up"].includes(r.action)
                        ? Check
                        : AlertCircle;
            return (
              <div className="logRow syncChange" key={r.name}>
                <I size={15} />
                <div className="stack">
                  <b>{r.name}</b>
                  {r.target && <small>Save as {r.target}</small>}
                </div>
                <span>
                  {r.newFolder ||
                  (r.missingFolder && foldersToRestore.has(r.name))
                    ? "Create folder"
                    : r.action}
                </span>
                {!!r.choices?.length && (
                  <select
                    disabled={busy}
                    aria-label={"Resolve " + r.name}
                    value={
                      Object.prototype.hasOwnProperty.call(picks, r.name)
                        ? picks[r.name]
                        : ""
                    }
                    onChange={(e) => {
                      const next = { ...picks, [r.name]: e.target.value };
                      if (!e.target.value) delete next[r.name];
                      resolve(next);
                    }}
                  >
                    <option value="">Skip</option>
                    {r.choices.map((k) => (
                      <option key={k} value={k}>
                        {k === "both"
                          ? "Keep both"
                          : r.action === "Possible deletion"
                            ? k === "local"
                              ? "Restore on Drive"
                              : "Restore locally"
                            : k === "local"
                              ? "Use local"
                              : "Use Drive"}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
          {rows.length > limit && (
            <button onClick={() => more(limit + 120)}>Show more</button>
          )}
        </>
      )}
    </div>
  );
}
