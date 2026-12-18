import { create } from "zustand";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
export const native = isTauri(),
  floating = location.search.includes("quick");
export const pages = [
  "Home",
  "My Drive",
  "Quick Share",
  "Uploads",
  "Shared Files",
  "Recent Files",
  "Favorites",
  "Collections",
  "Trash",
  "Drop Shelf",
  "File Tools",
  "Automations",
  "Storage",
  "Cloud Bridge",
  "Settings",
  "Activity",
  "Global Search",
  "Folder Sync",
  "Capture",
  "Vault",
] as const;
export type Page = (typeof pages)[number];
export type Role = "private" | "reader" | "commenter" | "writer";
export type Access = { role: Role; emails: string[] };
export type Entry = { id: string; name: string };
export type Perm = {
  id: string;
  type: string;
  role: string;
  displayName?: string;
  emailAddress?: string;
  expirationTime?: string;
  allowFileDiscovery?: boolean;
};
export type FileItem = Entry & {
  size?: string;
  mimeType: string;
  parents?: string[];
  webViewLink?: string;
  description?: string;
  modifiedTime: string;
  createdTime: string;
  starred?: boolean;
  shared?: boolean;
  trashed?: boolean;
  permissions?: Perm[];
  hasThumbnail?: boolean;
  sharedWithMeTime?: string;
  viewedByMeTime?: string;
  shortcutDetails?: { targetId: string; targetMimeType: string };
};
export type Job = Entry & {
  batch: string;
  created: number;
  kind: "download" | "upload" | "link" | "folder";
  state: string;
  owner: string;
  size: number;
  done: number;
  original: number;
  speed: number;
  path: string;
  link: string;
  error: string;
  remote: string;
  percent: number;
  startAt?: number;
  replacement?: string;
  estimate: number;
};
export type Quota = { usage: string; limit?: string; usageInDrive?: string };
export type Profile = Entry & {
  alias?: string;
  color?: string;
  email: string;
  full: boolean;
  quota: Quota;
};
export type History = { file: string; at: number; action: string };
export type Collection = Entry & { files: FileItem[] };
export const root = { id: "root", name: "My Drive" };
export const defaults = {
  renamePresets: [] as {
    title: string;
    opts: import("./features").RenameOptions;
  }[],
  savedQueries: [] as string[],
  workers: 2,
  skipWelcome: false,
  checkUpdates: true,
  inactiveDays: 90,
  largeFileMiB: 0,
  defaultSyncMinutes: 15,
  defaultWait: 0,
  vaultTimeout: 5,
  pinned: [] as Page[],
  hidden: [] as Page[],
  navOrder: [] as Page[],
  closed: [] as string[],
  theme: "Relay Dark",
  accent: "",
  font: 13,
  density: "Standard",
  sidebar: 222,
  collapsed: false,
  inspector: 292,
  thumbnail: 158,
  view: "List",
  motion: "Subtle",
  uploads: 3,
  downloads: 3,
  bandwidth: 0,
  retry: 4,
  duplicates: "prevent",
  cache: 128,
  background: true,
  minTray: false,
  notifications: true,
  top: true,
  explorer: false,
  startup: false,
  spotlight: false,
  hotkey: "Ctrl+Shift+U",
  keys: {} as Record<string, string>,
  media: {
    enabled: false,
    image: "off",
    video: false,
    quality: 80,
    width: 1920,
    strip: true,
  },
  screenshot: "Screenshot",
};
export const localDefaults = {
  destination: root,
  access: { role: "private", emails: [] } as Access,
  copy: true,
  collections: [] as Collection[],
  tags: {} as Record<string, string[]>,
  recent: [] as FileItem[],
  pins: [] as Entry[][],
  searches: [] as string[],
  commands: [] as string[],
};
export type Settings = typeof defaults;
type Local = typeof localDefaults;
export type Modal =
  | "account"
  | "palette"
  | "help"
  | "folder"
  | "batchRename"
  | "rename"
  | "share"
  | "destination"
  | "move"
  | "preview"
  | "description"
  | "organize"
  | "batch"
  | "collection"
  | "export"
  | "copy"
  | "tags"
  | "confirm";
type Snapshot = {
  startupAccount?: string | null;
  settings: Settings;
  active: string;
  accounts: Profile[];
  local: Local;
  configured: boolean;
  builtInGoogle?: boolean;
  updatesEnabled?: boolean;
  transfers: Job[];
  history: History[];
  folder: string;
  warning: string;
};
type Store = Snapshot & {
  launchTool?: string;
  work: import("./workModel").Work[];
  activityFilter: string;
  ready: boolean;
  page: Page;
  trail: Entry[];
  selected: FileItem[];
  transferShare?: FileItem;
  files: FileItem[];
  search: string;
  revision: number;
  modal?: Modal;
  confirm?: { title: string; body: string; run: () => Promise<unknown> };
  toast?: { msg: string; bad: boolean };
  pending: string[];
  destination: Entry;
  access: Access;
  copy: boolean;
  collection?: string;
  section: string;
  mode: string;
  dragging: boolean;
  inspect: boolean;
  quota?: Quota;
  back: Page[];
  forward: Page[];
};
export const useApp = create<Store>(() => ({
  work: [],
  activityFilter: "All",
  settings: defaults,
  active: "",
  accounts: [],
  local: localDefaults,
  configured: false,
  transfers: [],
  folder: "",
  history: [],
  warning: "",
  ready: false,
  page: "Quick Share",
  trail: [root],
  selected: [],
  files: [],
  search: "",
  revision: 0,
  pending: [],
  destination: root,
  access: localDefaults.access,
  copy: true,
  section: "General",
  mode: "Uploads",
  dragging: false,
  inspect: true,
  back: [],
  forward: [],
}));
export const get = useApp.getState,
  set = useApp.setState;
let timer: number | undefined;
export function toast(msg: string, bad = false) {
  clearTimeout(timer);
  set({ toast: { msg, bad } });
  timer = window.setTimeout(() => set({ toast: undefined }), bad ? 9500 : 3200);
}
export function problem(e: unknown) {
  toast(e instanceof Error ? e.message : String(e), true);
}
export function task(p: Promise<unknown>) {
  p.catch(problem);
}
export function modal(m?: Modal) {
  set({
    modal: m,
    transferShare: undefined,
    ...(!m && (get().modal === "account" || get().modal === "batch")
      ? { pending: [] }
      : {}),
  });
}
export async function shareUpload(job: Job) {
  if (
    !job.remote ||
    job.state !== "Completed" ||
    job.owner !== get().active ||
    job.kind === "download"
  )
    return;
  const page = get().page;
  const file = await drive({ op: "get", file: job.remote });
  if (get().active !== job.owner || get().modal || get().page !== page) return;
  if (file.trashed)
    throw Error("Restore this file in Drive before sharing it.");
  set({ transferShare: file, modal: "share" });
}

export function ask(title: string, body: string, run: () => Promise<unknown>) {
  set({ modal: "confirm", confirm: { title, body, run } });
}
export function refresh() {
  set((s) => ({ revision: s.revision + 1 }));
}
export function go(page: Page, search = "", history = true) {
  const s = get();
  set({
    page,
    activityFilter: "All",
    trail: [root],
    search,
    selected: [],
    files: [],
    modal: undefined,
    collection: undefined,
    ...(history && page !== s.page
      ? { back: [...s.back, s.page].slice(-50), forward: [] }
      : {}),
  });
}
export function requireUser() {
  if (!get().active) {
    modal("account");
    return false;
  }
  return true;
}
export async function call<T>(
  name: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  if (!native)
    throw Error(
      "Open the Rivlea desktop app to use Windows and Google Drive features.",
    );
  return invoke<T>(name, { uid: get().active, ...data });
}
export async function cmd(action: string, value = "") {
  return call<void>("command", { action, value });
}
export function web(url: string) {
  if (native) task(cmd("web", url));
  else window.open(url, "_blank", "noopener,noreferrer");
}
export function accessLabel(f: FileItem) {
  const grant = f.permissions?.find((p) => p.type === "anyone");
  if (grant) {
    const role =
      grant.role === "writer"
        ? "Editor"
        : grant.role === "commenter"
          ? "Commenter"
          : "Viewer";
    return (
      (grant.allowFileDiscovery ? "Public" : "Anyone with link") + " · " + role
    );
  }
  if (f.shared || f.permissions?.some((p) => p.role !== "owner"))
    return "Restricted";
  return f.shared === false || f.permissions?.some((p) => p.role === "owner")
    ? "Private"
    : "Check access";
}
export function copyLinks(items: FileItem[]) {
  const links = items.map((f) => f.webViewLink).filter(Boolean);
  if (!links.length)
    return toast("Drive has not supplied a link for this selection.", true);
  task(
    cmd("copy", links.join("\r\n")).then(() =>
      toast(
        links.length === items.length
          ? items.length === 1 && accessLabel(items[0]) === "Private"
            ? "Link copied. This file is still private."
            : "Link copied"
          : "Available links copied",
      ),
    ),
  );
}
type Action =
  | {
      op: "list";
      view: string;
      parent: string;
      search: string;
      kind: string;
      sort: string;
      desc: boolean;
      cursor: string;
      cached: boolean;
    }
  | { op: "versions"; file: string; cursor: string }
  | { op: "about" }
  | { op: "folder"; parent: string; name: string }
  | ({ file: string } & (
      | { op: "get" | "permissions" }
      | { op: "rename" | "copy"; name: string }
      | { op: "move"; parent: string }
      | { op: "describe"; text: string }
      | { op: "delete"; confirm: string }
      | { op: "star" | "trash"; value: boolean }
      | { op: "role"; permission: string; role: string }
      | { op: "revoke"; permission: string }
      | { op: "share"; access: Access }
    ));
export type Listing = { files: FileItem[]; nextPageToken?: string };
export function drive<T = FileItem>(action: Action) {
  const owner = get().active;
  return call<T>("drive_action", { action, uid: owner }).then((result) => {
    if (get().active !== owner)
      throw Error("The account changed. Reopen the file to continue.");
    return result;
  });
}
let generation = 0;
export async function reload() {
  const gen = ++generation;
  if (!native) {
    set({ ready: true });
    return;
  }
  const snap = await call<Snapshot>("snapshot");
  if (gen !== generation) return;
  const local = { ...localDefaults, ...snap.local },
    settings = { ...defaults, ...snap.settings };
  const switched = (snap.active || "") !== get().active;
  set({
    ...snap,
    local,
    settings,
    active: snap.active || "",
    transfers: snap.transfers || [],
    ready: true,
    ...(!get().ready || switched
      ? {
          access: local.access,
          destination: local.destination,
          copy: local.copy,
          quota: undefined,
          transferShare: undefined,
          confirm: undefined,
          pending: get().active ? [] : get().pending,
          inspect: true,
          back: [],
          forward: [],
          mode: "All",
          trail: [root],
          files: [],
          selected: [],
          modal: undefined,
          collection: undefined,
          search: "",
        }
      : {}),
  });
}
export function pref(patch: Partial<Settings>) {
  set((s) => ({ settings: { ...s.settings, ...patch } }));
  if (native)
    task(
      call("preferences", { local: false, patch }).catch(async (e) => {
        await reload();
        throw e;
      }),
    );
}
export function saveLocal(patch: Partial<Local>) {
  if (!requireUser()) return;
  set((s) => ({ local: { ...s.local, ...patch } }));
  task(
    call("preferences", { local: true, patch }).catch(async (e) => {
      await reload();
      throw e;
    }),
  );
}
export function togglePin(trail: Entry[]) {
  const end = trail.at(-1);
  if (!end || end.id === root.id || !requireUser()) return;
  const pins = get().local.pins;
  const exists = pins.some((t) => t.at(-1)?.id === end.id);
  const clean = trail.map(({ id, name }) => ({ id, name }));
  saveLocal({
    pins: exists
      ? pins.filter((t) => t.at(-1)?.id !== end.id)
      : [clean, ...pins],
  });
  toast(exists ? "Folder unpinned" : "Pinned to Home and Quick Share");
}
export function jump(trail: Entry[]) {
  if (!trail.length || !requireUser()) return;
  go("My Drive");
  set({ trail, selected: [], files: [] });
  refresh();
}
export function upFolder() {
  const { trail, page, search } = get();
  if (page !== "My Drive") return;
  if (search) set({ search: "", selected: [], files: [] });
  else if (trail.length > 1) jump(trail.slice(0, -1));
}
export function toggleSearch(value: string) {
  const text = value.trim();
  if (!text || !requireUser()) return;
  const list = get().local.searches;
  const exists = list.includes(text);
  saveLocal({
    searches: exists ? list.filter((v) => v !== text) : [text, ...list],
  });
  toast(exists ? "Removed saved search" : "Search saved on Home");
}
export async function account(action: string, uid = "", full = false) {
  const ok = await call<boolean>("account", { action, uid, full });
  if (!ok) return;
  await reload();
  if (action === "connect") toast("Google Drive connected");
  if (action === "reconnect") toast("Google Drive reconnected");
  if (action === "switch" && get().active === uid)
    toast(
      "Using " +
        (get().accounts.find((a) => a.id === uid)?.email || "Google Drive"),
    );
  if (action !== "import") {
    const pending = get().pending;
    modal();
    refresh();
    if (get().active && pending.length) {
      set({ pending });
      modal("batch");
    }
  }
}
let picking = false;
export async function pick(kind = "files") {
  if (picking) return;
  if (get().page === "Vault") {
    toast("Use Encrypt files in the unlocked vault.");
    return;
  }
  const owner = get().active,
    page = get().page,
    path = get().trail.at(-1)?.id,
    search = get().search;
  picking = true;
  try {
    if (
      kind !== "directory" &&
      !["Drop Shelf", "File Tools", "Capture"].includes(page) &&
      !requireUser()
    )
      return;
    const paths = await call<string[]>("pick", { kind });
    if (!paths.length) return;
    if (
      get().active !== owner ||
      get().page !== page ||
      get().trail.at(-1)?.id !== path ||
      get().search !== search
    ) {
      toast(
        "Your destination changed. Choose the files again to confirm where to upload.",
      );
      return;
    }
    await stage(paths);
  } finally {
    picking = false;
  }
}
export async function stage(paths: string[]) {
  if (get().page === "Vault") {
    toast(
      "Choose Encrypt files inside your unlocked vault. No files were sent.",
    );
    return;
  }
  if (paths.some((p) => /(^|[\\/])client_secret_[^\\/]*\.json$/i.test(p))) {
    set({ pending: [], modal: "account" });
    toast("Google credentials stay local. Choose them in Connect Drive.");
    return;
  }
  if (
    [
      "Drop Shelf",
      "File Tools",
      "Storage",
      "Automations",
      "Cloud Bridge",
      "Activity",
      "Global Search",
      "Folder Sync",
      "Capture",
    ].includes(get().page)
  ) {
    if (!["Drop Shelf", "File Tools"].includes(get().page))
      toast("Added to Drop Shelf. No files uploaded.");
    await call("desk", { action: "add", paths });
    return;
  }
  set({ pending: paths });
  if (!requireUser()) return;
  if (
    paths.length > 1 ||
    (get().page !== "Quick Share" && get().local.access.role !== "private")
  ) {
    modal("batch");
    return;
  }
  await upload("");
}
export async function upload(group: string) {
  const s = get(),
    parent =
      s.page === "My Drive" && !s.search
        ? s.trail.at(-1)!
        : s.page === "Quick Share"
          ? s.destination
          : s.local.destination;
  await call("upload_files", {
    paths: s.pending,
    options: {
      parent: parent.id,
      access: s.page === "Quick Share" ? s.access : s.local.access,
      copy: s.page === "Quick Share" ? s.copy : s.local.copy,
      group,
      media: s.settings.media,
    },
  });
  set({ pending: [], modal: undefined });
  toast("Added to uploads");
  await reload();
}
export async function download(f: FileItem, format = "") {
  await call("download_file", { file: f.id, format });
  await reload();
  toast("Added to downloads");
}
export async function batch(
  items: FileItem[],
  fn: (f: FileItem) => Promise<unknown>,
) {
  const uid = get().active;
  try {
    for (const f of items) {
      if (get().active !== uid)
        throw Error("Account changed. Remaining actions stopped.");
      await fn(f);
    }
    set({ selected: [], modal: undefined });
    toast("Done");
  } finally {
    refresh();
  }
}
export function trash(items: FileItem[]) {
  if (!items.length) return;
  const del = items.every((f) => f.trashed);
  ask(
    del ? "Delete permanently?" : "Move to trash?",
    items.length === 1
      ? items[0].name
      : `${items.length} items${del ? " will be deleted permanently." : ""}`,
    () =>
      batch(items, (f) =>
        drive(
          del
            ? { op: "delete", file: f.id, confirm: "DELETE" }
            : { op: "trash", file: f.id, value: true },
        ),
      ),
  );
}
export function openFile(file: FileItem) {
  if (file.shortcutDetails) {
    task(
      drive({ op: "get", file: file.shortcutDetails.targetId }).then(openFile),
    );
    return;
  }
  const { local, page, trail, search } = get();
  saveLocal({
    recent: [file, ...local.recent.filter((f) => f.id !== file.id)].slice(
      0,
      60,
    ),
  });
  if (isFolder(file)) {
    set({
      page: "My Drive",
      trail: [...(page === "My Drive" && !search ? trail : [root]), file],
      search: "",
      selected: [],
      files: [],
    });
    return;
  }
  set({ selected: [file], modal: "preview" });
}
export const isFolder = (f: FileItem) =>
  f.mimeType === "application/vnd.google-apps.folder";
export const workspace = (f: FileItem) =>
  f.mimeType.startsWith("application/vnd.google-apps.") &&
  !isFolder(f) &&
  !f.shortcutDetails;
export function bytes(b?: number | string) {
  if (b == null) return "—";
  let n = Number(b),
    i = 0;
  while (n >= 1024 && i < 5) {
    n /= 1024;
    i++;
  }
  return Math.round(n * 10) / 10 + " " + ["B", "KB", "MB", "GB", "TB", "PB"][i];
}
export const date = (n: string | number | undefined) =>
  n
    ? new Date(n).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";
export const fileType = (f: FileItem) =>
  isFolder(f)
    ? "Folder"
    : f.shortcutDetails
      ? "Shortcut"
      : workspace(f)
        ? "Google " + f.mimeType.split(".").pop()
        : f.name.includes(".")
          ? f.name.split(".").pop()?.toUpperCase() + " file"
          : f.mimeType;
export const running = (j: Job) =>
  !["Completed", "Cancelled", "Failed", "Paused"].includes(j.state);
export async function init() {
  if (native) {
    const win = getCurrentWindow();
    await Promise.all([
      listen("spotlight", () => {
        if (!floating && !get().modal) modal("palette");
      }),
      listen("changed", () => task(reload())),
      listen<string>("problem", (e) => problem(e.payload)),
      listen<string>("copied", (e) => {
        if (e.payload === get().active) toast("Link copied to clipboard");
      }),
      listen<Job>("transfer", ({ payload: j }) => {
        if (j.owner !== get().active) return;
        set((s) => ({
          transfers: s.transfers.some((t) => t.id === j.id)
            ? s.transfers.map((t) => (t.id === j.id ? j : t))
            : [j, ...s.transfers],
        }));
        if (j.state === "Completed") {
          refresh();
          if (j.kind === "link" || j.kind === "upload") task(reload());
        }
      }),
      win.onDragDropEvent(({ payload: p }) => {
        set({ dragging: p.type === "over" || p.type === "enter" });
        if (p.type === "drop") task(stage(p.paths));
      }),
    ]);
  }
  await reload();
}
