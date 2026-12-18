import { useState, useMemo, useEffect } from "react";
import {
  ChartPie,
  Copy,
  RefreshCw,
  ChevronRight,
  Clock3,
  Trash2,
  SquareArrowOutUpRight,
} from "lucide-react";
import {
  get,
  call,
  useApp,
  modal,
  task,
  bytes,
  account,
  drive,
  web,
  openFile,
  ask,
  refresh,
  toast,
  date,
  native,
} from "./store";
import { IconButton, FileIcon } from "./ui";
import {
  analyze,
  relatedFiles,
  bins,
  hues,
  category,
  key,
  type Indexed,
} from "./storageModel";
import type { Scan } from "./GlobalSearch";
import { ScanChart } from "./ScanChart";
import { listen } from "@tauri-apps/api/event";
const views = [
  "Largest",
  "Duplicates",
  "Possible copies",
  "Similar names",
  "Inactive",
  "Folders",
  "Empty folders",
  "Temporary",
  "Old archives",
] as const;
export default function Storage() {
  const { active, accounts, settings } = useApp();
  const [minimum, sizeLimit] = useState(settings.largeFileMiB);
  const [scope, setScope] = useState(active),
    [items, setItems] = useState<Indexed[]>([]),
    [busy, load] = useState(false),
    [done, complete] = useState(false),
    [error, warn] = useState(""),
    [q, query] = useState(""),
    [limit, more] = useState(80),
    [type, select] = useState(-1),
    [view, choose] = useState<(typeof views)[number]>("Largest"),
    [progress, report] = useState(0);
  const [scans, setScans] = useState<Record<string, Omit<Scan, "files">>>({});
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    if (!active || !native) return;
    let total = 0;
    const off = listen<{ owner: string; count: number }>(
      "scanning",
      ({ payload }) => {
        if (live && (scope === "all" || scope === payload.owner))
          report(total + payload.count);
      },
    );
    async function build() {
      load(true);
      report(0);
      setScans({});
      setItems([]);
      warn("");
      complete(false);
      let data = new Map<string, Indexed>(),
        truncated = false;
      for (const a of accounts.filter(
        (p) => scope === "all" || scope === p.id,
      )) {
        const { files, ...info } = await call<Scan>("catalog", {
          owner: a.id,
          refresh: attempt > 0,
        });
        if (!live) return;
        setScans((v) => ({ ...v, [a.id]: info }));
        for (const f of files) data.set(key(f), f);
        total = data.size;
        report(total);
        truncated ||= info.partial;
        setItems([...data.values()]);
        complete(true);
      }
      if (live) {
        setItems([...data.values()]);
        complete(true);
        if (truncated)
          warn("Drive returned partial results. Totals may be incomplete.");
      }
    }
    build()
      .catch((e) => {
        if (live) warn(String(e));
      })
      .finally(() => {
        if (live) load(false);
      });
    return () => {
      live = false;
      off.then((f) => f());
    };
  }, [active, scope, attempt]);
  const stats = useMemo(
    () => analyze(items, Date.now(), settings.inactiveDays),
    [items, settings.inactiveDays],
  );
  const related = useMemo(
    () =>
      view === "Possible copies" || view === "Similar names"
        ? relatedFiles(stats.files, view === "Possible copies")
        : [],
    [stats, view],
  );
  const groupSizes = useMemo(
    () => new Map(related.map((g) => [g[0], g.length])),
    [related],
  );
  const duplicatesByFile = useMemo(() => {
    const map = new Map<Indexed, Indexed[]>();
    for (const group of stats.duplicates)
      for (const file of group) map.set(file, group);
    return map;
  }, [stats]);
  const parents = useMemo(() => {
    const ids = new Set<string>();
    if (view === "Empty folders")
      for (const f of items)
        for (const id of f.parents || []) ids.add(f.owner + "/" + id);
    return ids;
  }, [items, view === "Empty folders"]);
  const rows = useMemo(() => {
    const needle = q.toLowerCase();
    const matches = (f: Indexed) =>
      (type < 0 || type === category(f)) &&
      (minimum <= 0 || stats.value(f) >= minimum * 1048576) &&
      (!needle || f.name.toLowerCase().includes(needle));
    return (
      view === "Similar names" || view === "Possible copies"
        ? related.filter((g) => g.some(matches)).flat()
        : view === "Temporary"
          ? stats.files.filter((f) =>
              /\.(tmp|bak|part|crdownload|partial)$/i.test(f.name),
            )
          : view === "Old archives"
            ? stats.old.filter((f) => category(f) === 4)
            : view === "Empty folders"
              ? stats.folders.filter((f) => !parents.has(key(f)))
              : view === "Duplicates"
                ? stats.duplicates.filter((group) => group.some(matches)).flat()
                : view === "Inactive"
                  ? stats.old
                  : view === "Folders"
                    ? stats.folders
                    : stats.files
    ).filter(
      (f) =>
        view === "Similar names" ||
        view === "Possible copies" ||
        view === "Duplicates" ||
        matches(f),
    );
  }, [q, type, view, stats, parents, related, minimum]);
  const selected = accounts.filter((p) => p.id === scope || scope === "all");
  const email = (id: string) => accounts.find((p) => p.id === id)?.email;
  function switchView(v: (typeof views)[number]) {
    choose(v);
    sizeLimit(v === "Largest" ? settings.largeFileMiB : 0);
    more(80);
    select(-1);
  }
  function remove(f: Indexed) {
    const group = duplicatesByFile.get(f);
    const other = group?.find((x) => key(x) !== key(f));
    if (!other) return;
    ask(
      "Move this copy to Trash?",
      f.name +
        " in " +
        email(f.owner) +
        " will move to Drive Trash. Its sharing link may stop working. The other match, " +
        other.name +
        " in " +
        email(other.owner) +
        ", will be kept.",
      async () => {
        if (get().active !== f.owner)
          throw Error("Switch to this account first.");
        const current = await drive<Indexed>({ op: "get", file: f.id });
        const duplicate = await call<Indexed>("index_drive", {
          uid: f.owner,
          owner: other.owner,
          file: other.id,
          cursor: "",
        });
        if (
          get().active !== f.owner ||
          current.trashed ||
          duplicate.trashed ||
          !current.md5Checksum ||
          current.md5Checksum !== duplicate.md5Checksum ||
          current.size !== duplicate.size ||
          current.id === duplicate.id
        )
          throw Error(
            "These files changed. Refresh Storage before removing a copy.",
          );
        await call("drive_action", {
          uid: f.owner,
          action: { op: "trash", file: f.id, value: true },
        });
        retry((n) => n + 1);
        setItems((list) => list.filter((row) => key(row) !== key(f)));
        refresh();
        toast("Moved one copy to Drive Trash");
      },
    );
  }
  let offset = 0;
  return (
    <div className="workspace scroll bench storage30">
      <div className="row between flex-wrap">
        <h1>Storage</h1>
        <div className="row min-w-0">
          <select
            aria-label="Account scope"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              switchView("Largest");
            }}
          >
            {accounts.map((a) => (
              <option value={a.id} key={a.id}>
                {a.email}
              </option>
            ))}
            {accounts.length > 1 && (
              <option value="all">All Google accounts</option>
            )}
          </select>
          <IconButton
            title="Refresh scan"
            icon={RefreshCw}
            disabled={busy}
            click={() => retry(attempt + 1)}
          />
        </div>
      </div>
      <p className="intro">
        Owned files visible to Rivlea ·{" "}
        {selected.some((p) => !p.full)
          ? "Limited Drive access · totals cover accessible files only"
          : "Total file sizes may differ from provider quota"}
      </p>
      {!active && (
        <article className="well">
          <div className="stepIcon purple">
            <ChartPie />
          </div>
          <h2>Connect a Drive account</h2>
          <p>Review storage, spot duplicates and find large folders.</p>
          <button className="primary" onClick={() => modal("account")}>
            Connect Drive
          </button>
        </article>
      )}
      {busy && (
        <div className="well">
          <p>Analyzing {progress.toLocaleString()} entries…</p>
          <progress />
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {done && (
        <>
          <p className="intro">
            Last scan ·{" "}
            {new Date(
              Math.min(...Object.values(scans).map((s) => s.at)),
            ).toLocaleString()}{" "}
            · Refresh to see recent changes.
          </p>
          <div className="summaryGrid">
            <div className="well usageChart">
              <div className="storageRing">
                <svg viewBox="0 0 120 120">
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    stroke="var(--line)"
                    strokeWidth="11"
                    fill="none"
                  />
                  {stats.typeSizes.map((size, i) => {
                    if (!size) return null;
                    const n = (size / stats.total) * 100;
                    const start = offset;
                    offset += n;
                    return (
                      <circle
                        key={i}
                        cx="60"
                        cy="60"
                        r="50"
                        strokeWidth={type === i ? 14 : 11}
                        transform="rotate(-90 60 60)"
                        pathLength="100"
                        stroke={hues[i]}
                        strokeDasharray={Math.max(0.02, n - 0.6) + " 100"}
                        strokeDashoffset={-start}
                        fill="none"
                        onClick={() => {
                          switchView("Largest");
                          select(i);
                        }}
                      >
                        <title>
                          {bins[i]} · {bytes(size)}
                        </title>
                      </circle>
                    );
                  })}
                </svg>
                <div>
                  <h2>{bytes(stats.total)}</h2>
                  <small>
                    {stats.files.length.toLocaleString()}{" "}
                    {stats.files.length === 1 ? "file" : "files"}
                  </small>
                </div>
              </div>
              <div className="legend">
                {bins.map((name, i) => (
                  <button
                    key={name}
                    disabled={!stats.typeSizes[i]}
                    onClick={() => {
                      switchView("Largest");
                      select(type === i ? -1 : i);
                    }}
                    aria-pressed={type === i}
                  >
                    <i style={{ background: hues[i] }} />
                    {name}
                    <span>{bytes(stats.typeSizes[i])}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="findings">
              <button onClick={() => switchView("Duplicates")}>
                <Copy />
                <span>
                  <small>Potential savings</small>
                  <h2>{bytes(stats.recover)}</h2>
                  <small>
                    {stats.duplicates.length} duplicate{" "}
                    {stats.duplicates.length === 1 ? "group" : "groups"}
                  </small>
                </span>
                <ChevronRight />
              </button>
              <button onClick={() => switchView("Inactive")}>
                <Clock3 />
                <span>
                  <small>No recent activity</small>
                  <h2>
                    {stats.old.length}{" "}
                    {stats.old.length === 1 ? "file" : "files"}
                  </h2>
                  <small>Over {settings.inactiveDays} days</small>
                </span>
                <ChevronRight />
              </button>
            </div>
          </div>
          <ScanChart
            files={stats.files}
            folders={stats.folders}
            value={stats.value}
            scans={scans}
          />
          <div className="row between flex-wrap">
            <div className="tabs30" style={{ flexWrap: "wrap" }}>
              {views.map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => switchView(v)}
                >
                  {v}
                </button>
              ))}
            </div>
            <label className="row">
              Minimum MiB
              <input
                type="number"
                min="0"
                max="1048576"
                value={minimum}
                style={{ width: 102 }}
                onChange={(e) => {
                  sizeLimit(
                    Math.min(1048576, Math.max(0, Math.floor(+e.target.value))),
                  );
                  more(80);
                }}
              />
            </label>
            <input
              type="search"
              aria-label="Filter storage"
              placeholder="Filter by file name"
              value={q}
              onChange={(e) => {
                query(e.target.value);
                more(80);
              }}
            />
          </div>
          <p className="intro">
            {view === "Similar names"
              ? "Names look related. Contents can differ."
              : view === "Possible copies"
                ? "Similar names, matching sizes and file types, with incomplete checksums. Review manually."
                : view === "Empty folders"
                  ? "No visible children in the current scan. Check Drive before deleting."
                  : view === "Temporary"
                    ? "Temporary extensions. Review contents first."
                    : view === "Old archives"
                      ? "Archives with no recorded activity in " +
                        settings.inactiveDays +
                        " days."
                      : view === "Duplicates"
                        ? "Matching size and Drive MD5. Check links and owners before moving a copy to Trash."
                        : view === "Inactive"
                          ? "No view or modification recorded in " +
                            settings.inactiveDays +
                            " days. Some views may be unreported."
                          : view === "Folders"
                            ? "Calculated from visible descendants. Parent totals include subfolders."
                            : type >= 0
                              ? bins[type] +
                                " · Filter by type using the chart."
                              : "Sorted by file size."}{" "}
            · {rows.length} {rows.length === 1 ? "result" : "results"}
          </p>
          {rows.slice(0, limit).map((f, i) => {
            const same =
              view === "Duplicates" ? duplicatesByFile.get(f) : undefined;
            return (
              <div key={key(f)}>
                {groupSizes.has(f) && (
                  <div className="dupHeading">
                    {groupSizes.get(f)} candidates · Compare contents manually
                  </div>
                )}
                {view === "Duplicates" && same?.[0] === f && (
                  <div className="dupHeading">
                    {same.length} matches ·{" "}
                    {bytes((same.length - 1) * stats.value(f))} in extra copies
                  </div>
                )}
                <div className="shelfRow row">
                  <button
                    className="subtle row flex-1 min-w-0"
                    onClick={() =>
                      f.owner === active
                        ? openFile(f)
                        : f.webViewLink && web(f.webViewLink)
                    }
                  >
                    <FileIcon f={f} />
                    <span className="min-w-0 flex-1 text-left">
                      <b className="truncate">{f.name}</b>
                      <small className="truncate">
                        {email(f.owner)} · {date(f.modifiedTime)}
                        {f.shared ? " · Shared" : ""}
                      </small>
                    </span>
                  </button>
                  <b>{bytes(stats.value(f))}</b>
                  {view === "Duplicates" && same && f.owner === active && (
                    <IconButton
                      icon={Trash2}
                      title="Review duplicate before moving to Trash"
                      click={() => remove(f)}
                    />
                  )}
                  {f.webViewLink && (
                    <IconButton
                      title="Open in Drive"
                      icon={SquareArrowOutUpRight}
                      click={() => web(f.webViewLink!)}
                    />
                  )}
                </div>
              </div>
            );
          })}
          {!rows.length && (
            <div className="well">
              <b>No matching files</b>
              <p>
                {q
                  ? "Try a different search term."
                  : "No matches in the current scope."}
              </p>
            </div>
          )}
          {rows.length > limit && (
            <button onClick={() => more(limit + 80)}>Show more</button>
          )}
        </>
      )}
    </div>
  );
}
