import { useEffect, useState, useMemo } from "react";
import {
  FolderOpen,
  Ellipsis,
  Layers2,
  RefreshCw,
  Search,
  Link2,
  Download,
  Bookmark,
  Brain,
  ScanSearch,
  FileText,
  Trash2,
} from "lucide-react";
import { type Hit, searchFilter } from "./query";
import {
  useApp,
  set,
  drive,
  modal,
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
  meta?: {
    count: number;
    at: number;
    content: boolean;
    semantic?: boolean;
    visual?: boolean;
    skipped?: number;
    reused?: number;
  };
};
export type Scan = {
  at: number;
  files: Hit[];
  partial: boolean;
  cached: boolean;
  incremental?: boolean;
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
    [semantic, semantics] = useState(false),
    [visual, photos] = useState(false),
    [mode, chooseMode] = useState("exact"),
    [draft, typeQuery] = useState(""),
    [thinking, think] = useState(false),
    [localError, issue] = useState(""),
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
              (r.partial ? " · partial" : "") +
              (r.incremental ? " · changes applied" : ""),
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
    issue("");
    const ranked = mode !== "exact" && !!phrase.trim();
    think(ranked);
    const id = setTimeout(
      () =>
        task(
          local(ranked ? mode : "list", phrase)
            .then((v) => {
              if (ok) index(v);
            })
            .catch((e) => {
              if (ok) issue(String(e));
            })
            .finally(() => {
              if (ok) think(false);
            }),
        ),
      ranked ? 0 : 240,
    );
    return () => {
      clearTimeout(id);
      ok = false;
    };
  }, [phrase, mode]);
  async function choose() {
    const [path] = await call<string[]>("pick", { kind: "folder" });
    if (!path) return;
    ask(
      "Index this folder?",
      path +
        " · Replaces your local index. " +
        (text
          ? "Stores readable text, including extracts from Office and PDF files."
          : "Stores names, paths and metadata only.") +
        (semantic
          ? " MiniLM stores vectors from filenames and any indexed text."
          : "") +
        (visual
          ? " CLIP reads supported images and stores image vectors."
          : "") +
        " The index is shared across accounts on this PC. Nothing uploads.",
      async () => {
        await call("local_index", {
          action: "index",
          path,
          content: text,
          semantic,
          visual,
        });
        chooseMode("exact");
        typeQuery("");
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
        hits:
          thinking || localError
            ? []
            : [...idx.files, ...(phrase.trim() ? [] : data)].filter(test),
        error: "",
      };
    } catch (e) {
      return { hits: [], error: String(e) };
    }
  }, [q, idx, phrase, data, user.tags, active, accounts, thinking, localError]);
  const [expanded, expand] = useState("");
  async function onItem(
    f: Hit,
    action: "move" | "tags" | "rename" | "organize" | "share" | "star",
  ) {
    if (f.path || f.owner !== get().active) return;
    const item = await drive({ op: "get", file: f.id });
    if (
      get().modal ||
      get().active !== f.owner ||
      get().page !== "Global Search"
    )
      return;
    if (item.trashed)
      throw Error(
        "This item is in Trash. Refresh Drive to update search results.",
      );
    if (action === "star") {
      await drive({ op: "star", file: item.id, value: !item.starred });
      update((v) =>
        v.map((x) =>
          x.owner === f.owner && x.id === item.id
            ? { ...x, starred: !item.starred }
            : x,
        ),
      );
      toast(item.starred ? "Removed from favorites" : "Added to favorites");
    } else {
      set({ selected: [item] });
      modal(action);
    }
    expand("");
  }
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
          <div className="indexChoices">
            <label>
              <FileText />
              Extract document text
              <Toggle label="Index text content" on={text} change={enable} />
            </label>
            <label>
              <Brain />
              Search by meaning
              <Toggle
                label="Search by meaning"
                on={semantic}
                change={semantics}
              />
            </label>
            <label>
              <ScanSearch />
              Describe images
              <Toggle label="Describe images" on={visual} change={photos} />
            </label>
          </div>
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
                    chooseMode("exact");
                    typeQuery("");
                    issue("");
                    match("");
                  },
                )
              }
            />
          )}
        </div>
        <small>
          Select the same folder with the same options to reuse unchanged
          entries. Text includes small text files, Markdown and source code.
          PDF, DOCX, PPTX and XLSX extracts require local tools. For semantic
          and image search install the AI pack and choose up to 1,500 files.
          Hidden files, shortcuts and common credential names are excluded.
        </small>
      </details>
      {idx.meta && (
        <small>
          {idx.meta.reused ?? 0} reused · {idx.meta.skipped ?? 0} incomplete
          extracts{idx.meta.content ? " · Text" : ""}
          {idx.meta.semantic ? " · Meaning" : ""}
          {idx.meta.visual ? " · Photos" : ""}
        </small>
      )}
      {(idx.meta?.content || idx.meta?.semantic || idx.meta?.visual) && (
        <div className="semanticTools">
          <form
            className="row flex-wrap"
            onSubmit={(e) => {
              e.preventDefault();
              match(draft.trim());
              more(80);
            }}
          >
            <select
              aria-label="Local search type"
              value={mode}
              disabled={thinking}
              onChange={(e) => {
                chooseMode(e.target.value);
                match("");
                typeQuery("");
                more(80);
              }}
            >
              <option value="exact">
                {idx.meta.content ? "Exact phrase" : "Metadata only"}
              </option>
              {idx.meta.semantic && <option value="meaning">By meaning</option>}
              {idx.meta.visual && (
                <option value="image">Describe a photo</option>
              )}
            </select>
            {(idx.meta.content || mode !== "exact") && (
              <input
                aria-label="Search the local index"
                type="search"
                maxLength={128}
                placeholder={
                  mode === "image"
                    ? "A red car beside the ocean"
                    : mode === "meaning"
                      ? "Holiday planning and travel"
                      : "Text phrase · local index only"
                }
                className="min-w-0 flex-1"
                value={draft}
                onChange={(e) => {
                  typeQuery(e.target.value);
                  if (mode === "exact" || !e.target.value) {
                    match(e.target.value);
                    more(80);
                  }
                }}
              />
            )}{" "}
            {mode !== "exact" && (
              <button className="primary" disabled={thinking || !draft.trim()}>
                <Search />
                {thinking ? "Searching…" : "Search locally"}
              </button>
            )}
            {!!phrase && (
              <button
                disabled={thinking}
                onClick={() => {
                  typeQuery("");
                  match("");
                }}
              >
                Clear
              </button>
            )}
          </form>
          {mode !== "exact" && (
            <small>
              Runs offline.{" "}
              {phrase
                ? "Ranking by similarity to “" +
                  phrase +
                  "”. Results may be unrelated."
                : "Enter a description to rank local files."}
            </small>
          )}
          {localError && <p className="error">{localError}</p>}
        </div>
      )}
      {state && <p className="intro">{state}</p>}
      {(err || rows.error) && <p className="error">{err || rows.error}</p>}
      <b>
        {rows.hits.length} {rows.hits.length === 1 ? "result" : "results"}
      </b>
      <div className="logRows">
        {rows.hits.slice(0, limit).map((f) => (
          <div key={f.owner + "/" + f.id}>
            <div className="logRow">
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
              {"similarity" in f && typeof f.similarity === "number" && (
                <small title="Similarity score">
                  {f.similarity.toFixed(2)}
                </small>
              )}
              <span>{bytes(f.size)}</span>
              {f.path ? (
                <IconButton
                  icon={Layers2}
                  title="Collect on shelf"
                  click={() =>
                    task(
                      local("collect", f.id).then(() =>
                        toast("Added to shelf"),
                      ),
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
                  {active === f.owner && (
                    <IconButton
                      icon={Ellipsis}
                      title="More file actions"
                      click={() =>
                        expand(
                          expanded === f.owner + "/" + f.id
                            ? ""
                            : f.owner + "/" + f.id,
                        )
                      }
                    />
                  )}
                </>
              )}
            </div>
            {!f.path &&
              f.owner === active &&
              expanded === f.owner + "/" + f.id && (
                <div className="row flex-wrap hitActions">
                  {(
                    [
                      ["share", "Manage sharing"],
                      ["rename", "Rename"],
                      ["move", "Move"],
                      ["star", f.starred ? "Unstar" : "Add to favorites"],
                      ["tags", "Tags"],
                      ["organize", "Add to collection"],
                    ] as const
                  ).map(([op, label]) => (
                    <button key={op} onClick={() => task(onItem(f, op))}>
                      {label}
                    </button>
                  ))}
                </div>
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
