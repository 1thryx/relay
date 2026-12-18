import { useState, useRef, useEffect } from "react";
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
  const branch = (n: string) => n === "alternate" || n.startsWith("route");
  const canvasHeight = Math.max(
    520,
    218 + 86 * (d.routes.length + (d.branchParent ? 1 : 0)),
  );
  const [query, search] = useState("");
  const space = useRef<HTMLDivElement>(null);
  const [view, viewport] = useState({ x: 0, y: 0, w: 0, h: 0 });
  function measure() {
    const t = space.current;
    if (t)
      viewport({
        x: t.scrollLeft / zoom,
        y: t.scrollTop / zoom,
        w: t.clientWidth / zoom,
        h: t.clientHeight / zoom,
      });
  }
  useEffect(() => {
    const el = space.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [zoom, canvasHeight]);
  function center(x: number, y: number) {
    const el = space.current;
    if (el)
      el.scrollTo({
        left: x * zoom - el.clientWidth / 2,
        top: y * zoom - el.clientHeight / 2,
      });
  }
  function labelOf(n: string) {
    return n.startsWith("route")
      ? d.routes[Number(n.slice(5)) - 1]?.label || "Choose destination"
      : desc[n];
  }
  const focus = (n: string) => {
    if (n.startsWith("route")) {
      document.getElementById(n)?.scrollIntoView({ block: "center" });
      return;
    }
    document
      .querySelectorAll(".flowEditor>article")
      [n === "watch" ? 0 : n === "filter" ? 1 : 2]?.scrollIntoView({
        block: "center",
      });
  };
  const place = (i: number) =>
    pos[nodes[i]] ||
    (branch(nodes[i])
      ? {
          x: d.waitMinutes ? 528 : 358,
          y: 125 + 86 * (i - nodes.findIndex(branch)),
        }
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
        <input
          type="search"
          className="findNode"
          placeholder="Find a step"
          value={query}
          onChange={(e) => search(e.target.value)}
          aria-label="Find step"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const index = nodes.findIndex((n) =>
                (n + " " + labelOf(n))
                  .toLowerCase()
                  .includes(query.toLowerCase().trim()),
              );
              if (index !== -1) {
                const p = place(index);
                center(p.x + 68, p.y + 30);
                space.current
                  ?.querySelectorAll<HTMLButtonElement>(".flowNode")
                  [index]?.focus({ preventScroll: true });
              }
            }
          }}
        />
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
              space.current?.scrollTo(0, 0);
              scale(0.86);
            }}
          />
        </div>
      </div>
      <div
        className="nodeSpace"
        ref={space}
        onScroll={measure}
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
              y: Math.max(0, Math.min(canvasHeight - 90, a.at.y + dy / zoom)),
            },
          }));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div
          style={{
            width: 2000 * zoom,
            height: canvasHeight * zoom,
            overflow: "hidden",
          }}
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
              height={canvasHeight}
              style={{ position: "absolute", pointerEvents: "none" }}
            >
              {nodes.slice(1).map((n, i) => {
                const a = place(branch(n) ? (d.waitMinutes ? 2 : 1) : i),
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
                I = icons[n] ?? CloudUpload;
              const route = n.startsWith("route")
                ? d.routes[Number(n.slice(5)) - 1]
                : undefined;
              const label = labelOf(n);
              return (
                <button
                  key={n}
                  className={
                    "flowNode" +
                    (query &&
                    !(n + " " + label)
                      .toLowerCase()
                      .includes(query.toLowerCase())
                      ? " dimNode"
                      : "")
                  }
                  title={label + " · Double-click to configure"}
                  style={{ left: p.x, top: p.y }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { id: n, at: p, x: e.clientX, y: e.clientY };
                  }}
                  onClick={(e) => {
                    if (!e.detail) focus(n);
                  }}
                  onDoubleClick={() => focus(n)}
                >
                  <I size={17} />
                  <div className="min-w-0">
                    <b>{route ? "Route " + n.slice(5) : n}</b>
                    <small className="truncate">{label}</small>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="row between flex-wrap">
        <button
          type="button"
          className="stepOverview"
          aria-label="Workflow overview"
          title="Click to pan. Use arrow keys to explore."
          onClick={(e) => {
            if (!e.detail) {
              center(0, 0);
              return;
            }
            const r = e.currentTarget.getBoundingClientRect();
            center(
              ((e.clientX - r.left) * 2000) / r.width,
              ((e.clientY - r.top) * canvasHeight) / r.height,
            );
          }}
          onKeyDown={(e) => {
            if (
              ["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(
                e.key,
              )
            ) {
              e.preventDefault();
              space.current?.scrollBy(
                e.key === "ArrowRight" ? 120 : e.key === "ArrowLeft" ? -120 : 0,
                e.key === "ArrowUp" ? -90 : e.key === "ArrowDown" ? 90 : 0,
              );
            }
          }}
        >
          <svg
            viewBox={"0 0 2000 " + canvasHeight}
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            aria-hidden
          >
            {nodes.map((n, i) => {
              const p = place(i);
              return (
                <rect
                  key={n}
                  x={p.x}
                  y={p.y}
                  width="137"
                  height="60"
                  rx="18"
                  fill="var(--violet)"
                />
              );
            })}
            <rect
              x={view.x + 6}
              y={view.y + 6}
              width={Math.min(1988, Math.max(0, view.w - 12))}
              height={Math.max(0, view.h - 12)}
              rx="16"
              fill="currentColor"
              fillOpacity=".08"
              strokeWidth="10"
              stroke="currentColor"
            />
          </svg>
        </button>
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
