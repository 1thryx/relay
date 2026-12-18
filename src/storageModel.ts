import type { FileItem } from "./store";
export type Indexed = FileItem & {
  owner: string;
  md5Checksum?: string;
  quotaBytesUsed?: string;
};
export const bins = [
  "Images",
  "Video",
  "Audio",
  "Documents",
  "Archives",
  "Other",
];
export const hues = [
  "#978cff",
  "#57c4e7",
  "#efa664",
  "#4ecdab",
  "#ed83aa",
  "#8a96b3",
];
export const folder = (f: Indexed) =>
  f.mimeType === "application/vnd.google-apps.folder";
export function category(f: Indexed) {
  const kind = f.mimeType.split("/")[0];
  if (kind === "image") return 0;
  if (kind === "video") return 1;
  if (kind === "audio") return 2;
  if (/zip|archive|tar|rar|7z/.test(f.mimeType)) return 4;
  if (/text|pdf|document|sheet|excel|presentation|msword/.test(f.mimeType))
    return 3;
  return 5;
}
export const key = (f: Indexed) => f.owner + "/" + f.id;
export function analyze(items: Indexed[], now = Date.now(), inactiveDays = 90) {
  const groups = new Map<string, Indexed[]>(),
    folders = new Map<string, Indexed>(),
    sizes = new Map<string, number>(),
    typeSizes = bins.map(() => 0);
  let total = 0,
    recover = 0;
  const files: Indexed[] = [];
  for (const f of items) {
    if (folder(f)) {
      folders.set(key(f), f);
      continue;
    }
    const n = Number(f.size ?? f.quotaBytesUsed ?? 0);
    total += n;
    typeSizes[category(f)] += n;
    files.push(f);
    if (f.md5Checksum && n > 0) {
      const hash = f.md5Checksum + ":" + n;
      if (!groups.has(hash)) groups.set(hash, []);
      groups.get(hash)!.push(f);
    }
  }
  for (const f of files) {
    let parent = f.parents?.[0];
    const seen = new Set();
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      const id = f.owner + "/" + parent;
      sizes.set(
        id,
        (sizes.get(id) || 0) + Number(f.size ?? f.quotaBytesUsed ?? 0),
      );
      parent = folders.get(id)?.parents?.[0];
    }
  }
  const value = (f: Indexed) =>
    folder(f)
      ? sizes.get(key(f)) || 0
      : Number(f.size ?? f.quotaBytesUsed ?? 0);
  const largest = (a: Indexed, b: Indexed) => value(b) - value(a);
  files.sort(largest);
  const duplicates = [...groups.values()]
    .filter((g) => g.length > 1)
    .sort((a, b) => largest(a[0], b[0]));
  for (const copies of duplicates)
    recover += value(copies[0]) * (copies.length - 1);
  const old = files.filter(
    (f) =>
      Math.max(
        Date.parse(f.modifiedTime) || 0,
        Date.parse(f.viewedByMeTime || "") || 0,
      ) <
      now - inactiveDays * 86400000,
  );
  return {
    files,
    folders: [...folders.values()].sort(largest),
    old,
    duplicates,
    typeSizes,
    recover,
    total,
    value,
  };
}

export function relatedFiles(files: Indexed[], exactSize: boolean) {
  const groups = new Map<string, Indexed[]>();
  for (const f of files) {
    const stem = f.name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\.[^.]+$/, "")
      .replace(/(?:[\s_-]+(?:copy|v\d+|final|edited)|\s*\(\d+\))+$/gi, "")
      .replace(/[\s._-]+/g, " ")
      .trim();
    if (!stem || stem.length < 3) continue;
    const group = exactSize ? stem + "|" + f.mimeType + "|" + f.size : stem;
    if (exactSize && !(Number(f.size) > 0)) continue;
    const bucket = groups.get(group) ?? [];
    bucket.push(f);
    groups.set(group, bucket);
  }
  return [...groups.values()].filter(
    (g) => g.length > 1 && (!exactSize || g.some((f) => !f.md5Checksum)),
  );
}

export function visibleTree(items: Indexed[]) {
  const dirs = new Set(items.filter(folder).map(key));
  const children = new Map<string, Indexed[]>();
  for (const f of items) {
    const id = f.parents?.[0] ? f.owner + "/" + f.parents[0] : "";
    const parent = dirs.has(id) && id !== key(f) ? id : "";
    const list = children.get(parent) ?? [];
    list.push(f);
    children.set(parent, list);
  }
  return children;
}
