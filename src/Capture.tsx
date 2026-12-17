import { Recorder } from "./Recorder";
import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Camera,
  Undo2,
  Redo2,
  Clipboard,
  FolderOpen,
  Layers2,
  Film,
} from "lucide-react";
import { ask, task, pick, call, go, toast, native, set } from "./store";
import { IconButton, useBusy } from "./ui";
import { desk, leaf } from "./workspace";
type Point = { x: number; y: number };
type Draw = {
  op: string;
  color: string;
  width: number;
  text: string;
  points: Point[];
};
export function cropBox(c: HTMLCanvasElement, items: Draw[]) {
  const mark = [...items].reverse().find((i) => i.op === "Crop");
  if (!mark) return { x: 0, y: 0, w: c.width, h: c.height };
  const a = mark.points[0],
    b = mark.points.at(-1)!;
  const x = Math.max(0, Math.floor(Math.min(a.x, b.x))),
    y = Math.max(0, Math.floor(Math.min(a.y, b.y)));
  return {
    x,
    y,
    w: Math.max(0, Math.min(c.width, Math.ceil(Math.max(a.x, b.x))) - x),
    h: Math.max(0, Math.min(c.height, Math.ceil(Math.max(a.y, b.y))) - y),
  };
}
function render(
  c: HTMLCanvasElement,
  base: ImageBitmap,
  items: Draw[],
  preview = true,
) {
  const g = c.getContext("2d", { alpha: false })!;
  g.fillStyle = "white";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(base, 0, 0);
  let index = 0;
  for (const { op, color, width, text, points } of items) {
    const a = points[0],
      b = points.at(-1)!,
      w = b.x - a.x,
      h = b.y - a.y;
    g.save();
    g.lineWidth = width;
    g.strokeStyle = g.fillStyle = color;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    if (op === "Crop") {
      g.restore();
      continue;
    }
    if (
      (op === "Pixelate" || op === "Blur") &&
      Math.abs(w) > 1 &&
      Math.abs(h) > 1
    ) {
      const x = Math.min(a.x, b.x),
        y = Math.min(a.y, b.y),
        dx = Math.abs(w),
        dy = Math.abs(h);
      const layer = document.createElement("canvas");
      const scale = op === "Pixelate" ? Math.max(6, width * 3) : 1;
      layer.width = Math.max(1, Math.ceil(dx / scale));
      layer.height = Math.max(1, Math.ceil(dy / scale));
      layer
        .getContext("2d")!
        .drawImage(c, x, y, dx, dy, 0, 0, layer.width, layer.height);
      g.rect(x, y, dx, dy);
      g.clip();
      g.imageSmoothingEnabled = false;
      if (op === "Blur") g.filter = "blur(" + Math.max(width, 3) + "px)";
      g.drawImage(layer, 0, 0, layer.width, layer.height, x, y, dx, dy);
      layer.width = 0;
    } else if (op === "Redact") {
      g.fillStyle = "black";
      g.fillRect(
        Math.floor(Math.min(a.x, b.x)),
        Math.floor(Math.min(a.y, b.y)),
        Math.ceil(Math.abs(w)) + 1,
        Math.ceil(Math.abs(h)) + 1,
      );
    } else if (op === "Rectangle") g.strokeRect(a.x, a.y, w, h);
    else if (op === "Highlight") {
      g.globalAlpha = 0.35;
      g.fillRect(a.x, a.y, w, h);
    } else if (op === "Ellipse") {
      g.ellipse(
        a.x + w / 2,
        a.y + h / 2,
        Math.abs(w / 2),
        Math.abs(h / 2),
        0,
        0,
        2 * Math.PI,
      );
      g.stroke();
    } else if (op === "Text") {
      g.font = "600 " + Math.max(14, width * 6) + "px Arial";
      g.fillText(text, a.x, a.y);
    } else if (op === "Number") {
      const r = 12 + width;
      g.arc(a.x, a.y, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "white";
      g.font = "bold " + r + "px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(++index), a.x, a.y);
    } else {
      g.moveTo(a.x, a.y);
      if (op === "Pen") {
        for (const p of points) g.lineTo(p.x, p.y);
      } else g.lineTo(b.x, b.y);
      if (op === "Arrow") {
        const t = Math.atan2(h, w);
        for (const u of [t + 0.55, t - 0.55]) {
          g.moveTo(b.x, b.y);
          g.lineTo(
            b.x - (width * 3 + 10) * Math.cos(u),
            b.y - (width * 3 + 10) * Math.sin(u),
          );
        }
      }
      g.stroke();
    }
    g.restore();
  }
  if (preview && items.some((d) => d.op === "Crop")) {
    const { x, y, w, h } = cropBox(c, items);
    g.save();
    g.fillStyle = "rgba(0,0,0,.66)";
    g.beginPath();
    g.rect(0, 0, c.width, c.height);
    g.rect(x, y, w, h);
    g.fill("evenodd");
    g.strokeStyle = "white";
    g.setLineDash([5, 5]);
    g.strokeRect(x, y, w, h);
    g.restore();
  }
}
export default function Capture() {
  const [paths, items] = useState<string[]>([]),
    [path, select] = useState(""),
    [source, image] = useState<ImageBitmap>(),
    [op, tool] = useState("Arrow"),
    [color, tint] = useState("#e85367"),
    [width, stroke] = useState(5),
    [text, label] = useState(""),
    [history, change] = useState<Draw[]>([]),
    [future, forward] = useState<Draw[]>([]),
    [saved, save] = useState(""),
    [resize, scale] = useState(100);
  const canvas = useRef<HTMLCanvasElement>(null),
    drawing = useRef<Draw | null>(null),
    { run, busy, error } = useBusy();
  useEffect(() => {
    if (!native) return;
    let mounted = true;
    const load = () =>
      task(
        desk().then((s) => {
          if (mounted)
            items(
              s.items
                .filter(
                  (f) => !f.missing && !f.folder && /\.png$/i.test(f.path),
                )
                .map((f) => f.path),
            );
        }),
      );
    const off = listen("shelf", load);
    load();
    return () => {
      mounted = false;
      off.then((fn) => fn());
    };
  }, []);
  useEffect(() => () => source?.close(), [source]);
  useEffect(() => {
    if (source && canvas.current) render(canvas.current, source, history);
  }, [source, history]);
  async function open(p: string) {
    const data = await call<ArrayBuffer>("canvas_image", { path: p });
    const frame = await createImageBitmap(
      new Blob([data], { type: "image/png" }),
    );
    select(p);
    scale(100);
    image(frame);
    change([]);
    forward([]);
    save("");
  }
  async function shoot() {
    const result = await call<{ files: string[] }>("tool", {
      op: "capture",
      paths: [],
      options: { consent: true },
    });
    await open(result.files[0]);
  }
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget,
      r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * c.width) / r.width,
      y: ((e.clientY - r.top) * c.height) / r.height,
    };
  };
  async function exportCopy() {
    if (!source || !canvas.current) return;
    const work = canvas.current;
    const { x, y, w, h } = cropBox(work, history);
    if (!w || !h) throw Error("Draw a larger crop or undo it.");
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round((w * resize) / 100));
    out.height = Math.max(1, Math.round((h * resize) / 100));
    render(work, source, history, false);
    const g = out.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(work, x, y, w, h, 0, 0, out.width, out.height);
    render(work, source, history);
    const png = await new Promise<Blob>((resolve, reject) =>
      out.toBlob(
        (b) => (b ? resolve(b) : reject(Error("Could not encode image."))),
        "image/png",
      ),
    );
    const result = await invoke<string>(
      "canvas_export",
      new Uint8Array(await png.arrayBuffer()),
    );
    save(result);
    toast("Saved a flattened PNG on this PC");
  }
  return (
    <div className="workspace bench scroll">
      <div className="row between flex-wrap">
        <h1>Capture</h1>
        <div className="row flex-wrap">
          <button
            onClick={() => {
              set({ launchTool: "record" });
              document
                .querySelector(".captureOptions")
                ?.scrollIntoView({ block: "nearest" });
            }}
          >
            <Film />
            Record screen
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              ask(
                "Capture all displays?",
                "Hide sensitive windows. Rivlea saves a local screenshot after three seconds. The original remains in Activity.",
                async () => {
                  task(run(shoot));
                },
              )
            }
          >
            <Camera />
            Screenshot · 3s
          </button>
        </div>
      </div>
      <Recorder open={open} />
      <p className="intro">
        Annotate a screenshot, or add a PNG and select it from your shelf.
        Exports are new images.
      </p>
      <div className="row flex-wrap">
        <button onClick={() => task(pick())}>
          <FolderOpen />
          Add PNG
        </button>
        <button onClick={() => task(pick("paste"))}>
          <Clipboard />
          Paste to shelf
        </button>
        <select
          disabled={busy || !paths.length}
          value={paths.includes(path) ? path : ""}
          aria-label="Open shelf PNG"
          onChange={(e) => {
            const p = e.target.value;
            if (!p) return;
            task(run(() => open(p)));
          }}
        >
          <option value="">Open shelf PNG</option>
          {paths.map((p) => (
            <option key={p} title={p} value={p}>
              {leaf(p)}
            </option>
          ))}
        </select>
      </div>
      {busy && <p className="intro">Working…</p>}
      {error && <p className="error">{error}</p>}
      {source ? (
        <>
          <div className="row flex-wrap annotation">
            {[
              "Arrow",
              "Line",
              "Pen",
              "Rectangle",
              "Ellipse",
              "Text",
              "Number",
              "Highlight",
              "Blur",
              "Pixelate",
              "Crop",
              "Redact",
            ].map((k) => (
              <button
                key={k}
                aria-pressed={op === k}
                className={op === k ? "selected" : ""}
                onClick={() => tool(k)}
              >
                {k}
              </button>
            ))}
            <input
              type="color"
              aria-label="Stroke color"
              value={color}
              onChange={(e) => tint(e.target.value)}
            />
            <input
              type="range"
              aria-label="Stroke width"
              min="1"
              max="18"
              value={width}
              onChange={(e) => stroke(+e.target.value)}
            />
            {op === "Text" && (
              <input
                placeholder="Label to place"
                maxLength={150}
                value={text}
                onChange={(e) => label(e.target.value)}
              />
            )}
            <IconButton
              title="Undo"
              icon={Undo2}
              disabled={!history.length}
              click={() => {
                forward([...future, history.at(-1)!]);
                change(history.slice(0, -1));
                save("");
              }}
            />
            <IconButton
              title="Redo"
              icon={Redo2}
              disabled={!future.length}
              click={() => {
                change([...history, future.at(-1)!]);
                forward(future.slice(0, -1));
                save("");
              }}
            />
          </div>
          <canvas
            ref={canvas}
            className="annotationPad"
            width={source.width}
            height={source.height}
            onPointerDown={(e) => {
              if (busy || drawing.current) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              save("");
              drawing.current = { op, color, width, text, points: [point(e)] };
            }}
            onPointerMove={(e) => {
              const d = drawing.current;
              if (!d) return;
              if (d.op !== "Pen") d.points.length = 1;
              d.points.push(point(e));
              render(e.currentTarget, source, [...history, d]);
            }}
            onPointerUp={(e) => {
              if (drawing.current) {
                drawing.current.points.push(point(e));
                change([...history, drawing.current]);
                forward([]);
                drawing.current = null;
              }
            }}
            onPointerCancel={(e) => {
              drawing.current = null;
              render(e.currentTarget, source, history);
            }}
          />
          <p className="intro">
            Use Redact to hide secrets. Blur and pixelation may leave details
            readable. The last crop defines the export area. Originals remain on
            disk.
          </p>
          <div className="row flex-wrap">
            <button
              className="primary"
              disabled={busy}
              onClick={() => task(run(exportCopy))}
            >
              Save flattened PNG
            </button>
            <select
              value={resize}
              aria-label="Export scale"
              onChange={(e) => {
                scale(+e.target.value);
                save("");
              }}
            >
              {[100, 75, 50, 25].map((n) => (
                <option value={n} key={n}>
                  {n}% size
                </option>
              ))}
            </select>
            {saved && (
              <>
                <button onClick={() => task(desk("reveal", [saved]))}>
                  Show export
                </button>
                <button
                  onClick={() =>
                    task(
                      call("copy_png", { path: saved }).then(() =>
                        toast("Flattened image copied"),
                      ),
                    )
                  }
                >
                  Copy image
                </button>
                <button
                  onClick={() =>
                    task(desk("add", [saved]).then(() => go("Drop Shelf")))
                  }
                >
                  <Layers2 />
                  Add export to shelf
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="captureStart">
          <Camera size={32} />
          <h2>Ready to annotate</h2>
          <p>Take a screenshot or choose a PNG above.</p>
        </div>
      )}
    </div>
  );
}
