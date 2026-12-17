import { selectionBytes } from "./features";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Pin,
  PinOff,
  Bookmark,
  BookmarkCheck,
  LockKeyhole,
  Users,
  SlidersHorizontal,
  ArrowDownUp,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  ChevronDown,
  FolderPlus,
  Upload,
  FolderUp,
  PanelRight,
  LayoutGrid,
  List,
  ListCollapse,
  RefreshCw,
  Search,
  Ellipsis,
  Download,
  Star,
  PenLine,
  Copy,
  Trash2,
  Undo2,
  FolderInput,
  Tags,
  Layers3,
  Globe,
  Link2,
  Share2,
  ArrowUpRight,
  FolderOpen,
  CloudOff,
  X,
  Plus,
  FileText,
  Eye,
  Clock3,
} from "lucide-react";
import {
  get,
  set,
  useApp,
  task,
  go,
  pref,
  modal,
  drive,
  refresh,
  pick,
  root,
  trash,
  copyLinks,
  accessLabel,
  jump,
  togglePin,
  toggleSearch,
  openFile,
  web,
  workspace,
  download,
  bytes,
  fileType,
  date,
  batch,
  ask,
  saveLocal,
  isFolder,
  problem,
  requireUser,
  type Listing,
  type FileItem,
  type Modal,
} from "./store";
import { Empty, Waiting, Resize, FileIcon, IconButton } from "./ui";
import { Thumb } from "./Thumb";
import { Recent } from "./Transfers";
function useFiles(sort: string, desc: boolean, kind: string, shared: string) {
  const { active, page, revision, trail, search, collection } = useApp();
  const parent = trail.at(-1)!.id;
  const [cursor, more] = useState(""),
    [busy, loading] = useState(false),
    [error, report] = useState("");
  const request = useRef(0);
  async function load(token = "", seq = ++request.current) {
    if (!active) return;
    report("");
    loading(true);
    const query = {
      view: page === "Shared Files" ? shared : page,
      parent,
      search,
      sort,
      desc,
      cursor: token,
      kind,
    };
    try {
      if (page === "Collections") {
        const c = get().local.collections.find((v) => v.id === collection);
        const visible = (items: FileItem[]) =>
          items.filter((f) =>
            [f.name, ...(get().local.tags[f.id] || [])]
              .join(" ")
              .toLowerCase()
              .includes(search.toLowerCase()),
          );
        set({ files: visible(c?.files || []) });
        if (c && !search) {
          const fresh: FileItem[] = [];
          let failed = 0;
          for (
            let i = 0;
            i < c.files.length && seq === request.current;
            i += 4
          ) {
            const group = await Promise.allSettled(
              c.files
                .slice(i, i + 4)
                .map((f) => drive({ op: "get", file: f.id })),
            );
            for (const item of group) {
              if (item.status === "fulfilled") fresh.push(item.value);
              else failed++;
            }
          }
          if (seq === request.current) {
            set({
              files: fresh,
              selected: fresh.filter((f) =>
                get().selected.some((v) => v.id === f.id),
              ),
            });
            if (failed) report(failed + " saved references are unavailable.");
          }
        }
        return;
      }
      if (!token) {
        const cached = await drive<Listing | null>({
          op: "list",
          ...query,
          cached: true,
        });
        if (cached && seq === request.current) set({ files: cached.files });
      }
      const result = await drive<Listing>({
        op: "list",
        ...query,
        cached: false,
      });
      if (seq !== request.current) return;
      const files = token
        ? Array.from(
            new Map(
              [...get().files, ...result.files].map((f) => [f.id, f]),
            ).values(),
          )
        : result.files;
      if (sort === "type")
        files.sort(
          (a, b) =>
            (a.mimeType.localeCompare(b.mimeType) ||
              a.name.localeCompare(b.name)) * (desc ? -1 : 1),
        );
      set({
        files,
        selected: files.filter((f) =>
          get().selected.some((v) => v.id === f.id),
        ),
      });
      more(result.nextPageToken || "");
    } catch (e) {
      if (seq === request.current) report(String(e));
    } finally {
      if (seq === request.current) loading(false);
    }
  }
  useEffect(() => {
    if (!active) return;
    const seq = ++request.current;
    more("");
    const id = setTimeout(() => load("", seq), search ? 300 : 0);
    return () => {
      clearTimeout(id);
      request.current++;
    };
  }, [
    active,
    page,
    parent,
    sort,
    desc,
    kind,
    shared,
    search,
    revision,
    collection,
  ]);
  return { busy, error, cursor, next: () => task(load(cursor)) };
}
function locationOf(f: FileItem) {
  const s = get();
  if (s.page === "My Drive" && !s.search)
    return s.trail.map((t) => t.name).join(" / ");
  return f.parents?.[0] === s.trail.at(-1)?.id ? s.trail.at(-1)!.name : "";
}
function retrieve(f: FileItem) {
  if (workspace(f)) {
    set({ selected: [f] });
    modal("export");
  } else task(download(f));
}
function Actions({
  close,
  secondary = false,
}: {
  close?: () => void;
  secondary?: boolean;
}) {
  const { selected: items, collection, local } = useApp(),
    f = items[0],
    one = items.length === 1;
  if (!f) return null;
  const choose = (m: Modal) => modal(m);
  return (
    <div className="menu actions" onClick={close}>
      {f.trashed ? (
        <>
          <button
            onClick={() =>
              task(
                batch(items, (v) =>
                  drive({ op: "trash", file: v.id, value: false }),
                ),
              )
            }
          >
            <Undo2 />
            Restore
          </button>
          <button className="error" onClick={() => trash(items)}>
            <Trash2 />
            Delete permanently
          </button>
        </>
      ) : (
        <>
          {!secondary && (
            <>
              {one && (
                <button onClick={() => openFile(f)}>
                  <Eye />
                  {isFolder(f) ? "Open folder" : "Preview"}
                </button>
              )}
              {one && f.webViewLink && (
                <button onClick={() => web(f.webViewLink!)}>
                  <ArrowUpRight />
                  Open in Google
                </button>
              )}
              <button onClick={() => copyLinks(items)}>
                <Link2 />
                Copy link{one ? "" : "s"}
              </button>
              <button onClick={() => choose("share")}>
                <Share2 />
                Manage sharing
              </button>
              {!f.shortcutDetails && (
                <button
                  onClick={() =>
                    one ? retrieve(f) : task(batch(items, (v) => download(v)))
                  }
                >
                  <Download />
                  {one && workspace(f) ? "Export" : "Download"}
                </button>
              )}
              <hr />
            </>
          )}
          <button
            onClick={() =>
              task(
                batch(items, (v) =>
                  drive({ op: "star", file: v.id, value: !f.starred }),
                ),
              )
            }
          >
            <Star />
            {f.starred ? "Unstar" : "Add to favorites"}
          </button>
          <button onClick={() => choose(one ? "rename" : "batchRename")}>
            <PenLine />
            {one ? "Rename" : "Batch rename"}
          </button>
          {one && isFolder(f) && (
            <button
              onClick={() => {
                const { page, trail, search } = get();
                togglePin([
                  ...(page === "My Drive" && !search ? trail : [root]),
                  f,
                ]);
              }}
            >
              <Pin />
              {local.pins.some((t) => t.at(-1)?.id === f.id)
                ? "Unpin folder"
                : "Pin folder"}
            </button>
          )}
          <button onClick={() => choose("move")}>
            <FolderInput />
            Move to
          </button>
          {one && !isFolder(f) && (
            <button onClick={() => choose("copy")}>
              <Copy />
              Make a copy
            </button>
          )}
          <button onClick={() => choose("organize")}>
            <Layers3 />
            Add to collection
          </button>
          {collection && (
            <button
              onClick={() => {
                saveLocal({
                  collections: local.collections.map((c) =>
                    c.id === collection
                      ? {
                          ...c,
                          files: c.files.filter(
                            (v) => !items.some((i) => i.id === v.id),
                          ),
                        }
                      : c,
                  ),
                });
                set({ selected: [] });
                refresh();
              }}
            >
              <X />
              Remove from collection
            </button>
          )}
          {one && (
            <button onClick={() => choose("tags")}>
              <Tags />
              Local tags
            </button>
          )}
          <button className="error" onClick={() => trash(items)}>
            <Trash2 />
            Move to trash
          </button>
        </>
      )}
    </div>
  );
}
function Inspector() {
  const { selected, local } = useApp(),
    f = selected[0];
  const one = selected.length === 1;
  const stats = selectionBytes(selected);
  const knownPath = f && one ? locationOf(f) : "";
  const [parent, change] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    change("");
    const id = f?.parents?.[0];
    if (!id || knownPath || !one) return;
    let live = true;
    drive({ op: "get", file: id })
      .then((v) => {
        if (live) change(v.name);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [f?.id, f?.parents?.[0], knownPath, one]);
  if (!f) return null;
  const access = accessLabel(f);
  const publicLink = f.permissions?.some((p) => p.type === "anyone");
  const AccessIcon = publicLink ? Globe : f.shared ? Users : LockKeyhole;
  const canDownload = !f.shortcutDetails && !f.trashed;
  return (
    <section className="inspector" aria-label="File details">
      <Resize side="inspector" />
      <div className="row between detailHeader">
        <h3>{one ? "Details" : selected.length + " selected"}</h3>
        <IconButton
          icon={X}
          title="Hide details"
          click={() => set({ inspect: false })}
        />
      </div>
      <div className="detailContent scroll stack" ref={scroll}>
        {one ? (
          <>
            <button
              className="previewThumb"
              title={isFolder(f) ? "Open folder" : "Preview file"}
              onClick={() => openFile(f)}
            >
              <Thumb file={f} size={54} />
              <span className="previewCue">
                {isFolder(f) ? <FolderOpen /> : <Eye />}
              </span>
            </button>
            <h3 className="detailName">{f.name}</h3>
            {!f.trashed && (
              <>
                <div className="row detailControls">
                  <button
                    className="primary grow"
                    onClick={() => copyLinks([f])}
                  >
                    <Link2 /> Copy link
                  </button>
                  {canDownload && (
                    <IconButton
                      icon={Download}
                      title={workspace(f) ? "Export" : "Download"}
                      click={() => retrieve(f)}
                    />
                  )}
                  {f.webViewLink && (
                    <IconButton
                      icon={ArrowUpRight}
                      title="Open in Drive"
                      click={() => web(f.webViewLink!)}
                    />
                  )}
                </div>
                <button
                  className="accessSummary"
                  onClick={() => modal("share")}
                  title="Manage sharing"
                  aria-label={"Manage sharing · " + access}
                >
                  <AccessIcon />
                  <span className="grow min-w-0">
                    {access}
                    <small>Manage sharing</small>
                  </span>
                  <ChevronRight />
                </button>
              </>
            )}
            <dl>
              {Object.entries({
                Type: fileType(f),
                ...(!isFolder(f) ? { Size: bytes(f.size) } : {}),
                ...(knownPath || parent
                  ? { Location: knownPath || parent }
                  : {}),
                Created: date(f.createdTime),
                Modified: date(f.modifiedTime),
                ...(f.sharedWithMeTime
                  ? { Shared: date(f.sharedWithMeTime) }
                  : {}),
                ...(local.tags[f.id]?.length
                  ? { Tags: local.tags[f.id].join(", ") }
                  : {}),
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="detailNotes">
              <div className="row between">
                <b>Description</b>
                {!f.trashed && (
                  <IconButton
                    icon={PenLine}
                    title="Edit description"
                    click={() => modal("description")}
                  />
                )}
              </div>
              <p>{f.description || "No description"}</p>
            </div>
          </>
        ) : (
          <div className="multiList">
            <b>
              {stats.known
                ? bytes(stats.total) +
                  (stats.known < selected.length
                    ? " in files with known sizes"
                    : " selected")
                : "Sizes unavailable"}
            </b>
            {selected.slice(0, 4).map((item) => (
              <div key={item.id} className="row">
                <FileIcon f={item} size={17} />
                <span className="truncate">{item.name}</span>
              </div>
            ))}
            {selected.length > 4 && <small>+ {selected.length - 4} more</small>}
          </div>
        )}
        <Actions secondary={one} />
      </div>
    </section>
  );
}
function FileGrid({
  next,
  cursor,
  busy,
}: {
  next: () => void;
  cursor: string;
  busy: boolean;
}) {
  const { files, selected, settings, page, history, trail, search } = useApp();
  const grid = settings.view === "Grid",
    shared = page === "Shared Files";
  const ref = useRef<HTMLDivElement>(null),
    anchor = useRef(0),
    [width, resize] = useState(700);
  const [context, menu] = useState<{ x: number; y: number }>();
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
    anchor.current = 0;
  }, [trail, search]);
  const cols = grid ? Math.max(1, Math.floor(width / settings.thumbnail)) : 1;
  const height = grid
    ? settings.thumbnail + 12
    : settings.view === "Compact"
      ? 34
      : shared
        ? 62
        : 50;
  const virt = useVirtualizer({
    count: Math.ceil(files.length / cols),
    estimateSize: () => height,
    getScrollElement: () => ref.current,
    overscan: 4,
  });
  useEffect(() => {
    virt.measure();
  }, [height, cols]);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => resize(e.contentRect.width));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const hide = () => menu(undefined);
    document.addEventListener("pointerdown", hide);
    return () => document.removeEventListener("pointerdown", hide);
  }, []);
  function select(i: number, ctrl = false, shift = false) {
    const f = files[i];
    if (!f) return;
    if (shift) {
      set({
        selected: files.slice(
          Math.min(i, anchor.current),
          Math.max(i, anchor.current) + 1,
        ),
      });
      return;
    }
    anchor.current = i;
    set({
      selected: ctrl
        ? selected.includes(f)
          ? selected.filter((v) => v !== f)
          : [...selected, f]
        : [f],
    });
  }
  function contextMenu(f: FileItem, x: number, y: number) {
    if (!selected.includes(f)) set({ selected: [f] });
    menu({
      x: Math.min(x, innerWidth - 223),
      y: Math.max(8, Math.min(y, innerHeight - 480)),
    });
  }
  return (
    <>
      <div
        className={"files " + (grid ? "gridView" : "")}
        ref={ref}
        tabIndex={0}
        role="listbox"
        aria-multiselectable="true"
        onKeyDown={(e) => {
          const delta: Record<string, number> = {
            ArrowDown: cols,
            ArrowUp: -cols,
            ArrowLeft: -1,
            ArrowRight: 1,
          };
          if (e.key === "Enter" && selected[0]) openFile(selected[0]);
          if (delta[e.key]) {
            e.preventDefault();
            const i = Math.max(
              0,
              Math.min(
                files.length - 1,
                files.indexOf(selected.at(-1)!) + delta[e.key],
              ),
            );
            select(i, e.ctrlKey, e.shiftKey);
            virt.scrollToIndex(Math.floor(i / cols));
          }
        }}
        onScroll={() => menu(undefined)}
      >
        {!grid && (
          <div className="fileRow headings">
            <span>Name</span>
            <span>{shared ? "Access" : "Modified"}</span>
            <span>Size</span>
            <span />
          </div>
        )}
        <div style={{ height: virt.getTotalSize(), position: "relative" }}>
          {virt.getVirtualItems().map((row) => (
            <div
              key={row.key}
              className="virtual"
              style={{
                height: row.size,
                transform: `translateY(${row.start}px)`,
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              }}
            >
              {files
                .slice(row.index * cols, row.index * cols + cols)
                .map((f, x) => {
                  const selectedHere = selected.some((t) => t.id === f.id);
                  const sharedAt =
                    f.sharedWithMeTime ||
                    history.find((h) => h.file === f.id)?.at;
                  return (
                    <div
                      key={f.id}
                      className={`fileRow ${selectedHere ? "selected" : ""}`}
                      aria-selected={selectedHere}
                      role="option"
                      title={f.name}
                      onClick={(e) => {
                        select(row.index * cols + x, e.ctrlKey, e.shiftKey);
                        ref.current?.focus();
                      }}
                      onDoubleClick={() => openFile(f)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        contextMenu(f, e.clientX, e.clientY);
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        const start = e.clientX,
                          top = e.clientY;
                        function end(v: PointerEvent) {
                          if (
                            Math.hypot(v.clientX - start, v.clientY - top) < 8
                          )
                            return;
                          const id = (
                            document
                              .elementFromPoint(v.clientX, v.clientY)
                              ?.closest("[data-folder]") as HTMLElement
                          )?.dataset.folder;
                          const targets = selectedHere ? selected : [f];
                          if (id && !targets.some((t) => t.id === id))
                            ask(
                              "Move into folder?",
                              `Move ${targets.length} item(s) to ${files.find((t) => t.id === id)?.name}? Inherited permissions may change.`,
                              () =>
                                batch(targets, (t) =>
                                  drive({ op: "move", file: t.id, parent: id }),
                                ),
                            );
                        }
                        document.addEventListener("pointerup", end, {
                          once: true,
                        });
                      }}
                      data-folder={isFolder(f) ? f.id : undefined}
                    >
                      <div className="row fileName">
                        <Thumb file={f} size={grid ? 46 : 20} />
                        <div className="truncate">
                          <span>{f.name}</span>
                          {shared && !grid && (
                            <small className="truncate">
                              {sharedAt ? date(sharedAt) + " · " : ""}
                              {f.permissions
                                ?.filter((p) => p.role !== "owner")
                                .map((p) => p.emailAddress || p.type)
                                .join(", ") || locationOf(f)}
                            </small>
                          )}
                        </div>
                        {f.permissions?.some((p) => p.type === "anyone") && (
                          <span className="linkFlag" title={accessLabel(f)}>
                            <Globe size={13} />
                          </span>
                        )}
                        {f.starred && <Star className="violet" size={13} />}
                      </div>
                      {!grid && (
                        <>
                          <span className="truncate">
                            {shared ? accessLabel(f) : date(f.modifiedTime)}
                          </span>
                          <span>{bytes(f.size)}</span>
                        </>
                      )}
                      <button
                        className="icon more"
                        title="File actions"
                        onClick={(e) => {
                          e.stopPropagation();
                          contextMenu(f, e.clientX, e.clientY);
                        }}
                      >
                        <Ellipsis />
                      </button>
                    </div>
                  );
                })}
            </div>
          ))}
        </div>
        {cursor && (
          <button disabled={busy} className="load" onClick={next}>
            Load more
          </button>
        )}
      </div>
      {context &&
        createPortal(
          <div
            className="context"
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: context.x, top: context.y }}
          >
            <Actions close={() => menu(undefined)} />
          </div>,
          document.querySelector(".app")!,
        )}
    </>
  );
}
export default function Browser() {
  const {
    active,
    page,
    files,
    selected,
    settings,
    search,
    trail,
    inspect,
    collection,
    local,
  } = useApp();
  const [kind, filter] = useState(""),
    [sort, order] = useState(
      page === "Recent Files" || page === "Home" ? "recent" : "name",
    ),
    [desc, direction] = useState(sort === "recent"),
    [shared, tab] = useState("Shared Files");
  const { busy, error, cursor, next } = useFiles(sort, desc, kind, shared);

  if (!active)
    return (
      <div className="workspace stack">
        <h1>{page}</h1>
        <Empty
          icon={CloudOff}
          title="Connect Google Drive"
          desc="Connect your account to browse, upload and share files from your Drive."
        >
          <button className="primary" onClick={() => modal("account")}>
            Connect Drive
          </button>
        </Empty>
      </div>
    );
  const collections = page === "Collections",
    c = local.collections.find((v) => v.id === collection);
  const currentPinned = local.pins.some(
    (t) => t.at(-1)?.id === trail.at(-1)?.id,
  );
  return (
    <>
      <div className="workspace browser stack">
        <div className="row between pagehead">
          <div className="row crumbs" aria-label="Location">
            {page === "My Drive" ? (
              trail.map((t, i) => (
                <button
                  className="subtle"
                  ref={
                    i === trail.length - 1
                      ? (el) => {
                          if (el && el.parentElement)
                            el.parentElement.scrollLeft =
                              el.parentElement.scrollWidth;
                        }
                      : undefined
                  }
                  key={t.id}
                  title={t.name}
                  onClick={() =>
                    set({
                      trail: trail.slice(0, i + 1),
                      selected: [],
                      files: [],
                      search: "",
                    })
                  }
                >
                  {i > 0 && <ChevronRight />}
                  <span className="truncate">{t.name}</span>
                </button>
              ))
            ) : (
              <h1 className="truncate">{c?.name || page}</h1>
            )}
          </div>
          <div className="row">
            {collections ? (
              <>
                <button
                  onClick={() => (c ? go("Collections") : modal("collection"))}
                >
                  {c ? "All collections" : "New collection"}
                </button>
                {c && (
                  <IconButton
                    title="Delete collection"
                    icon={Trash2}
                    click={() =>
                      ask(
                        "Delete local collection?",
                        "Drive files will stay in place.",
                        async () => {
                          saveLocal({
                            collections: local.collections.filter(
                              (v) => v.id !== c.id,
                            ),
                          });
                          go("Collections");
                        },
                      )
                    }
                  />
                )}
              </>
            ) : (
              page !== "Trash" && (
                <>
                  {page === "My Drive" && !search && trail.length > 1 && (
                    <IconButton
                      title={currentPinned ? "Unpin folder" : "Pin this folder"}
                      icon={currentPinned ? PinOff : Pin}
                      active={currentPinned}
                      click={() => togglePin(trail)}
                    />
                  )}
                  <IconButton
                    icon={FolderPlus}
                    title="New folder"
                    click={() => modal("folder")}
                  />
                  <IconButton
                    icon={FolderUp}
                    title="Upload folder"
                    click={() => task(pick("folder"))}
                  />
                  <button
                    className="primary uploadFiles"
                    title="Upload files"
                    onClick={() => task(pick())}
                  >
                    <Upload />
                    <span>Upload files</span>
                  </button>
                </>
              )
            )}
          </div>
        </div>
        {page === "Home" && (
          <>
            <div className="homeShortcuts">
              <button className="openQuick" onClick={() => go("Quick Share")}>
                <Upload />
                Quick Share
              </button>
              {local.pins.map((t) => (
                <div key={t.at(-1)!.id} className="savedItem">
                  <button
                    className="subtle"
                    onClick={() => jump(t)}
                    title={t.map((f) => f.name).join(" / ")}
                  >
                    <FolderOpen />
                    <span className="truncate">{t.at(-1)!.name}</span>
                  </button>
                  <IconButton
                    title="Unpin folder"
                    icon={PinOff}
                    click={() => togglePin(t)}
                  />
                </div>
              ))}
              {local.searches.map((q) => (
                <div className="savedItem" key={"query:" + q}>
                  <button
                    className="subtle"
                    onClick={() => go("My Drive", q)}
                    title={q}
                  >
                    <Search />
                    <span className="truncate">{q}</span>
                  </button>
                  <IconButton
                    icon={X}
                    title="Remove saved search"
                    click={() => toggleSearch(q)}
                  />
                </div>
              ))}
              {!local.pins.length && !local.searches.length && (
                <p>Pin folders or save a Drive search to keep it here.</p>
              )}
            </div>
            <h2>Recently viewed</h2>
          </>
        )}
        {page === "Shared Files" && (
          <div className="tabs">
            {["Shared Files", "Shared with me"].map((v) => (
              <button
                key={v}
                className={shared === v ? "selected" : ""}
                onClick={() => {
                  set({ files: [], selected: [], search: "" });
                  tab(v);
                }}
              >
                {v === "Shared Files" ? "Shared by me" : v}
              </button>
            ))}
          </div>
        )}
        {collections && !c ? (
          <>
            <p>
              Collections live on this PC. Adding a reference leaves the
              original in Drive.
            </p>
            {local.collections.map((v) => (
              <button
                className="row between"
                key={v.id}
                onClick={() => set({ collection: v.id })}
              >
                <Layers3 />
                {v.name}
                <small>{v.files.length} items</small>
              </button>
            ))}
            {!local.collections.length && (
              <Empty
                icon={Layers3}
                title="Group files without making copies"
                desc="Start a collection, then add files from their action menus."
              />
            )}
          </>
        ) : (
          <>
            <div
              className="row toolbar"
              role="group"
              aria-label="File controls"
            >
              <div className="row fileSearch">
                <Search size={15} />
                <input
                  id="search"
                  aria-label={c ? "Name or tag" : "Search Drive"}
                  placeholder={c ? "Name or tag" : "Search Drive"}
                  value={search}
                  onChange={(e) => {
                    set({ search: e.target.value, selected: [], files: [] });
                    if (!c && page !== "My Drive" && page !== "Trash")
                      go("My Drive", e.target.value);
                  }}
                />
                {page === "My Drive" && search.trim() && (
                  <IconButton
                    title={
                      local.searches.includes(search.trim())
                        ? "Remove saved search"
                        : "Save this search"
                    }
                    icon={
                      local.searches.includes(search.trim())
                        ? BookmarkCheck
                        : Bookmark
                    }
                    active={local.searches.includes(search.trim())}
                    click={() => toggleSearch(search)}
                  />
                )}
                {search && (
                  <IconButton
                    title="Clear search"
                    icon={X}
                    click={() => {
                      set({ search: "", selected: [] });
                      document.getElementById("search")?.focus();
                    }}
                  />
                )}
              </div>
              {!c && (
                <>
                  <div
                    className={
                      "filterControl typeControl" + (kind ? " applied" : "")
                    }
                    title={"File type · " + (kind || "All types")}
                  >
                    <SlidersHorizontal size={15} />
                    <select
                      aria-label="File type"
                      value={kind}
                      onChange={(e) => filter(e.target.value)}
                    >
                      <option value="">All types</option>
                      {[
                        "folder",
                        "image",
                        "video",
                        "audio",
                        "text",
                        "application",
                      ].map((v) => (
                        <option key={v} value={v}>
                          {v[0].toUpperCase() + v.slice(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div
                    className="filterControl sortControl"
                    title={"Sort by " + sort}
                  >
                    <ArrowDownUp size={15} />
                    <select
                      aria-label="Sort"
                      value={sort}
                      onChange={(e) => order(e.target.value)}
                    >
                      <option value="name">Name</option>
                      <option value="modified">Modified</option>
                      <option value="size">Size</option>
                      <option value="type">Type (loaded)</option>
                      <option value="created">Created</option>
                      <option value="recent">Viewed</option>
                    </select>
                  </div>
                  <IconButton
                    title={
                      desc
                        ? "Descending · switch to ascending"
                        : "Ascending · switch to descending"
                    }
                    icon={desc ? ArrowDown : ArrowUp}
                    click={() => direction(!desc)}
                  />
                </>
              )}
              <div
                className="row tight viewSwitch"
                role="group"
                aria-label="File layout"
              >
                {[List, ListCollapse, LayoutGrid].map((I, i) => {
                  const view = ["List", "Compact", "Grid"][i];
                  return (
                    <IconButton
                      key={i}
                      icon={I}
                      title={view}
                      active={view === settings.view}
                      click={() => pref({ view })}
                    />
                  );
                })}
              </div>
              <div
                className="filterControl narrowView"
                title={"Layout · " + settings.view}
              >
                {settings.view === "Grid" ? (
                  <LayoutGrid size={15} />
                ) : settings.view === "Compact" ? (
                  <ListCollapse size={15} />
                ) : (
                  <List size={15} />
                )}
                <select
                  aria-label="File layout"
                  value={settings.view}
                  onChange={(e) => pref({ view: e.target.value })}
                >
                  <option>List</option>
                  <option>Compact</option>
                  <option>Grid</option>
                </select>
              </div>
              <IconButton title="Refresh" icon={RefreshCw} click={refresh} />
              <IconButton
                title={inspect ? "Hide file details" : "Show file details"}
                icon={PanelRight}
                active={inspect}
                click={() => set({ inspect: !inspect })}
              />
            </div>
            {error && (
              <button className="banner" onClick={refresh}>
                {error} Retry
              </button>
            )}
            {busy && !files.length ? (
              <Waiting />
            ) : files.length ? (
              <FileGrid next={next} cursor={cursor} busy={busy} />
            ) : cursor ? (
              <button onClick={next} disabled={busy}>
                Check next page for shared files
              </button>
            ) : (
              !error && (
                <Empty
                  icon={FolderOpen}
                  title={search ? "No matching files" : "No files here yet"}
                  desc={
                    c
                      ? "Add files to this collection from My Drive."
                      : "Only files available to this account and access mode appear here."
                  }
                >
                  <button
                    onClick={() =>
                      go(
                        page === "My Drive" && !search
                          ? "Quick Share"
                          : "My Drive",
                      )
                    }
                  >
                    {page === "My Drive" && !search
                      ? "Quick Share"
                      : "My Drive"}
                  </button>
                </Empty>
              )
            )}
            <div className="row between micro">
              <span>
                {files.length} {files.length === 1 ? "item" : "items"}{" "}
                {selected.length ? " · " + selected.length + " selected" : ""}
              </span>
              {busy ? (
                <span>Refreshing…</span>
              ) : (
                selected.length > 0 && (
                  <button
                    className="text clearSelection"
                    onClick={() => set({ selected: [] })}
                  >
                    <X />
                    Clear selection
                  </button>
                )
              )}
            </div>
          </>
        )}
      </div>
      {selected.length > 0 && inspect && <Inspector />}
    </>
  );
}
