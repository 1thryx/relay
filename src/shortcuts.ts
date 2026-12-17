import {
  go,
  get,
  set,
  modal,
  pick,
  task,
  cmd,
  copyLinks,
  refresh,
  upFolder,
  openFile,
  isFolder,
  requireUser,
  trash,
  floating,
} from "./store";
export const bindings: Record<string, string> = {
  "Upload files": "Ctrl+U",
  "Switch account": "Ctrl+Shift+A",
  "Command palette": "Ctrl+K",
  "Search Drive": "Ctrl+F",
  "Select all": "Ctrl+A",
  "Copy links": "Ctrl+C",
  "New folder": "Ctrl+Shift+N",
  Rename: "F2",
  Refresh: "F5",
  "Move to trash": "Delete",
};
export function keyName(e: KeyboardEvent) {
  return [
    e.ctrlKey && "Ctrl",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    e.key.length === 1 ? e.key.toUpperCase() : e.key,
  ]
    .filter(Boolean)
    .join("+");
}
export function shortcuts(e: KeyboardEvent) {
  const s = get(),
    f = s.selected[0],
    k = keyName(e);
  if (e.key === "Escape") {
    if (s.modal) modal();
    else set({ selected: [], search: "" });
    return;
  }
  if (
    s.modal ||
    /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName)
  )
    return;
  if (!floating && e.altKey && e.key === "ArrowUp" && s.page === "My Drive") {
    e.preventDefault();
    upFolder();
    return;
  }
  if (
    !floating &&
    e.code === "Space" &&
    !e.altKey &&
    !e.ctrlKey &&
    f &&
    !isFolder(f) &&
    !(e.target as HTMLElement)?.closest("button,[role=separator]")
  ) {
    e.preventDefault();
    openFile(f);
    return;
  }
  const action = Object.keys(bindings).find(
    (a) => (s.settings.keys[a] || bindings[a]) === k,
  );
  if (k === "Ctrl+V") {
    e.preventDefault();
    task(pick("paste"));
    return;
  }
  if (k === s.settings.hotkey) {
    e.preventDefault();
    task(cmd("quick"));
    return;
  }
  if (floating && action !== "Switch account" && action !== "Upload files")
    return;
  if (!action) return;
  e.preventDefault();
  switch (action) {
    case "Switch account":
      modal("account");
      break;
    case "Command palette":
      modal("palette");
      break;
    case "Upload files":
      task(pick());
      break;
    case "Search Drive":
      go("My Drive");
      window.setTimeout(() => document.getElementById("search")?.focus(), 120);
      break;
    case "Select all":
      set({ selected: s.files });
      break;
    case "Copy links":
      if (f) copyLinks(s.selected);
      break;
    case "New folder":
      if (requireUser()) modal("folder");
      break;
    case "Rename":
      if (f && !s.selected.some((v) => v.trashed))
        modal(s.selected.length > 1 ? "batchRename" : "rename");
      break;
    case "Refresh":
      refresh();
      break;
    case "Move to trash":
      if (f) trash(s.selected);
      break;
  }
}
