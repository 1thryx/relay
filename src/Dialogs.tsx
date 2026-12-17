import { lazy, Suspense, useEffect, useState } from "react";
import {
  Command,
  File,
  Upload,
  Folder,
  Search,
  Palette,
  ArrowRight,
  Link2,
  ChevronRight,
  UserRound,
  ArrowLeft,
  Plus,
  Trash2,
  Globe2,
  Share2,
  Check,
  ArrowUpRight,
} from "lucide-react";
import {
  jump,
  useApp,
  modal,
  set,
  get,
  account,
  call,
  cmd,
  task,
  drive,
  toast,
  pages,
  go,
  pick,
  copyLinks,
  requireUser,
  saveLocal,
  pref,
  root,
  upload,
  download,
  batch,
  refresh,
  openFile,
  web,
  reload,
  running,
  ask,
  floating,
  type Listing,
  type Access,
  type FileItem,
  type Perm,
  type Entry,
  type Modal,
} from "./store";
import { Accounts } from "./Accounts";
import { AccessForm, roles, label } from "./Quick";
import { Dialog, FileIcon, useBusy, IconButton, Waiting } from "./ui";
import { bindings } from "./shortcuts";
import { themes } from "./themes";
import { available, fuzzy, rememberCommand } from "./workModel";
import { icons } from "./Layout";
const BatchRename = lazy(() => import("./BatchRename"));
const LinkTools = lazy(() => import("./LinkTools"));
const Preview = lazy(() => import("./Preview"));
function PaletteDialog() {
  const { selected, accounts, active, local, transfers } = useApp();
  const recent = local.commands ?? [];
  const rank = (name: string) => {
    const i = recent.indexOf(name);
    return i === -1 ? 10 : i;
  };
  async function bulk(action: "pause" | "resume") {
    let changed = 0;
    for (const job of transfers) {
      if (get().active !== active) break;
      const current = get().transfers.find((t) => t.id === job.id);
      if (
        !current ||
        current.owner !== active ||
        (action === "resume"
          ? job.state !== "Paused" || current.state !== "Paused"
          : !running(current) || !running(job))
      )
        continue;
      try {
        await cmd(action, job.id);
        changed++;
      } catch {
        /* finished while the palette was open */
      }
    }
    await reload();
    toast(changed + " transfer requests accepted");
  }
  async function syncAll() {
    const request = (action: string, id = "") =>
      call<{ id: string; enabled: boolean }[]>("sync_pairs", {
        action,
        id,
        uid: active,
      });
    const pairs = (await request("list")).filter((p) => p.enabled);
    let count = 0;
    for (const pair of pairs) {
      if (get().active !== active) break;
      const current = await request("list");
      if (current.some((p) => p.id === pair.id && p.enabled)) {
        await request("now", pair.id);
        count++;
      }
    }
    toast(
      count ? count + " scheduled checks requested" : "No active sync pairs",
    );
  }
  const [q, query] = useState(""),
    [idx, index] = useState(0),
    [files, list] = useState<FileItem[]>([]);
  const { run, error } = useBusy();
  useEffect(() => {
    let alive = true;
    list([]);
    if (!active || !q.trim()) return;
    const timer = setTimeout(
      () =>
        run(async () => {
          const r = await drive<Listing>({
            op: "list",
            view: "My Drive",
            parent: "root",
            search: q,
            kind: "",
            sort: "name",
            desc: false,
            cursor: "",
            cached: false,
          });
          if (alive) list(r.files.slice(0, 8));
        }),
      320,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, active]);
  const items = [
    ...files.map((f) => ({
      name: f.name,
      icon: File,
      action: () => openFile(f),
    })),
    ...[
      ...get().local.pins.map((t) => ({
        name: "Open · " + t.at(-1)!.name,
        icon: Folder,
        action: () => jump(t),
      })),
      ...get().local.searches.map((q) => ({
        name: "Search · " + q,
        icon: Search,
        action: () => go("My Drive", q),
      })),
      ...pages
        .map((name, i) => ({
          name,
          icon: icons[i],
          action: () => go(name),
        }))
        .filter((item) => available(item.name)),
      {
        name: "Transfers · All",
        icon: ArrowRight,
        action: () => {
          set({ mode: "All" });
          go("Uploads");
        },
      },
      {
        name: "Record screen",
        icon: Command,
        action: () => {
          set({ launchTool: "record" });
          go("Capture");
        },
      },
      {
        name: "Screenshot and annotate",
        icon: Command,
        action: () => go("Capture"),
      },
      {
        name: "Convert shelf files",
        icon: Command,
        action: () => go("File Tools"),
      },
      {
        name: "Open floating uploader",
        icon: Upload,
        action: () => task(cmd("quick")),
      },
      ...(selected.length > 1
        ? [
            {
              name: "Bulk rename selection",
              icon: File,
              action: () => modal("batchRename"),
            },
          ]
        : []),
      ...(transfers.some(running)
        ? [
            {
              name: "Pause transfers",
              icon: Command,
              action: () => task(bulk("pause")),
            },
          ]
        : []),
      ...(transfers.some((t) => t.state === "Paused")
        ? [
            {
              name: "Resume transfers",
              icon: Command,
              action: () =>
                ask(
                  "Resume paused transfers?",
                  "Applies to this Drive account. Uploads use their original access settings.",
                  () => bulk("resume"),
                ),
            },
          ]
        : []),
      ...(active
        ? [
            {
              name: "Synchronize all active folders",
              icon: Command,
              action: () =>
                ask(
                  "Check all active schedules?",
                  "Runs stable scans for this account. Matching files can transfer automatically.",
                  syncAll,
                ),
            },
          ]
        : []),
      {
        name: "Search all Drive accounts",
        icon: Search,
        action: () => go("Global Search"),
      },
      {
        name: "Back up folders",
        icon: Folder,
        action: () => go("Folder Sync"),
      },
      { name: "Upload files", icon: Upload, action: () => task(pick()) },
      {
        name: "New folder",
        icon: Folder,
        action: () => {
          if (requireUser()) modal("folder");
        },
      },
      ...(selected.length
        ? [
            {
              name: "Copy links",
              icon: Link2,
              action: () => copyLinks(selected),
            },
          ]
        : []),
      {
        name: "Lock all vaults",
        icon: Command,
        action: () =>
          task(
            call("vault_action", { action: "lock", input: {} }).then(() =>
              toast("Vault locked"),
            ),
          ),
      },
      { name: "Unlock vault", icon: Command, action: () => go("Vault") },
      {
        name: "Switch account",
        icon: UserRound,
        action: () => modal("account"),
      },
      ...accounts
        .filter((a) => a.id !== active)
        .map((a) => ({
          name: "Switch to " + (a.alias ? a.alias + " · " : "") + a.email,
          icon: UserRound,
          action: () => task(account("switch", a.id)),
        })),
      ...themes.map((t) => ({
        name: "Theme · " + t,
        icon: Palette,
        action: () => pref({ theme: t, accent: "" }),
      })),
    ]
      .filter((a) => fuzzy(a.name, q))
      .sort((a, b) => (q.trim() ? 0 : rank(a.name) - rank(b.name))),
  ];
  function choose(i: number) {
    if (items[i]) {
      const name = items[i].name;
      if (
        active &&
        i >= files.length &&
        !["Open · ", "Search · ", "Switch to "].some((prefix) =>
          name.startsWith(prefix),
        )
      )
        saveLocal({ commands: rememberCommand(recent, name) });
      modal();
      items[i].action();
    }
  }
  return (
    <Dialog title="Rivlea Spotlight">
      <input
        data-focus
        placeholder="Search Drive or type a command"
        value={q}
        onChange={(e) => {
          query(e.target.value);
          index(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") choose(idx);
          if (["ArrowUp", "ArrowDown"].includes(e.key)) {
            e.preventDefault();
            const i =
              (idx + (e.key === "ArrowUp" ? -1 : 1) + items.length) %
              Math.max(1, items.length);
            index(i);
            document
              .getElementById("cmd" + i)
              ?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      <div className="menu scroll">
        {items.map(({ icon: I, name }, i) => (
          <button
            id={"cmd" + i}
            key={i}
            className={idx === i ? "selected" : ""}
            onClick={() => choose(i)}
          >
            <I />
            <span className="flex-1 truncate">{name}</span>
            {!q && recent.includes(name) && <small>Recent</small>}
            {idx === i && <ArrowRight />}
          </button>
        ))}
        {!items.length && <p>No matching commands or files.</p>}
      </div>
      {error && <p className="error">{error}</p>}
    </Dialog>
  );
}
function Destination({ move }: { move: boolean }) {
  const { selected, page } = useApp();
  const [trail, path] = useState<Entry[]>([root]);
  const current = trail.at(-1)!;
  const { run, error, busy } = useBusy();
  const [files, list] = useState<FileItem[]>([]),
    [name, edit] = useState(""),
    [cursor, more] = useState("");
  async function fetchFolders(c = "") {
    const v = await drive<Listing>({
      op: "list",
      view: "Folders",
      parent: current.id,
      kind: "folder",
      search: "",
      sort: "name",
      desc: false,
      cursor: c,
      cached: false,
    });
    list(c ? [...files, ...v.files] : v.files);
    more(v.nextPageToken || "");
  }
  useEffect(() => {
    list([]);
    more("");
    run(() => fetchFolders());
  }, [current.id]);
  return (
    <Dialog title={move ? "Move to folder" : "Upload destination"}>
      <div className="row">
        <IconButton
          title="Up"
          icon={ArrowLeft}
          disabled={trail.length === 1 || busy}
          click={() => path(trail.slice(0, -1))}
        />
        <b className="truncate">{trail.map((t) => t.name).join(" / ")}</b>
      </div>
      <div className="menu scroll">
        {files.map((f) => (
          <button
            key={f.id}
            disabled={busy || selected.some((t) => t.id === f.id)}
            onClick={() => path([...trail, f])}
          >
            <Folder />
            <span className="truncate flex-1">{f.name}</span>
            <ChevronRight />
          </button>
        ))}
        {!files.length && !busy && <p>No accessible subfolders.</p>}
        {cursor && (
          <button onClick={() => run(() => fetchFolders(cursor))}>
            Load more
          </button>
        )}
      </div>
      <div className="row">
        <input
          className="grow"
          placeholder="New folder name"
          value={name}
          onChange={(e) => edit(e.target.value)}
        />
        <button
          disabled={busy || !name.trim()}
          onClick={() =>
            run(async () => {
              const f = await drive({ op: "folder", parent: current.id, name });
              path([...trail, f]);
              edit("");
              refresh();
            })
          }
        >
          <Plus />
          Create
        </button>
      </div>
      <small>Files can inherit access from their destination.</small>
      {error && <p className="error">{error}</p>}
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (move) {
              await batch(selected, (f) =>
                drive({ op: "move", file: f.id, parent: current.id }),
              );
            } else {
              const entry = { id: current.id, name: current.name };
              set({ destination: entry });
              if (page === "Settings") saveLocal({ destination: entry });
              modal();
            }
          })
        }
      >
        {move ? "Move here" : "Use this folder"}
      </button>
    </Dialog>
  );
}
function Share() {
  const { access, local, page, history } = useApp();
  // Keep the original targets even if the file list refreshes behind this dialog.
  const [selected] = useState(() =>
      get().transferShare ? [get().transferShare!] : get().selected,
    ),
    existing = !!selected.length,
    f = selected[0];
  const [v, edit] = useState<Access>(
    existing
      ? { role: "reader", emails: [""] }
      : page === "Settings"
        ? local.access
        : access,
  );
  const [perms, update] = useState<Perm[]>(f?.permissions || []);
  const { run, error, busy } = useBusy();
  async function load() {
    const r = await drive<{ permissions: Perm[]; nextPageToken?: string }>({
      op: "permissions",
      file: f.id,
    });
    update(r.permissions || []);
    if (r.nextPageToken)
      toast("Showing the first 100 permissions. Open Drive to see all.");
  }
  useEffect(() => {
    if (selected.length === 1) run(load);
  }, []);
  async function submit() {
    if (v.emails.some((a) => !a.includes("@")))
      throw Error("Enter valid email addresses.");
    if (existing) {
      const uid = get().active;
      for (const item of selected) {
        if (get().active !== uid)
          throw Error(
            "Account changed. Remaining permissions were not applied.",
          );
        await drive({ op: "share", file: item.id, access: v });
      }
      toast("Drive permissions updated");
      refresh();
      await reload();
    } else {
      set({ access: v });
      if (page === "Settings") saveLocal({ access: v });
    }
    modal();
  }
  return (
    <Dialog
      title={
        existing
          ? "Share " +
            (selected.length > 1 ? selected.length + " items" : f.name)
          : "Link access"
      }
    >
      {existing && selected.length === 1 && (
        <>
          <div className="row between">
            <b>Current access</b>
            <button className="text" onClick={() => copyLinks([f])}>
              <Link2 />
              Copy link
            </button>
          </div>
          {f.webViewLink && (
            <Suspense>
              <LinkTools file={f} />
            </Suspense>
          )}
          <div className="permissions">
            {perms.map((p) => (
              <div className="row" key={p.id}>
                {p.type === "anyone" ? (
                  <Globe2 size={16} />
                ) : (
                  <UserRound size={16} />
                )}
                <div className="grow min-w-0 truncate">
                  {p.emailAddress ||
                    p.displayName ||
                    (p.type === "anyone" ? "Anyone with the link" : p.type)}
                  {p.expirationTime && (
                    <small>
                      Expires {new Date(p.expirationTime).toLocaleString()}
                    </small>
                  )}
                </div>
                {["reader", "writer", "commenter"].includes(p.role) ? (
                  <>
                    <select
                      aria-label="Change role"
                      value={p.role}
                      disabled={busy}
                      onChange={(e) => {
                        const role = e.target.value;
                        ask(
                          "Change permission?",
                          `Allow ${p.emailAddress || p.type} to have ${role} access to ${f.name}?`,
                          async () => {
                            await drive({
                              op: "role",
                              file: f.id,
                              permission: p.id,
                              role,
                            });
                            refresh();
                            await reload();
                          },
                        );
                      }}
                    >
                      {Object.entries(roles)
                        .slice(1)
                        .map(([k, n]) => (
                          <option key={k} value={k}>
                            {n}
                          </option>
                        ))}
                    </select>
                    <IconButton
                      title="Revoke access"
                      icon={Trash2}
                      click={() =>
                        ask(
                          "Revoke access?",
                          `Remove ${p.type === "anyone" ? "public link" : p.emailAddress || p.type} access to ${f.name}?`,
                          async () => {
                            await drive({
                              op: "revoke",
                              file: f.id,
                              permission: p.id,
                            });
                            refresh();
                            await reload();
                            toast("Access removed");
                          },
                        )
                      }
                    />
                  </>
                ) : (
                  <small>{p.role}</small>
                )}
              </div>
            ))}
          </div>
          <details>
            <summary>Sharing history in Rivlea</summary>
            {history
              .filter((h) => h.file === f.id)
              .map((h, i) => (
                <small key={i}>
                  {new Date(h.at).toLocaleString()} · {h.action}
                </small>
              ))}
            {!history.some((h) => h.file === f.id) && (
              <small>No changes recorded.</small>
            )}
          </details>
          <h3>Add or update access</h3>
        </>
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(submit);
        }}
      >
        <AccessForm value={v} change={edit} existing={existing} />
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy} type="submit">
          {existing
            ? v.emails.length
              ? "Grant access"
              : "Enable link sharing"
            : page === "Settings"
              ? "Save default access"
              : "Apply to new uploads"}
        </button>
      </form>
    </Dialog>
  );
}
const titles: Partial<Record<Modal, string>> = {
  folder: "New folder",
  rename: "Rename",
  copy: "Make a copy",
  description: "Description",
  collection: "New local collection",
  tags: "Local tags",
  organize: "Add to collection",
  batch: "Confirm upload",
  export: "Download or export",
};
function Form({ m }: { m: Modal }) {
  const { selected, local, trail, pending, page, destination, access, search } =
      useApp(),
    f = selected[0];
  const [text, edit] = useState(
    m === "description"
      ? f.description || ""
      : m === "copy"
        ? "Copy of " + f.name
        : m === "rename"
          ? f.name
          : m === "tags"
            ? local.tags[f.id]?.join(", ") || ""
            : m === "batch"
              ? "Rivlea " + new Date().toISOString().slice(0, 10)
              : "",
  );
  const { run, error, busy } = useBusy();
  const [group, together] = useState(false);
  async function submit() {
    switch (m) {
      case "batch":
        return upload(group ? text : "");
      case "folder":
        await drive({
          op: "folder",
          name: text,
          parent: page === "Quick Share" ? destination.id : trail.at(-1)!.id,
        });
        break;
      case "rename":
      case "copy":
        await drive({ op: m, file: f.id, name: text });
        set({ selected: [] });
        break;
      case "description":
        set({ selected: [await drive({ op: "describe", file: f.id, text })] });
        break;
      case "collection":
        saveLocal({
          collections: [
            ...local.collections,
            { id: crypto.randomUUID(), name: text, files: [] },
          ],
        });
        break;
      case "tags":
        saveLocal({
          tags: {
            ...local.tags,
            [f.id]: text
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
          },
        });
        break;
    }
    modal();
    refresh();
  }
  const exts = f?.mimeType.endsWith(".document")
    ? ["pdf", "docx", "txt"]
    : f?.mimeType.endsWith(".spreadsheet")
      ? ["pdf", "xlsx", "csv"]
      : f?.mimeType.endsWith(".presentation")
        ? ["pdf", "pptx"]
        : ["pdf"];
  return (
    <Dialog title={titles[m] || "Rivlea"}>
      {m === "export" ? (
        exts.map((ext) => (
          <button
            key={ext}
            onClick={() =>
              run(async () => {
                await download(f, ext);
                modal();
              })
            }
          >
            {ext.toUpperCase()}
          </button>
        ))
      ) : m === "organize" ? (
        <>
          {local.collections.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                saveLocal({
                  collections: local.collections.map((v) =>
                    v.id !== c.id
                      ? v
                      : {
                          ...v,
                          files: Array.from(
                            new Map(
                              [...v.files, ...selected].map((t) => [t.id, t]),
                            ).values(),
                          ),
                        },
                  ),
                });
                modal();
                toast("Added to " + c.name);
              }}
            >
              {c.name}
            </button>
          ))}
          <button onClick={() => modal("collection")}>
            <Plus />
            Create collection
          </button>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(submit);
          }}
        >
          {m === "batch" && (
            <>
              <p>
                {pending.length} selected ·{" "}
                {page === "Quick Share"
                  ? destination.name
                  : page === "My Drive" && !search
                    ? trail.at(-1)?.name
                    : local.destination.name}{" "}
                · {label(page === "Quick Share" ? access : local.access)}
              </p>
              <div className="tabs">
                <button
                  type="button"
                  className={!group ? "selected" : ""}
                  onClick={() => together(false)}
                >
                  Individual links
                </button>
                <button
                  type="button"
                  className={group ? "selected" : ""}
                  onClick={() => together(true)}
                >
                  One folder link
                </button>
              </div>
            </>
          )}
          {m === "description" ? (
            <textarea
              data-focus
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
          ) : m !== "batch" || group ? (
            <input
              data-focus
              required={m !== "tags"}
              placeholder={m === "tags" ? "Separate tags with commas" : "Name"}
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
          ) : null}
          <button className="primary" disabled={busy}>
            {m === "batch"
              ? "Upload"
              : m === "folder" || m === "collection"
                ? "Create"
                : "Save"}
          </button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </Dialog>
  );
}
export default function Dialogs() {
  const { modal: m, confirm, settings, accounts } = useApp(),
    { busy, error, run } = useBusy();
  if (!m) return null;
  if (m === "account")
    return (
      <Dialog
        title={accounts.length ? "Switch account" : "Connect Google Drive"}
      >
        <Accounts />
      </Dialog>
    );
  if (m === "palette") return <PaletteDialog />;
  if (m === "destination" || m === "move")
    return <Destination move={m === "move"} />;
  if (m === "batchRename") return <BatchRename />;
  if (m === "share") return <Share />;
  if (m === "preview")
    return (
      <Suspense fallback={<Waiting />}>
        <Preview />
      </Suspense>
    );
  if (m === "confirm" && confirm)
    return (
      <Dialog title={confirm.title}>
        <p>{confirm.body}</p>
        {error && <p className="error">{error}</p>}
        <div className="row justify-end">
          <button onClick={() => modal()}>Cancel</button>
          <button
            className="danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await confirm.run();
                if (get().modal === "confirm" && get().confirm === confirm)
                  modal();
              })
            }
          >
            Confirm
          </button>
        </div>
      </Dialog>
    );
  if (m === "help")
    return (
      <Dialog title="Rivlea shortcuts">
        {Object.entries({
          ...bindings,
          "Quick Upload": settings.hotkey,
          "Paste files": "Ctrl+V",
          "Preview selected file": "Space",
          "Previous or next preview": "← / →",
          "Parent folder": "Alt+↑",
        }).map(([n, k]) => (
          <div className="row between" key={n}>
            {n}
            <kbd>{settings.keys[n] || k}</kbd>
          </div>
        ))}
        <button
          onClick={() => {
            go("Settings");
            set({ section: "Keyboard Shortcuts" });
          }}
        >
          Customize shortcuts
        </button>
        <button onClick={() => modal("account")}>Google Drive setup</button>
      </Dialog>
    );
  return <Form m={m} />;
}
