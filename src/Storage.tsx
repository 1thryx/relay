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
  bins,
  hues,
  category,
  key,
  type Indexed,
} from "./storageModel";
const views = ["Largest", "Duplicates", "Inactive", "Folders"] as const;
export default function Storage() {
  const { active, accounts } = useApp();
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
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    if (!active || !native) return;
    async function build() {
      load(true);
      report(0);
      setItems([]);
      warn("");
      complete(false);
      let data = new Map<string, Indexed>(),
        truncated = false;
      for (const a of accounts.filter(
        (p) => scope === "all" || scope === p.id,
      )) {
        let cursor = "";
        const seen = new Set<string>();
        do {
          if (!live || active !== get().active) return;
          if (seen.has(cursor))
            throw Error("Drive repeated a page. Refresh to try again.");
          seen.add(cursor);
          const page: {
            files?: Indexed[];
            nextPageToken?: string;
            incompleteSearch?: boolean;
          } = await call("index_drive", { uid: active, owner: a.id, cursor });
          if (!live) return;
          for (const f of page.files || [])
            data.set(a.id + "/" + f.id, { ...f, owner: a.id });
          report(data.size);
          if (page.incompleteSearch) truncated = true;
          cursor = page.nextPageToken || "";
        } while (cursor);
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
    };
  }, [active, scope, attempt]);
  const stats = useMemo(() => analyze(items), [items]);
  const matches = (f: Indexed) =>
    f.name.toLowerCase().includes(q.toLowerCase()) &&
    (type < 0 || type === category(f));
  const rows = (
    view === "Duplicates"
      ? stats.duplicates.filter((group) => group.some(matches)).flat()
      : view === "Inactive"
        ? stats.old
        : view === "Folders"
          ? stats.folders
          : stats.files
  ).filter((f) => view === "Duplicates" || matches(f));
  const selected = accounts.filter((p) => p.id === scope || scope === "all");
  const email = (id: string) => accounts.find((p) => p.id === id)?.email;
  function switchView(v: (typeof views)[number]) {
    choose(v);
    more(80);
    select(-1);
  }
  function remove(f: Indexed) {
    const group = stats.duplicates.find((g) =>
      g.some((x) => key(x) === key(f)),
    );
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
        Owned files visible to Relay ·{" "}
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
                  <small>{stats.files.length.toLocaleString()} files</small>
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
                  <h2>{stats.old.length} files</h2>
                  <small>Over 90 days</small>
                </span>
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className="row between flex-wrap">
            <div className="tabs30">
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
            {view === "Duplicates"
              ? "Matching size and Drive MD5. Check links and owners before moving a copy to Trash."
              : view === "Inactive"
                ? "No view or modification recorded in 90 days. Some views may be unreported."
                : view === "Folders"
                  ? "Calculated from visible descendants. Parent totals include subfolders."
                  : type >= 0
                    ? bins[type] + " · Filter by type using the chart."
                    : "Sorted by file size."}{" "}
            · {rows.length} results
          </p>
          {rows.slice(0, limit).map((f, i) => {
            const same =
              view === "Duplicates"
                ? stats.duplicates.find((g) => g.some((x) => key(x) === key(f)))
                : undefined;
            return (
              <div key={key(f)}>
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
