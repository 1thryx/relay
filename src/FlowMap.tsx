import { useState, useRef } from "react";
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Clipboard,
  Copy,
  Undo2,
  Redo2,
  FolderOpen,
  Filter,
  Timer,
  Image,
  FilePenLine,
  CloudUpload,
  Link2,
} from "lucide-react";
import { type Flow, stages, recipe, parseRecipe } from "./workflowModel";
import { IconButton } from "./ui";
import { task, cmd, toast } from "./store";
import { leaf } from "./workspace";
const icons: Record<string, typeof FolderOpen> = {
  watch: FolderOpen,
  filter: Filter,
  wait: Timer,
  optimize: Image,
  rename: FilePenLine,
  upload: CloudUpload,
  alternate: CloudUpload,
  viewer: Link2,
  clipboard: Clipboard,
};
type Point = { x: number; y: number };
export function FlowMap({
  draft: d,
  patch,
  empty,
}: {
  draft: Flow;
  patch: (v: Partial<Flow>) => void;
  empty: Flow;
}) {
  const nodes = stages(d);
  const [zoom, scale] = useState(0.86),
    [pos, move] = useState<Record<string, Point>>({}),
    [past, back] = useState<Flow[]>([]),
    [future, forward] = useState<Flow[]>([]),
    [raw, write] = useState("");
  const drag = useRef<{
    id: string;
    at: Point;
    x: number;
    y: number;
    pan?: boolean;
  } | null>(null);
  const desc: Record<string, string> = {
    watch: d.source ? leaf(d.source) : "Choose folder",
    filter: d.extensions || d.logic + " conditions",
    wait: d.waitMinutes + " min",
    optimize: "WebP / MP4",
    rename: d.rename,
    upload: d.destination,
    alternate: d.branchExtensions + " → " + d.branchLabel,
    viewer: "Anyone with link",
    clipboard: "Copy link",
  };
  const place = (i: number) =>
    pos[nodes[i]] ||
    (nodes[i] === "alternate"
      ? { x: d.waitMinutes ? 528 : 358, y: 125 }
      : { x: 18 + i * 170, y: 36 });
  function change(p: Partial<Flow>) {
    back([...past, d].slice(-20));
    patch(p);
    forward([]);
  }
  return (
    <div className="canvasFrame">
      <div className="row between flex-wrap">
        <b>Delivery sequence</b>
        <div className="row tight">
          <IconButton
            icon={Undo2}
            title="Undo sequence edit"
            disabled={!past.length}
            click={() => {
              patch(past.at(-1)!);
              back(past.slice(0, -1));
              forward([...future, d]);
            }}
          />
          <IconButton
            icon={Redo2}
            title="Redo sequence edit"
            disabled={!future.length}
            click={() => {
              patch(future.at(-1)!);
              forward(future.slice(0, -1));
              back([...past, d]);
            }}
          />
          <IconButton
            icon={ZoomOut}
            title="Zoom out"
            disabled={zoom <= 0.5}
            click={() => scale(zoom - 0.1)}
          />
          <IconButton
            icon={ZoomIn}
            title="Zoom in"
            disabled={zoom >= 1.4}
            click={() => scale(zoom + 0.1)}
          />
          <IconButton
            icon={RotateCcw}
            title="Auto layout"
            click={() => {
              move({});
              scale(0.86);
            }}
          />
        </div>
      </div>
      <div
        className="nodeSpace"
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button")) return;
          const t = e.currentTarget;
          t.setPointerCapture(e.pointerId);
          drag.current = {
            id: "",
            at: { x: t.scrollLeft, y: t.scrollTop },
            x: e.clientX,
            y: e.clientY,
            pan: true,
          };
        }}
        onPointerMove={(e) => {
          const a = drag.current;
          if (!a) return;
          const dx = e.clientX - a.x,
            dy = e.clientY - a.y;
          if (a.pan) {
            e.currentTarget.scrollTo(a.at.x - dx, a.at.y - dy);
            return;
          }
          move((p) => ({
            ...p,
            [a.id]: {
              x: Math.max(0, Math.min(1800, a.at.x + dx / zoom)),
              y: Math.max(0, Math.min(420, a.at.y + dy / zoom)),
            },
          }));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div
          style={{ width: 2000 * zoom, height: 520 * zoom, overflow: "hidden" }}
        >
          <div
            style={{
              transform: "scale(" + zoom + ")",
              transformOrigin: "0 0",
              position: "relative",
            }}
          >
            <svg
              width="2000"
              height="520"
              style={{ position: "absolute", pointerEvents: "none" }}
            >
              {nodes.slice(1).map((n, i) => {
                const a = place(
                    n === "alternate" ? (d.waitMinutes ? 2 : 1) : i,
                  ),
                  b = place(i + 1);
                return (
                  <path
                    key={n}
                    d={
                      "M" +
                      (a.x + 137) +
                      " " +
                      (a.y + 30) +
                      " C" +
                      (a.x + 175) +
                      " " +
                      (a.y + 30) +
                      " " +
                      (b.x - 35) +
                      " " +
                      (b.y + 30) +
                      " " +
                      b.x +
                      " " +
                      (b.y + 30)
                    }
                    fill="none"
                    stroke="var(--violet)"
                    strokeWidth={2}
                  />
                );
              })}
            </svg>
            {nodes.map((n, i) => {
              const p = place(i),
                I = icons[n];
              return (
                <button
                  key={n}
                  className="flowNode"
                  style={{ left: p.x, top: p.y }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { id: n, at: p, x: e.clientX, y: e.clientY };
                  }}
                  onClick={(e) => {
                    if (e.detail === 0)
                      document
                        .querySelectorAll(".flowEditor>article")
                        [
                          n === "watch" ? 0 : n === "filter" ? 1 : 2
                        ]?.scrollIntoView({ block: "center" });
                  }}
                  onDoubleClick={() =>
                    document
                      .querySelectorAll(".flowEditor>article")
                      [
                        n === "watch" ? 0 : n === "filter" ? 1 : 2
                      ]?.scrollIntoView({ block: "center" })
                  }
                >
                  <I size={17} />
                  <div className="min-w-0">
                    <b>{n}</b>
                    <small className="truncate">{desc[n]}</small>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="row flex-wrap">
        {(["optimize", "rename", "copy"] as const).map((k) => (
          <button
            key={k}
            className={d[k] ? "selected" : ""}
            onClick={() =>
              change(
                k === "rename"
                  ? { rename: d.rename ? "" : "{date}_{original_name}" }
                  : { [k]: !d[k] },
              )
            }
          >
            {d[k] ? "Remove " : "Add "}
            {k === "copy" ? "clipboard" : k}
          </button>
        ))}
      </div>
      <small>
        Drag to arrange. Double-click a step to edit it below. Steps run in
        connection order.
      </small>
      <details>
        <summary>Transfer this recipe</summary>
        <p>
          Excludes the account, local folder, Drive destination, existing files
          switch and public access. Review any text in filters before copying.
        </p>
        <textarea
          rows={4}
          placeholder="Paste a version 1 recipe"
          value={raw}
          onChange={(e) => write(e.target.value)}
          maxLength={8192}
        />
        <div className="row flex-wrap">
          <button
            onClick={() =>
              task(cmd("copy", recipe(d)).then(() => toast("Recipe copied")))
            }
          >
            <Copy />
            Copy recipe
          </button>
          <button
            disabled={!raw.trim()}
            onClick={() =>
              task(
                (async () => {
                  change(parseRecipe(raw, empty));
                  write("");
                })(),
              )
            }
          >
            Load as draft
          </button>
        </div>
      </details>
    </div>
  );
}
