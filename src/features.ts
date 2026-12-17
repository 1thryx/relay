import type { FileItem, Job } from "./store";

export function filterJobs(
  jobs: Job[],
  mode: string,
  search: string,
  status: string,
  sort: string,
) {
  const q = search.trim().toLowerCase();
  const matches = jobs.filter((j) => {
    if (mode === "Downloads" && j.kind !== "download") return false;
    if (mode === "Uploads" && j.kind === "download") return false;
    if (
      status === "Active"
        ? ["Paused", "Completed", "Failed", "Cancelled"].includes(j.state)
        : status !== "All" && status !== j.state
    )
      return false;
    return !q || j.name.toLowerCase().includes(q);
  });
  return matches.sort((a, b) =>
    sort === "Largest"
      ? b.size - a.size
      : sort === "Oldest"
        ? a.created - b.created
        : sort === "Name"
          ? a.name.localeCompare(b.name, undefined, { numeric: true })
          : b.created - a.created,
  );
}
export function completedLinks(jobs: Job[]) {
  return [
    ...new Set(
      jobs
        .filter(
          (j) => j.state === "Completed" && j.kind !== "download" && j.link,
        )
        .map((j) => j.link),
    ),
  ];
}

export type RenameOptions = {
  prefix: string;
  find: string;
  replacement: string;
  suffix: string;
  number: boolean;
  start: number;
};
export const initialRename: RenameOptions = {
  prefix: "",
  find: "",
  replacement: "",
  suffix: "",
  number: false,
  start: 1,
};
export function renamePlan(files: FileItem[], opts: RenameOptions) {
  const result = files.map((f, i) => {
    const dot = f.name.lastIndexOf(".");
    const preserve =
      dot > 0 &&
      dot < f.name.length - 1 &&
      f.mimeType !== "application/vnd.google-apps.folder";
    const stem = preserve ? f.name.slice(0, dot) : f.name,
      ext = preserve ? f.name.slice(dot) : "";
    const base = opts.find
      ? stem.split(opts.find).join(opts.replacement)
      : stem;
    const seq = opts.number
      ? "-" +
        String(i + opts.start).padStart(
          Math.max(2, String(opts.start + files.length - 1).length),
          "0",
        )
      : "";
    const newStem = (opts.prefix + base + opts.suffix + seq).trim();
    const name = newStem + ext;
    const invalid =
      !newStem ||
      [".", ".."].includes(name) ||
      /[\\/\x00-\x1f\x7f-\x9f]/.test(name) ||
      new TextEncoder().encode(name).length > 250;
    return { file: f, name, invalid, changed: name !== f.name };
  });
  const names = new Set<string>();
  const repeated = result.some(({ name }) => {
    const key = name.normalize("NFC").toLowerCase();
    if (names.has(key)) return true;
    names.add(key);
    return false;
  });
  const changes = result.filter((r) => r.changed);
  const issue =
    opts.number &&
    (!Number.isSafeInteger(opts.start) || opts.start < 0 || opts.start > 999999)
      ? "Choose a starting number from 0 to 999999."
      : result.some((r) => r.invalid)
        ? "Use a nonempty name without slashes, under 251 bytes."
        : repeated && changes.length
          ? "Some names repeat. Add numbering to make them distinct."
          : "";
  return { result, changes, issue };
}
export function matchesOrder<T extends { id: string }>(
  list: T[],
  selected: T[],
) {
  const ids = new Set(selected.map((f) => f.id));
  const sorted = list.filter((f) => ids.has(f.id));
  return sorted.length === selected.length ? sorted : selected;
}
export function selectionBytes(files: FileItem[]) {
  const known = files.filter(
    (f) => f.size != null && Number.isFinite(Number(f.size)),
  );
  return {
    total: known.reduce((n, f) => n + Number(f.size), 0),
    known: known.length,
  };
}
