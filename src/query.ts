import type { Indexed } from "./storageModel";
export type Hit = Indexed & { path?: string };
export function searchFilter(
  query: string,
  accounts: Record<string, string>,
  tags: Record<string, string[]>,
  now = new Date(),
) {
  const filters = (query.match(/(?:[^\s"]+|"[^"]*")+/g) || []).map((token) => {
    const t = token.replace(/"/g, "").toLowerCase();
    const [key, ...rhs] = t.split(":");
    const v = rhs.join(":");
    const contains = (s?: string) => Boolean(s?.toLowerCase().includes(v));
    if (!v) return (f: Hit) => f.name.toLowerCase().includes(t);
    switch (key) {
      case "type":
      case "ext":
        return (f: Hit) =>
          f.name.toLowerCase().endsWith("." + v) ||
          f.mimeType.toLowerCase().split("/").includes(v);
      case "name":
        return (f: Hit) => contains(f.name);
      case "mime":
        return (f: Hit) => contains(f.mimeType);
      case "account":
        return (f: Hit) => contains(accounts[f.owner]);
      case "provider":
        return (f: Hit) => (f.owner === "local" ? "local" : "drive") === v;
      case "folder":
        return (f: Hit) =>
          contains(f.path?.replace(/[\\/][^\\/]+$/, "")) ||
          !!f.parents?.some(contains);
      case "tag":
        return (f: Hit) => tags[f.owner + "/" + f.id]?.some(contains);
      case "shared":
        return (f: Hit) => f.shared !== undefined && String(f.shared) === v;
      case "size": {
        const m = /^(>=|<=|<|>|=)?(\d+(?:\.\d+)?)([kmgt]?)i?b?$/.exec(v);
        if (!m) throw Error("Use size:>100MB or size:<=2GB.");
        const n = Number(m[2]) * 1024 ** " kmgt".indexOf(m[3] || " ");
        return (f: Hit) => {
          const b = Number(f.size);
          return m[1] === ">"
            ? b > n
            : m[1] === "<"
              ? b < n
              : m[1] === "<="
                ? b <= n
                : m[1] === ">="
                  ? b >= n
                  : b === n;
        };
      }
      case "created":
      case "modified": {
        const date = v === "today" ? now : new Date(v + "T00:00:00");
        if (Number.isNaN(date.getTime()))
          throw Error("Choose today or a date like 2026-12-17.");
        return (f: Hit) =>
          new Date(
            key === "created" ? f.createdTime : f.modifiedTime,
          ).toDateString() === date.toDateString();
      }
      default:
        return (f: Hit) => f.name.toLowerCase().includes(t);
    }
  });
  return (f: Hit) => filters.every((test) => test(f));
}
