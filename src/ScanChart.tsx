import { useMemo, useState } from "react";
import type { Scan } from "./GlobalSearch";
import {
  type Indexed,
  hues,
  category,
  visibleTree,
  key,
  folder,
} from "./storageModel";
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
  folders,
  value,
  scans,
}: {
  files: Indexed[];
  folders: Indexed[];
  value: (file: Indexed) => number;
  scans: Record<string, Omit<Scan, "files">>;
}) {
  const { active, accounts } = useApp();
  const [trail, walk] = useState<Indexed[]>([]),
    [hierarchy, toggle] = useState(false);
  const tree = useMemo(
    () => visibleTree([...files, ...folders]),
    [files, folders],
  );
  const level = trail.length ? key(trail.at(-1)!) : "";
  const entries = hierarchy
    ? [...(tree.get(level) ?? [])].sort((a, b) => value(b) - value(a))
    : files;
  const cells = tiles(
    entries
      .slice(0, 18)
      .map((f) => ({ f, size: value(f) }))
      .filter((t) => t.size > 0),
  );
  return (
    <details className="indexPanel">
      <summary>Storage map and quota history</summary>
      {Object.entries(scans).map(([id, r]) => {
        const current = r.usage[0],
          max = Math.max(...r.usage.map((p) => p.used), 1);
        return (
          <div key={id}>
            <p className="intro">
              {accounts.find((a) => a.id === id)?.email} ·{" "}
              {new Date(r.at).toLocaleString()}
              {r.cached
                ? " · cached"
                : r.incremental
                  ? " · changes applied"
                  : ""}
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
        map shows up to 18 largest visible{" "}
        {hierarchy
          ? "items at this level. Select a folder to explore it."
          : "files by size."}
      </p>
      <div className="row flex-wrap mapNav">
        <button aria-pressed={!hierarchy} onClick={() => toggle(false)}>
          Largest files
        </button>
        <button
          aria-pressed={hierarchy}
          onClick={() => {
            toggle(true);
            walk([]);
          }}
        >
          Folder map
        </button>
        {hierarchy &&
          trail.map((f, i) => (
            <button
              key={key(f)}
              className="subtle truncate"
              title={f.name}
              onClick={() => walk(trail.slice(0, i + 1))}
            >
              › {f.name}
            </button>
          ))}
      </div>
      {hierarchy && !cells.length && (
        <small>No visible file sizes inside this folder.</small>
      )}
      {!!cells.length && (
        <div className="fileMap">
          {cells.map(({ f, size, x, y, w, h }) => (
            <button
              key={f.owner + f.id}
              title={f.name + " · " + bytes(size)}
              aria-label={f.name}
              disabled={!folder(f) && f.owner !== active && !f.webViewLink}
              onClick={() =>
                folder(f)
                  ? walk([...trail, f])
                  : f.owner === active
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
                  {folder(f) ? "▸ " : ""}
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
