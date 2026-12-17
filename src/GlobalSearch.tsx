import { useEffect, useState, useMemo } from "react";
import {
  FolderOpen,
  Layers2,
  RefreshCw,
  Search,
  Link2,
  Download,
  Bookmark,
  Trash2,
} from "lucide-react";
import { type Hit, searchFilter } from "./query";
import {
  useApp,
  task,
  call,
  native,
  get,
  ask,
  toast,
  openFile,
  download,
  web,
  copyLinks,
  bytes,
  date,
  workspace,
  isFolder,
  pref,
} from "./store";
import { IconButton, Toggle, FileIcon } from "./ui";
type Index = {
  files: Hit[];
  meta?: { count: number; at: number; content: boolean };
};
export type Scan = {
  at: number;
  files: Hit[];
  partial: boolean;
  cached: boolean;
  usage: { day: string; used: number; capacity?: number }[];
};
const local = (action: string, value = "") =>
  call<Index>("local_index", { action, value });
export default function GlobalSearch() {
  const { active, accounts, local: user, settings } = useApp();
  const [q, query] = useState(""),
    [phrase, match] = useState(""),
    [data, update] = useState<Hit[]>([]),
    [text, enable] = useState(false),
    [idx, index] = useState<Index>({ files: [] }),
    [state, report] = useState(""),
    [err, warn] = useState(""),
    [busy, wait] = useState(false),
    [limit, more] = useState(80),
    [rev, reload] = useState(0);
  const scope = accounts.map((a) => a.id).join("/");
  useEffect(() => {
    if (!native) return;
    let ok = true;
    async function load() {
      wait(true);
      warn("");
      update([]);
      const summary: string[] = [];
      for (const a of accounts) {
        if (!ok || get().active !== active) return;
        report("Reading " + a.email);
        try {
          const r = await call<Scan>("catalog", {
            owner: a.id,
            refresh: rev > 0,
          });
          if (ok) update((v) => [...v, ...r.files]);
          summary.push(
            (a.alias || a.name) +
              " · " +
              new Date(r.at).toLocaleString() +
              (!a.full ? " · limited access" : "") +
              (r.partial ? " · partial" : ""),
          );
        } catch (e) {
          if (!ok) return;
          summary.push(a.name + " unavailable");
          warn(String(e));
        }
      }
      if (ok) {
        report(summary.join("  /  "));
        wait(false);
      }
    }
    task(load());
    return () => {
      ok = false;
    };
  }, [scope, rev, active]);
  useEffect(() => {
    if (!native) return;
    let ok = true;
    const id = setTimeout(
      () =>
        task(
          local("list", phrase).then((v) => {
            if (ok) index(v);
          }),
        ),
      240,
    );
    return () => {
      clearTimeout(id);
      ok = false;
    };
  }, [phrase]);
  async function choose() {
    const [path] = await call<string[]>("pick", { kind: "folder" });
    if (!path) return;
    ask(
      "Index this folder?",
      path +
        " · Replaces your local index. " +
        (text
          ? "Stores readable plain text from supported files up to 256 KiB in the local database."
          : "Stores names, paths and metadata only.") +
        " Nothing uploads.",
      async () => {
        await call("local_index", { action: "index", path, content: text });
        match("");
        index(await local("list"));
        toast("Local index ready");
      },
    );
  }
  const names = Object.fromEntries(
    accounts.map((a) => [a.id, a.email + " " + a.name + " " + (a.alias || "")]),
  );
  const rows = useMemo(() => {
    try {
      const test = searchFilter(
        q,
        names,
        Object.fromEntries(
          Object.entries(user.tags).map(([id, v]) => [active + "/" + id, v]),
        ),
      );
      return {
        hits: [...idx.files, ...(phrase.trim() ? [] : data)].filter(test),
        error: "",
      };
    } catch (e) {
      return { hits: [], error: String(e) };
    }
  }, [q, idx, phrase, data, user.tags, active, accounts]);
  const saved = settings.savedQueries.includes(q.trim());
  function open(f: Hit) {
    if (f.path) task(local("reveal", f.id));
    else if (f.owner === active) openFile(f);
    else if (f.webViewLink) web(f.webViewLink);
  }
  return (
    <div className="workspace bench scroll">
      <div className="row between flex-wrap">
        <h1>Global Search</h1>
        <button disabled={busy || !active} onClick={() => reload((r) => r + 1)}>
          <RefreshCw />
          Refresh Drive
        </button>
      </div>
      <p className="intro">
        Owned Drive files visible to Rivlea and one local folder. Refresh after
        changes.
      </p>
      <div className="row">
        <Search size={18} />
        <input
          autoFocus
          type="search"
          aria-label="Search across accounts"
          className="flex-1 min-w-0"
          placeholder="name:invoice type:pdf size:>1MB"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            more(80);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && rows.hits[0]) open(rows.hits[0]);
          }}
        />
        <IconButton
          title={saved ? "Forget query" : "Save query"}
          icon={Bookmark}
          active={saved}
          disabled={!q.trim()}
          click={() =>
            pref({
              savedQueries: saved
                ? settings.savedQueries.filter((x) => x !== q.trim())
                : [q.trim(), ...settings.savedQueries].slice(0, 20),
            })
          }
        />
      </div>
      <div className="row flex-wrap queryHints">
        {[
          ...settings.savedQueries,
          ...[
            "type:pdf",
            "modified:today",
            "size:>100MB",
            "shared:true",
            "provider:local",
          ],
        ].map((v, i) => (
          <button
            key={i}
            onClick={() => {
              query(v);
              more(80);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      <details className="indexPanel">
        <summary>
          Local folder ·{" "}
          {idx.meta
            ? idx.meta.count +
              (idx.meta.count === 1
                ? " file indexed on "
                : " files indexed on ") +
              new Date(idx.meta.at).toLocaleString()
            : "Indexing off"}
        </summary>
        <div className="row flex-wrap">
          <Toggle label="Index text content" on={text} change={enable} />{" "}
          Include text, Markdown and source code
          <button onClick={() => task(choose())}>
            <FolderOpen />
            Choose folder
          </button>
          {idx.meta && (
            <IconButton
              title="Clear local index"
              icon={Trash2}
              click={() =>
                ask(
                  "Clear local index?",
                  "Removes the search index. Original files stay in place.",
                  async () => {
                    await local("clear");
                    index({ files: [] });
                    match("");
                  },
                )
              }
            />
          )}
        </div>
        <small>
          Re-select the folder to update. Hidden files, links and common
          credential files are excluded.
        </small>
      </details>
      {idx.meta?.content && (
        <input
          placeholder="Text phrase · local index only"
          maxLength={128}
          value={phrase}
          onChange={(e) => {
            match(e.target.value);
            more(80);
          }}
        />
      )}
      {state && <p className="intro">{state}</p>}
      {(err || rows.error) && <p className="error">{err || rows.error}</p>}
      <b>
        {rows.hits.length} {rows.hits.length === 1 ? "result" : "results"}
      </b>
      <div className="logRows">
        {rows.hits.slice(0, limit).map((f) => (
          <div className="logRow" key={f.owner + "/" + f.id}>
            <FileIcon f={f} />
            <button
              className="subtle min-w-0 flex-1"
              disabled={f.owner !== active && !f.path && !f.webViewLink}
              onClick={() => open(f)}
            >
              <div className="min-w-0 flex-1 text-left">
                <b className="truncate">{f.name}</b>
                <small className="truncate" title={f.path}>
                  {f.path || names[f.owner]} · {date(f.modifiedTime)}
                </small>
              </div>
            </button>
            <span>{bytes(f.size)}</span>
            {f.path ? (
              <IconButton
                icon={Layers2}
                title="Collect on shelf"
                click={() =>
                  task(
                    local("collect", f.id).then(() => toast("Added to shelf")),
                  )
                }
              />
            ) : (
              <>
                {f.webViewLink && (
                  <IconButton
                    icon={Link2}
                    title="Copy existing link"
                    click={() => copyLinks([f])}
                  />
                )}
                {active === f.owner && !workspace(f) && !isFolder(f) && (
                  <IconButton
                    icon={Download}
                    title="Download"
                    click={() => task(download(f))}
                  />
                )}
              </>
            )}
          </div>
        ))}
        {rows.hits.length > limit && (
          <button onClick={() => more(limit + 80)}>Show more</button>
        )}
      </div>
    </div>
  );
}
