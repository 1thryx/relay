import { useState } from "react";
import {
  FolderOpen,
  ArrowRightLeft,
  Upload,
  Download,
  Check,
  AlertCircle,
} from "lucide-react";
import { call, task, ask, toast, get, go, useApp, modal } from "./store";
import { useBusy } from "./ui";
import { targets } from "./workspace";
type Diff = {
  digest: string;
  count: number;
  rows: { name: string; action: string }[];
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
  async function compare(preview?: string) {
    if (active !== get().active) throw Error("Select the original account.");
    const result = await call<Diff>("reconcile", {
      pair: { source, parent, mode },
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
      <div className="well stack">
        <div className="row">
          <button
            disabled={busy}
            onClick={() =>
              task(
                run(async () => {
                  const [p] = await call<string[]>("pick", { kind: "folder" });
                  if (p) {
                    folder(p);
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
