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
function render(c: HTMLCanvasElement, base: ImageBitmap, items: Draw[]) {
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
    if (op === "Redact") {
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
    [saved, save] = useState("");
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
    const png = await new Promise<Blob>((resolve, reject) =>
      canvas.current!.toBlob(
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
              go("File Tools");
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
                "Hide sensitive windows. Relay saves a local screenshot after three seconds. The original remains in Activity.",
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
            Redact paints opaque black over the selected area. Review the
            exported PNG before sharing. Original screenshots remain on disk.
          </p>
          <div className="row flex-wrap">
            <button
              className="primary"
              disabled={busy}
              onClick={() => task(run(exportCopy))}
            >
              Save flattened PNG
            </button>
            {saved && (
              <>
                <button onClick={() => task(desk("reveal", [saved]))}>
                  Show export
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
