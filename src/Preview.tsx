import { useState, useEffect, useRef } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ArrowUpRight,
  Link2,
  Share2,
  Download,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  ZoomIn,
  ZoomOut,
  FileQuestion,
} from "lucide-react";
import {
  useApp,
  copyLinks,
  set,
  modal,
  bytes,
  date,
  fileType,
  web,
  call,
  task,
  download,
  workspace,
  isFolder,
  type FileItem,
} from "./store";
import { Dialog, IconButton, Empty, Waiting } from "./ui";
import { Thumb } from "./Thumb";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy } from "pdfjs-dist";
function PDF({ data, zoom }: { data: ArrayBuffer; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, update] = useState<PDFDocumentProxy>(),
    [page, jump] = useState(1),
    [error, report] = useState(false);
  useEffect(() => {
    let live = true,
      stop = () => {};
    import("pdfjs-dist")
      .then(async (pdf) => {
        if (!live) return;
        pdf.GlobalWorkerOptions.workerSrc = workerSrc;
        const loading = pdf.getDocument({
          data: data.slice(0),
          enableXfa: false,
          useSystemFonts: true,
          maxImageSize: 16777216,
        });
        stop = () => void loading.destroy();
        const d = await loading.promise;
        if (live) update(d);
      })
      .catch(() => {
        if (live) report(true);
      });
    return () => {
      live = false;
      stop();
    };
  }, [data]);
  useEffect(() => {
    if (!doc) return;
    let live = true,
      cancel = () => {};
    doc
      .getPage(page)
      .then(async (p) => {
        const c = canvas.current;
        if (!live || !c) return;
        const raw = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale: Math.min(zoom * 1.35, 4096 / Math.max(raw.width, raw.height)),
        });
        c.width = viewport.width;
        c.height = viewport.height;
        const render = p.render({ canvas: c, viewport });
        cancel = () => render.cancel();
        await render.promise;
      })
      .catch(() => {
        if (live) report(true);
      });
    return () => {
      live = false;
      cancel();
    };
  }, [page, doc, zoom]);
  if (error)
    return (
      <p className="error">
        This PDF could not be rendered. Try opening it in Drive.
      </p>
    );
  return (
    <>
      <div className="row pdfControls">
        <IconButton
          title="Previous page"
          disabled={page <= 1}
          icon={ChevronLeft}
          click={() => jump(page - 1)}
        />
        {page} / {doc?.numPages || "…"}
        <IconButton
          title="Next page"
          disabled={!doc || page >= doc.numPages}
          icon={ChevronRight}
          click={() => jump(page + 1)}
        />
      </div>
      <canvas ref={canvas} />
    </>
  );
}
function Viewer({ file: f, zoom }: { file: FileItem; zoom: number }) {
  const uid = useApp((s) => s.active),
    mime = f.mimeType,
    ext = f.name.split(".").pop()!.toLowerCase();
  const [loading, wait] = useState(true),
    [data, store] = useState<ArrayBuffer>(),
    [url, src] = useState(""),
    [text, code] = useState(""),
    [error, report] = useState("");
  const video = mime.startsWith("video/"),
    audio = mime.startsWith("audio/"),
    image = mime.startsWith("image/"),
    pdf =
      mime === "application/pdf" ||
      (workspace(f) && /document|spreadsheet|presentation|drawing/.test(mime));
  const source =
    mime.startsWith("text/") ||
    /^(md|json|xml|css|scss|tsx?|jsx?|py|rs|php|java|go|c|cpp|cs|yaml|toml|ini|log|sh|ps1|txt|html|sql|lua|kt|rb|swift)$/.test(
      ext,
    );
  useEffect(() => {
    let live = true,
      u = "";
    async function load() {
      if (video || audio) {
        src(convertFileSrc(uid, "relaymedia") + "/" + encodeURIComponent(f.id));
        return;
      }
      if (!(image || pdf || source)) {
        report("Open this file in Drive or download a copy.");
        return;
      }
      const b = await call<ArrayBuffer>("preview_file", {
        file: f.id,
        thumb: false,
        version: f.modifiedTime,
      });
      if (!live) return;
      if (pdf) store(b);
      else if (image) {
        u = URL.createObjectURL(new Blob([b], { type: mime }));
        src(u);
      } else {
        const raw = new TextDecoder().decode(b);
        const hljs = (await import("highlight.js/lib/common")).default;
        const lang = hljs.getLanguage(ext)
          ? ext
          : ext === "md"
            ? "markdown"
            : "plaintext";
        if (live)
          code(
            hljs.highlight(raw, {
              language: b.byteLength < 262144 ? lang : "plaintext",
              ignoreIllegals: true,
            }).value,
          );
      }
    }
    load()
      .catch((e) => {
        if (live) report(String(e));
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [f.id, uid]);
  if (loading) return <Waiting />;
  if (error)
    return (
      <div className="empty">
        <Thumb file={f} size={72} />
        <strong>No local preview</strong>
        <p>{error}</p>
      </div>
    );
  const failed = () =>
    report("This format or codec is unavailable in WebView2.");
  if (pdf && data) return <PDF data={data} zoom={zoom} />;
  if (image)
    return (
      <img
        alt={f.name}
        src={url}
        draggable={false}
        style={{
          width: zoom === 1 ? "auto" : zoom * 90 + "%",
          maxWidth: zoom === 1 ? "100%" : "none",
          maxHeight: zoom === 1 ? "100%" : "none",
        }}
        onError={failed}
      />
    );
  if (video) return <video controls src={url} onError={failed} />;
  if (audio) return <audio controls src={url} onError={failed} />;
  return (
    <pre style={{ fontSize: zoom + "em" }}>
      <code dangerouslySetInnerHTML={{ __html: text }} />
    </pre>
  );
}
export default function Preview() {
  const { selected, files } = useApp(),
    f = selected[0];
  const [zoom, change] = useState(1),
    [full, max] = useState(false);
  const list = files.filter((v) => !isFolder(v) && !v.shortcutDetails),
    i = list.findIndex((v) => v.id === f?.id);
  function next(n: number) {
    if (list[n]) {
      change(1);
      set({ selected: [list[n]] });
    }
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        (e.target as HTMLElement)?.closest(
          "input,textarea,select,video,audio",
        ) ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        i < 0
      )
        return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        next(i + (e.key === "ArrowRight" ? 1 : -1));
      } else if (
        e.code === "Space" &&
        !(e.target as HTMLElement)?.closest("button")
      ) {
        e.preventDefault();
        modal();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i, files]);
  useEffect(() => {
    if (!f) modal();
  }, [f]);
  if (!f) return null;
  return (
    <Dialog title={f.name} wide>
      <div className={"viewer " + (full ? "max" : "")}>
        <div className="canvas">
          <Viewer file={f} key={f.id} zoom={zoom} />
        </div>
        <div className="row between">
          <div className="row tight">
            {i >= 0 && (
              <small className="previewCount">
                {i + 1} / {list.length}
              </small>
            )}
            <IconButton
              icon={ChevronLeft}
              disabled={i <= 0}
              title="Previous"
              click={() => next(i - 1)}
            />
            <IconButton
              icon={ChevronRight}
              disabled={i < 0 || i >= list.length - 1}
              title="Next"
              click={() => next(i + 1)}
            />
            <IconButton
              icon={ZoomOut}
              title="Zoom out"
              click={() => change(Math.max(0.25, zoom - 0.25))}
            />
            <button className="subtle" onClick={() => change(1)}>
              {zoom * 100}%
            </button>
            <IconButton
              icon={ZoomIn}
              title="Zoom in"
              click={() => change(Math.min(4, zoom + 0.25))}
            />
            <IconButton
              icon={full ? Minimize : Maximize}
              title="Full window"
              click={() => max(!full)}
            />
          </div>
          <small className="truncate">
            {fileType(f)} · {bytes(f.size)} · {date(f.modifiedTime)}
          </small>
          <div className="row">
            {f.webViewLink && (
              <IconButton
                icon={Link2}
                title="Copy link"
                click={() => copyLinks([f])}
              />
            )}
            {!f.trashed && (
              <IconButton
                icon={Share2}
                title="Manage sharing"
                click={() => modal("share")}
              />
            )}
            {f.webViewLink && (
              <button onClick={() => web(f.webViewLink!)}>
                <ArrowUpRight />
                Open in Google
              </button>
            )}
            <button
              onClick={() =>
                workspace(f) ? modal("export") : task(download(f))
              }
            >
              <Download />
              {workspace(f) ? "Export" : "Download"}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
