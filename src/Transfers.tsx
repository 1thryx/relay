import { useState } from "react";
import { filterJobs, completedLinks } from "./features";
import {
  Layers2,
  Search,
  Share2,
  Play,
  Pause,
  X,
  RotateCw,
  Link2,
  FolderOpen,
  SquareArrowOutUpRight,
  ArrowRight,
  ArrowUpFromLine,
  ArrowDownToLine,
  History,
  Check,
  Folder,
  Clock3,
} from "lucide-react";
import {
  shareUpload,
  get,
  reload,
  ask,
  web,
  floating,
  bytes,
  cmd,
  date,
  go,
  task,
  set,
  toast,
  modal,
  useApp,
  running,
  type Job,
} from "./store";
import { FileIcon, IconButton, Empty } from "./ui";
function Transfer({ j }: { j: Job }) {
  const action = (name: string) => task(cmd(name, j.id)),
    active = running(j),
    done = j.state === "Completed",
    pct =
      j.state === "Processing" && j.percent > 0
        ? j.percent
        : j.size
          ? (100 * j.done) / j.size
          : 0;
  const eta =
    j.speed > 0 && j.size ? Math.ceil((j.size - j.done) / j.speed) : 0;
  return (
    <div className="job row" title={j.path || j.name}>
      <div className="tile">
        {j.kind === "link" || j.kind === "folder" ? (
          <Folder />
        ) : (
          <FileIcon f={j} />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="truncate font-medium">{j.name}</div>
        <div className="micro">
          {j.kind === "link"
            ? "Folder link"
            : j.kind === "folder"
              ? "Folder"
              : (j.original && j.original !== j.size
                  ? bytes(j.original) + " → "
                  : "") +
                (active ? bytes(j.done) + " / " : "") +
                bytes(j.size)}{" "}
          {j.estimate > 0 && active ? " · Est. " + bytes(j.estimate) : ""}
          {j.speed > 0 && active ? " · " + bytes(j.speed) + "/s" : ""}
          {eta > 0
            ? " · " + Math.floor(eta / 60) + "m " + (eta % 60) + "s left"
            : ""}
          {j.replacement ? " · New version" : ""}
          {j.startAt && !done && j.startAt > Date.now()
            ? " · " + new Date(j.startAt).toLocaleString()
            : ""}
          {done ? " · " + date(j.created) : ""}
        </div>
        {active && <progress value={pct} max={100} />}
        {j.error && <p className="error">{j.error}</p>}
      </div>
      <span
        className={
          "state row " +
          (done ? "success" : j.state === "Failed" ? "error" : "muted")
        }
      >
        {done && <Check size={14} />}
        {j.state === "Queued" && j.startAt && j.startAt > Date.now()
          ? "Scheduled"
          : j.state}
        {active && pct > 0 ? " " + Math.round(pct) + "%" : ""}
      </span>
      <div className="row tight">
        {done && j.remote && j.kind !== "download" && !floating && (
          <>
            {j.link && (
              <IconButton
                icon={SquareArrowOutUpRight}
                title="Open in Drive"
                click={() => web(j.link)}
              />
            )}
            <IconButton
              icon={Share2}
              title="Manage sharing"
              click={() => task(shareUpload(j))}
            />
          </>
        )}
        {j.link && (
          <IconButton
            icon={Link2}
            title="Copy link"
            click={() =>
              task(cmd("copy", j.link).then(() => toast("Link copied")))
            }
          />
        )}
        {active && (
          <IconButton
            icon={Pause}
            title="Pause"
            click={() => action("pause")}
          />
        )}
        {j.state === "Paused" && (
          <IconButton
            icon={Play}
            title="Resume"
            click={() => action("resume")}
          />
        )}
        {j.state === "Failed" && (
          <IconButton
            icon={RotateCw}
            title="Retry"
            click={() => action("retry")}
          />
        )}
        {!done && j.state !== "Cancelled" && (
          <IconButton
            icon={X}
            title="Cancel transfer"
            click={() => action("cancel")}
          />
        )}
        {done && j.kind === "download" && !floating && (
          <IconButton
            icon={Layers2}
            title="Add download to shelf"
            click={() =>
              task(
                cmd("collectDownload", j.id).then(() =>
                  toast("Added to shelf"),
                ),
              )
            }
          />
        )}
        {done && j.kind === "download" && (
          <>
            <IconButton
              icon={SquareArrowOutUpRight}
              title="Open file"
              click={() => action("open")}
            />
            <IconButton
              icon={FolderOpen}
              title="Show in Explorer"
              click={() => action("reveal")}
            />
          </>
        )}
      </div>
    </div>
  );
}
export function Recent({ compact = false }: { compact?: boolean }) {
  const jobs = useApp((s) => s.transfers);
  return (
    <div className={"recent " + (compact ? "mini" : "")}>
      {!compact && (
        <div className="row between">
          <h2>Recent transfers</h2>
          <button
            className="text"
            onClick={() => {
              set({ mode: "Uploads" });
              go("Uploads");
            }}
          >
            View all <ArrowRight size={14} />
          </button>
        </div>
      )}
      {jobs.length
        ? jobs
            .slice(0, compact ? 1 : 4)
            .map((j) => <Transfer j={j} key={j.id} />)
        : !compact && (
            <div className="empty-transfer">
              <div className="historyIcon">
                <History size={23} />
              </div>
              <div>
                <strong>No transfers yet</strong>
                <p>Uploads and downloads will appear here.</p>
              </div>
            </div>
          )}
    </div>
  );
}
export default function Transfers() {
  const { mode, transfers } = useApp();
  const all = transfers.filter((j) =>
    mode === "Downloads"
      ? j.kind === "download"
      : mode === "Uploads"
        ? j.kind !== "download"
        : true,
  );
  const [query, search] = useState(""),
    [status, filter] = useState("All"),
    [sort, order] = useState("Newest"),
    [busy, working] = useState(false);
  const matches = filterJobs(all, "All", query, status, sort);
  const [limit, more] = useState(60);
  const jobs = matches.slice(0, limit);
  const links = completedLinks(matches);
  const paused = matches.filter((j) => j.state === "Paused"),
    failed = matches.filter((j) => j.state === "Failed");
  async function changeState(action: string, targets: Job[]) {
    const owner = get().active;
    working(true);
    let changed = 0;
    try {
      for (const item of targets) {
        if (get().active !== owner || get().page !== "Uploads") break;
        const current = get().transfers.find((t) => t.id === item.id);
        if (
          !current ||
          (action === "pause"
            ? !running(current)
            : current.state !== item.state)
        )
          continue;
        try {
          await cmd(action, item.id);
          changed++;
        } catch {}
      }
      await reload();
      if (get().active === owner)
        toast(
          changed + " of " + targets.length + " transfer requests accepted",
          changed !== targets.length,
        );
    } finally {
      working(false);
    }
  }
  const active = matches.filter(running),
    total = active.reduce((n, j) => n + j.size, 0),
    done = active.reduce((n, j) => n + j.done, 0);
  return (
    <div className="workspace scroll transferPage">
      <div className="row between">
        <h1>Transfers</h1>
        <button className="primary" onClick={() => go("Quick Share")}>
          <ArrowUpFromLine />
          Quick Share
        </button>
      </div>
      <div className="tabs">
        {["Uploads", "Downloads", "All"].map((t) => (
          <button
            key={t}
            className={t === mode ? "selected" : ""}
            onClick={() => {
              set({ mode: t });
              more(60);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {all.length > 0 && (
        <div className="transferTools">
          <div className="row transferFilters">
            <div className="row fileSearch">
              <Search size={15} />
              <input
                aria-label="Find transfers"
                placeholder="Find transfers"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  more(60);
                }}
              />
              {query && (
                <IconButton
                  title="Clear search"
                  icon={X}
                  click={() => search("")}
                />
              )}
            </div>
            <select
              aria-label="Transfer status"
              value={status}
              onChange={(e) => {
                filter(e.target.value);
                more(60);
              }}
            >
              {[
                "All",
                "Active",
                "Paused",
                "Failed",
                "Completed",
                "Cancelled",
              ].map((v) => (
                <option value={v} key={v}>
                  {v === "All" ? "All statuses" : v}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort transfers"
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              {["Newest", "Oldest", "Largest", "Name"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </div>
          <div className="row transferActions">
            <span>
              {matches.length} {matches.length === 1 ? "transfer" : "transfers"}
            </span>
            {!!active.length && (
              <button
                disabled={busy}
                onClick={() => task(changeState("pause", active))}
              >
                <Pause />
                Pause {active.length}
              </button>
            )}
            {!!paused.length && (
              <button
                disabled={busy}
                onClick={() =>
                  ask(
                    "Resume " + paused.length + " transfers?",
                    "Resume the matching transfers with their original destinations and sharing settings.",
                    () => changeState("resume", paused),
                  )
                }
              >
                <Play />
                Resume {paused.length}
              </button>
            )}
            {!!failed.length && (
              <button
                disabled={busy}
                onClick={() =>
                  ask(
                    "Retry " + failed.length + " failed transfers?",
                    "Retry the matching transfers with their original destinations and sharing settings.",
                    () => changeState("retry", failed),
                  )
                }
              >
                <RotateCw />
                Retry {failed.length}
              </button>
            )}
            {!!links.length && (
              <button
                onClick={() =>
                  task(
                    cmd("copy", links.join("\r\n")).then(() =>
                      toast(
                        "Copied " +
                          links.length +
                          " " +
                          (links.length === 1 ? "link" : "links") +
                          ". Access stays the same.",
                      ),
                    ),
                  )
                }
              >
                <Link2 />
                Copy {links.length} {links.length === 1 ? "link" : "links"}
              </button>
            )}
          </div>
        </div>
      )}
      {active.length > 0 && (
        <div className="group">
          <div className="row between">
            <strong>{active.length} active</strong>
            <span>
              {bytes(done)} of {bytes(total)} ·{" "}
              {bytes(active.reduce((n, j) => n + j.speed, 0))}/s
            </span>
          </div>
          <progress max={total || 1} value={done} />
        </div>
      )}
      {jobs.map((j) => (
        <Transfer j={j} key={j.id} />
      ))}
      {limit < matches.length && (
        <button className="load" onClick={() => more(limit + 60)}>
          Show more transfers
        </button>
      )}
      {!!all.length && !matches.length && (
        <Empty
          icon={Search}
          title="No matching transfers"
          desc="Try a different name or status."
        >
          <button
            onClick={() => {
              search("");
              filter("All");
            }}
          >
            Clear filters
          </button>
        </Empty>
      )}
      {!all.length && (
        <Empty
          icon={mode === "Downloads" ? ArrowDownToLine : Clock3}
          title={
            "No " + (mode === "All" ? "transfers" : mode.toLowerCase()) + " yet"
          }
          desc="Track transfer progress, retry interrupted files, and find completed items here."
        >
          <button
            onClick={() =>
              go(mode === "Downloads" ? "My Drive" : "Quick Share")
            }
          >
            {mode === "Downloads" ? "Browse My Drive" : "Quick Share"}
          </button>
        </Empty>
      )}
    </div>
  );
}
