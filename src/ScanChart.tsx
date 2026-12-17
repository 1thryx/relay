import type { Scan } from "./GlobalSearch";
import { type Indexed, hues, category } from "./storageModel";
import { bytes, openFile, web, useApp } from "./store";
type Tile = { f: Indexed; size: number };
// Balanced binary partition with proportional areas.
export function tiles(
  items: Tile[],
  x = 0,
  y = 0,
  w = 100,
  h = 100,
): Array<Tile & { x: number; y: number; w: number; h: number }> {
  if (items.length === 0) return [];
  if (items.length === 1) return [{ ...items[0], x, y, w, h }];
  const total = items.reduce((s, i) => s + i.size, 0);
  let split = 1,
    sum = items[0].size;
  while (split < items.length - 1 && sum < total / 2)
    sum += items[split++].size;
  const ratio = sum / total,
    left = items.slice(0, split),
    right = items.slice(split);
  return w * 2 > h
    ? [
        ...tiles(left, x, y, w * ratio, h),
        ...tiles(right, x + w * ratio, y, w * (1 - ratio), h),
      ]
    : [
        ...tiles(left, x, y, w, h * ratio),
        ...tiles(right, x, y + h * ratio, w, h * (1 - ratio)),
      ];
}
export function ScanChart({
  files,
  scans,
}: {
  files: Indexed[];
  scans: Record<string, Omit<Scan, "files">>;
}) {
  const { active, accounts } = useApp();
  const cells = tiles(
    files
      .slice(0, 18)
      .map((f) => ({ f, size: Number(f.size ?? f.quotaBytesUsed ?? 0) }))
      .filter((t) => t.size > 0),
  );
  return (
    <details className="indexPanel">
      <summary>Largest files map and quota history</summary>
      {Object.entries(scans).map(([id, r]) => {
        const current = r.usage[0],
          max = Math.max(...r.usage.map((p) => p.used), 1);
        return (
          <div key={id}>
            <p className="intro">
              {accounts.find((a) => a.id === id)?.email} ·{" "}
              {new Date(r.at).toLocaleString()}
              {r.cached ? " · cached" : ""}
            </p>
            {current ? (
              <>
                <b>
                  {bytes(current.used)} used{" "}
                  {current.capacity ? "of " + bytes(current.capacity) : ""} ·{" "}
                  {current.day}
                </b>
                {r.usage.length > 1 ? (
                  <div className="usageHistory">
                    {[...r.usage].reverse().map((u) => (
                      <i
                        key={u.day}
                        style={{
                          height: Math.max(2, (u.used / max) * 100) + "%",
                        }}
                        title={u.day + " · " + bytes(u.used)}
                      />
                    ))}
                  </div>
                ) : (
                  <small> Daily samples appear as you use this account.</small>
                )}
              </>
            ) : (
              <small>No quota samples yet.</small>
            )}
          </div>
        );
      })}
      <p className="intro">
        Google quota can include trash, older versions and other services. The
        map compares the largest 18 visible files by byte size.
      </p>
      {!!cells.length && (
        <div className="fileMap">
          {cells.map(({ f, size, x, y, w, h }) => (
            <button
              key={f.owner + f.id}
              title={f.name + " · " + bytes(size)}
              aria-label={f.name}
              disabled={f.owner !== active && !f.webViewLink}
              onClick={() =>
                f.owner === active
                  ? openFile(f)
                  : f.webViewLink && web(f.webViewLink)
              }
              style={{
                top: y + "%",
                left: x + "%",
                width: w + "%",
                height: h + "%",
                backgroundColor: hues[category(f)],
              }}
            >
              {w > 8 && h > 10 && (
                <span className="truncate">
                  {f.name}
                  <br />
                  {bytes(size)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </details>
  );
}
