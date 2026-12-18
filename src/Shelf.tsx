import { openTools } from "./Release";
import { useState, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Layers2,
  ArrowDown,
  ArrowUp,
  Plus,
  Clipboard,
  ClipboardList,
  Upload,
  FileArchive,
  Folder,
  FolderOpen,
  Trash2,
  CalendarClock,
  X,
  WandSparkles,
  Camera,
  Image,
  KeyRound,
  FileText,
  FileStack,
  ScanText,
  Volume2,
  Scissors,
  Fingerprint,
  ScanEye,
  Film,
  ShieldCheck,
  FileImage,
  Copy,
  Search,
  Eraser,
  Captions,
  FileSearch,
  FilePenLine,
  Group,
  ChevronRight,
  ArrowLeft,
  Check,
  Link2,
  File,
  ArrowUpRight,
  Monitor,
  LoaderCircle,
} from "lucide-react";
import {
  useApp,
  get,
  task,
  call,
  pick,
  floating,
  native,
  cmd,
  bytes,
  go,
  modal,
  ask,
  toast,
  reload,
  root,
} from "./store";
import { IconButton, Toggle } from "./ui";
import { desk, targets, leaf, localTime, type Desk } from "./workspace";
import { LocalRename } from "./RenameRules";
import { Shelves } from "./Shelves";

import { create } from "zustand";
import { Conversion, conversion } from "./Conversion";
const tools = [
  [
    "tar",
    "Create TAR",
    FileArchive,
    "Archive",
    "Store files in one uncompressed TAR archive.",
  ],
  [
    "gzip",
    "GZIP files",
    FileArchive,
    "Archive",
    "Compress each file separately.",
  ],
  [
    "encoding",
    "Text encoding",
    FileText,
    "Text",
    "Convert text up to 16 MiB per file. Windows Arabic uses cp1256.",
  ],
  [
    "zip",
    "Create ZIP",
    FileArchive,
    "Archive",
    "Bundle files into one archive, ready to share.",
  ],
  [
    "lock",
    "Encrypt ZIP",
    KeyRound,
    "Archive",
    "AES-256 protects the contents. File names are visible. Keep the password separately.",
  ],
  [
    "unpack",
    "Extract files",
    FolderOpen,
    "Archive",
    "ZIP, TAR, GZIP, RAR or 7z. Files are flattened into a new folder. Up to 2 GB.",
  ],
  [
    "hash",
    "SHA-256",
    Fingerprint,
    "Archive",
    "Calculate checksums and save a text report.",
  ],
  [
    "duplicates",
    "Exact duplicates",
    Copy,
    "Archive",
    "Compare file contents using SHA-256.",
  ],
  [
    "merge",
    "Merge PDFs",
    FileStack,
    "PDF",
    "Combine documents in shelf order.",
  ],
  [
    "split",
    "Split PDF",
    Scissors,
    "PDF",
    "Save each page as a separate document.",
  ],
  [
    "pages",
    "Extract pages",
    FileText,
    "PDF",
    "Build a PDF from the page ranges you choose.",
  ],
  [
    "imagepdf",
    "Images to PDF",
    FileImage,
    "PDF",
    "Arrange photos into one document in shelf order.",
  ],
  [
    "image",
    "Convert images",
    Image,
    "Images",
    "Convert the first frame of each image. AVIF requires a compatible Pillow build.",
  ],
  [
    "cutout",
    "Remove background",
    WandSparkles,
    "Images",
    "Create transparent PNGs with the local U²-Net model.",
  ],
  [
    "label",
    "Watermark",
    Captions,
    "Images",
    "Add a text caption to the bottom right of each image.",
  ],
  [
    "strip",
    "Clean metadata",
    Eraser,
    "Images",
    "Export fresh PNGs without original EXIF, location or text tags.",
  ],
  [
    "compare",
    "Side by side",
    Group,
    "Images",
    "Place exactly two images on one comparison canvas.",
  ],
  [
    "similar",
    "Similar images",
    ScanEye,
    "Images",
    "Compare visual fingerprints and review likely matches.",
  ],
  [
    "video",
    "Convert video",
    Film,
    "Media",
    "Trim, crop or compress. WebM uses VP9. Leave duration empty to keep the rest.",
  ],
  [
    "sound",
    "Convert audio",
    Volume2,
    "Media",
    "Extract audio from videos or transcode audio files. Opus uses 48 kHz.",
  ],
  [
    "cleanvideo",
    "Strip media tags",
    Eraser,
    "Media",
    "Copy video and audio streams without source tags and chapters.",
  ],
  [
    "transcribe",
    "Subtitles",
    Captions,
    "Media",
    "Create SRT subtitles locally. Requires whisper-cli and ggml-base.bin.",
  ],
  [
    "capture",
    "Screenshot",
    Camera,
    "Capture",
    "All displays, after a three-second delay. Minimize sensitive windows first.",
  ],
  [
    "record",
    "Record screen",
    Monitor,
    "Capture",
    "Silent MP4 of all displays after three seconds. Stops automatically at the duration you choose.",
  ],
  [
    "ocr",
    "Read text",
    ScanText,
    "Text",
    "Run offline OCR on images or extract selectable PDF text.",
  ],
  [
    "summary",
    "Summarize",
    FileText,
    "Text",
    "Extract important sentences by word frequency from documents or images.",
  ],
  [
    "semantic",
    "Search by meaning",
    ScanText,
    "Text",
    "Rank text, PDFs and OCR by semantic similarity to an English description. Searches up to 64,000 characters per file.",
  ],
  [
    "vision",
    "Find in images",
    ScanEye,
    "Images",
    "Describe a scene in English. CLIP ranks shelf photos by similarity. Scores are relative, not probabilities.",
  ],
  [
    "classify",
    "Suggest image tags",
    WandSparkles,
    "Images",
    "Match photos to the two closest categories. Optionally enter your own comma-separated labels.",
  ],
  [
    "find",
    "Search contents",
    FileSearch,
    "Text",
    "Find a phrase in text, PDFs and images on the shelf.",
  ],
  [
    "name",
    "Suggest names",
    FilePenLine,
    "Text",
    "Suggest descriptive filenames from frequent words in text or OCR.",
  ],
  [
    "private",
    "Privacy check",
    ShieldCheck,
    "Text",
    "Look for common personal data and key patterns in documents and images. Review results manually.",
  ],
] as const;
type Tool = (typeof tools)[number][0];
type Outputs = { files: string[]; notes: string };
const work = create<{ busy: string; result?: Outputs; error: string }>(() => ({
  busy: "",
  error: "",
}));
const initial = {
  ...conversion,
  text: "",
  password: "",
  width: 1920,
  format: "webp",
  duration: "",
  start: 0,
  crop: "original",
};
function Workshop({ shelf }: { shelf: Desk }) {
  const [op, select] = useState<Tool>("zip"),
    [category, filter] = useState("All"),
    [options, edit] = useState(initial),
    [search, query] = useState("");
  const launchTool = useApp((s) => s.launchTool);
  useEffect(() => {
    if (launchTool === "record") {
      change("record");
      useApp.setState({ launchTool: undefined });
    }
  }, [launchTool]);
  const { busy, result, error } = work();
  const tool = tools.find((t) => t[0] === op)!;
  const Icon = tool[2],
    capture = op === "capture" || op === "record";
  const entries = tools.filter(
    (t) =>
      (category === "All" || t[3] === category) &&
      t.slice(0, 2).join(" ").toLowerCase().includes(search.toLowerCase()),
  );
  function change(next: Tool) {
    if (next === "record") {
      useApp.setState({ launchTool: "record" });
      go("Capture");
      return;
    }
    select(next);
    edit({ ...initial, duration: "" });
    work.setState({ error: "" });
  }
  async function process() {
    if (work.getState().busy) return;
    work.setState({ busy: tool[1], error: "", result: undefined });
    edit((v) => ({ ...v, password: "" }));
    try {
      const result = await call<Outputs>("tool", {
        op,
        options: { ...options, consent: capture },
        paths: capture ? [] : shelf.items.map((t) => t.path),
      });
      work.setState({ result });
      toast(tool[1] + " finished");
    } catch (e) {
      work.setState({ error: String(e) });
    } finally {
      work.setState({ busy: "" });
    }
  }
  return (
    <>
      {!shelf.installed && (
        <div className="notice30">
          Add local file processing on this PC.{" "}
          <button onClick={openTools}>Set up tools</button>
        </div>
      )}
      <div className="toolLayout">
        <section className="toolChoices">
          <div className="row">
            <input
              className="min-w-0 flex-1"
              type="search"
              aria-label="Search tools"
              placeholder="Find a tool"
              value={search}
              onChange={(e) => query(e.target.value)}
            />
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => filter(e.target.value)}
            >
              {["All", ...new Set(tools.map((t) => t[3]))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div className="pickTools scroll">
            {entries.map(([k, name, I, cat]) => (
              <button key={k} aria-pressed={k === op} onClick={() => change(k)}>
                <span className={"toolGlyph c" + cat}>
                  <I />
                </span>
                <span className="truncate">{name}</span>
                <ChevronRight />
              </button>
            ))}
            {!entries.length && <p>No matching tools</p>}
          </div>
        </section>
        <div className="toolDetail">
          <section className="well stack">
            <div className="stepHeading">
              <span className={"stepIcon c" + tool[3]}>
                <Icon />
              </span>
              <div>
                <small>{tool[3].toUpperCase()}</small>
                <h2>{tool[1]}</h2>
              </div>
            </div>
            <p>{tool[4]}</p>
            {!capture && (
              <div className="inputTray">
                <div className="row between">
                  <b>{shelf.items.length} on shelf</b>
                  <button className="text" onClick={() => go("Drop Shelf")}>
                    Edit order <ArrowUpRight />
                  </button>
                </div>
                {shelf.items.slice(0, 3).map((p) => (
                  <small className="truncate" key={p.path}>
                    {p.name}
                  </small>
                ))}
                {!shelf.items.length && (
                  <small>Drop files here or add them from your computer.</small>
                )}
                {shelf.items.length > 3 && (
                  <small>+ {shelf.items.length - 3} more</small>
                )}
              </div>
            )}
            {[
              "zip",
              "lock",
              "pages",
              "find",
              "label",
              "semantic",
              "vision",
              "classify",
            ].includes(op) && (
              <label className="field">
                {op === "label"
                  ? "Watermark text"
                  : op === "pages"
                    ? "Pages"
                    : op === "classify"
                      ? "Labels (optional)"
                      : op === "semantic" || op === "vision"
                        ? "Description"
                        : op === "find"
                          ? "Phrase"
                          : "Archive name"}
                <input
                  value={options.text}
                  maxLength={120}
                  onChange={(e) => edit({ ...options, text: e.target.value })}
                  placeholder={
                    op === "pages"
                      ? "1-3, 5"
                      : op === "zip" || op === "lock"
                        ? "Rivlea archive"
                        : "Type here"
                  }
                />
              </label>
            )}
            {["lock", "unpack"].includes(op) && (
              <label className="field">
                {op === "lock"
                  ? "Password · minimum 12 characters"
                  : "ZIP password, if required"}
                <input
                  type="password"
                  autoComplete="new-password"
                  value={options.password}
                  onChange={(e) =>
                    edit({ ...options, password: e.target.value })
                  }
                />
              </label>
            )}
            {op === "image" && (
              <div className="formgrid">
                <label>
                  Format
                  <select
                    value={options.format}
                    onChange={(e) =>
                      edit({ ...options, format: e.target.value })
                    }
                  >
                    <option value="png">PNG</option>
                    <option value="webp">WebP</option>
                    <option value="jpg">JPEG</option>
                    {["bmp", "tiff", "gif", "ico", "avif"].map((n) => (
                      <option key={n} value={n}>
                        {n.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Longest edge in px
                  <input
                    type="number"
                    min="64"
                    max="8192"
                    value={options.width}
                    onChange={(e) =>
                      edit({ ...options, width: +e.target.value })
                    }
                  />
                </label>
              </div>
            )}
            <Conversion op={op} o={options} edit={edit} />
            {op === "video" && (
              <div className="formgrid">
                <label>
                  Start in seconds
                  <input
                    type="number"
                    min="0"
                    value={options.start}
                    onChange={(e) =>
                      edit({ ...options, start: +e.target.value })
                    }
                  />
                </label>
                <label>
                  Crop
                  <select
                    value={options.crop}
                    onChange={(e) => edit({ ...options, crop: e.target.value })}
                  >
                    <option value="original">Original</option>
                    <option value="portrait">Portrait 9∶16</option>
                    <option value="square">Square</option>
                  </select>
                </label>
              </div>
            )}
            {["record", "video"].includes(op) && (
              <label className="field">
                Duration in seconds {op === "record" ? "· 1–120" : ""}
                <input
                  type="number"
                  min="1"
                  value={options.duration}
                  onChange={(e) =>
                    edit({ ...options, duration: e.target.value })
                  }
                />
              </label>
            )}
            <button
              className="primary"
              disabled={
                !!busy ||
                !shelf.installed ||
                (!capture && !shelf.items.length) ||
                (op === "lock" && options.password.length < 12)
              }
              onClick={() =>
                capture
                  ? ask(
                      op === "record"
                        ? "Record all displays?"
                        : "Capture all displays?",
                      (op === "record"
                        ? "Records up to " +
                          options.duration +
                          " seconds without audio. "
                        : "Saves a screenshot. ") +
                        "Hide private content. Capture starts after three seconds and stays local. You can cancel in Activity.",
                      async () => {
                        modal();
                        await process();
                      },
                    )
                  : task(process())
              }
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" />
                  {busy}…
                </>
              ) : (
                <>
                  <Icon />
                  {capture ? "Start in 3 seconds" : tool[1]}
                </>
              )}
            </button>
            <small>
              {capture
                ? "Captures stay on this PC until you choose to share."
                : "Creates new files locally. Your originals stay unchanged."}
            </small>
            {busy && (
              <button onClick={() => go("Activity")}>
                View or cancel in Activity
              </button>
            )}
            {error && <p className="error">{error}</p>}
          </section>
          {result && (
            <section className="well stack">
              <div className="row">
                <Check className="success" size={17} />
                <b>Result</b>
              </div>
              {result.notes && (
                <pre className="readout scroll">{result.notes}</pre>
              )}
              {result.files.length > 0 && (
                <>
                  <div className="row between">
                    <span className="truncate">
                      {leaf(result.files[0])}
                      {result.files.length > 1
                        ? " + " + (result.files.length - 1)
                        : ""}
                    </span>
                    <button
                      onClick={() => task(desk("reveal", [result.files[0]]))}
                    >
                      <FolderOpen />
                      Show files
                    </button>
                  </div>
                  <button
                    onClick={() =>
                      task(
                        (async () => {
                          await desk("replace", result.files);
                          go("Drop Shelf");
                        })(),
                      )
                    }
                  >
                    <Layers2 />
                    Use only results on shelf
                  </button>
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
export default function Shelf() {
  const { page, active, local, settings, transfers } = useApp();
  const toolsPage = page === "File Tools",
    [shelf, update] = useState<Desk>({ installed: !native, items: [] }),
    [when, schedule] = useState(""),
    [group, combine] = useState(""),
    [folder, target] = useState(root.id),
    [viewer, share] = useState(false),
    [copy, auto] = useState(true),
    [links, show] = useState(false);

  const entries = targets(local.destination, local.pins),
    paths = shelf.items.map((t) => t.path);
  const recent = transfers
    .filter((t) => t.state === "Completed" && t.link)
    .slice(0, 20);
  useEffect(() => {
    if (!native) return;
    let here = true;
    const load = async () => {
      const s = await desk();
      if (here) update(s);
    };
    const un = listen("shelf", () => task(load()));
    task(load());
    return () => {
      here = false;
      un.then((f) => f());
    };
  }, []);
  useEffect(() => {
    share(false);
    target(root.id);
    combine("");
    schedule("");
  }, [active]);
  function upload() {
    if (!active) {
      modal("account");
      return;
    }
    const startAt = when ? new Date(when).getTime() : 0;
    if (when && (!Number.isFinite(startAt) || startAt < Date.now()))
      return toast("Choose a time in the future.", true);
    const send = async () => {
      if (active !== get().active) throw Error("The active account changed.");
      await call("upload_files", {
        paths,
        startAt,
        options: {
          parent: folder,
          group: group.trim(),
          copy,
          media: settings.media,
          access: { role: viewer ? "reader" : "private", emails: [] },
        },
      });
      modal();
      await reload();
      toast(when ? "Upload scheduled" : "Added to Uploads");
      if (!floating) go("Uploads");
    };
    ask(
      when ? "Schedule upload?" : "Upload shelf?",
      shelf.items.length +
        " selections → " +
        (entries.find((e) => e.id === folder)?.name || "Drive") +
        (when ? " on " + new Date(startAt).toLocaleString() : "") +
        ". " +
        (viewer
          ? "Anyone with the link will be able to view this content."
          : "Files inherit access from the destination.") +
        " " +
        (settings.media.enabled ? "Media optimization is on." : ""),
      send,
    );
  }
  return (
    <div className={"workspace bench scroll " + (floating ? "floatBench" : "")}>
      <div className="row between flex-wrap">
        <h1>
          {toolsPage ? (
            "File Tools"
          ) : floating ? (
            <button onClick={() => go("Quick Share")} className="subtle">
              <ArrowLeft />
              Quick Upload
            </button>
          ) : (
            "Drop Shelf"
          )}
        </h1>
        <div className="row flex-wrap">
          {!floating && (
            <button onClick={() => go(toolsPage ? "Drop Shelf" : "File Tools")}>
              {toolsPage ? (
                <>
                  <Layers2 />
                  Shelf · {paths.length}
                </>
              ) : (
                <>
                  <WandSparkles />
                  File Tools
                </>
              )}
            </button>
          )}
          <button className="primary" onClick={() => task(pick())}>
            <Plus />
            Add files
          </button>
        </div>
      </div>
      {!floating && (
        <p className="intro">
          {toolsPage
            ? "Work privately on this PC with files from your shelf."
            : "Collect files from different folders. Nothing uploads until you send it."}
        </p>
      )}
      <Shelves s={shelf} />
      {toolsPage ? (
        <Workshop shelf={shelf} />
      ) : (
        <>
          <div className="shelfGrid">
            <div className="stack min-w-0">
              <div className={"shelfDrop " + (paths.length ? "miniDrop" : "")}>
                <span className="shelfGlyph">
                  <Layers2 />
                </span>
                {!paths.length && (
                  <>
                    <h2>Drop files and folders here</h2>
                    <small>
                      Keep adding from Explorer, or paste a screenshot.
                    </small>
                  </>
                )}
                <div className="row flex-wrap justify-center">
                  <button onClick={() => task(pick("folder"))}>
                    <Folder />
                    Add folder
                  </button>
                  <button onClick={() => task(pick("paste"))}>
                    <Clipboard />
                    Paste <kbd>Ctrl V</kbd>
                  </button>
                </div>
              </div>
              <div className="row between">
                <b>
                  {paths.length} {paths.length === 1 ? "item" : "items"} ·{" "}
                  {bytes(
                    shelf.items
                      .filter((f) => !f.folder)
                      .reduce((n, f) => n + f.size, 0),
                  )}
                  {shelf.items.some((f) => f.folder) ? " + folders" : ""}
                </b>
                <button
                  className="text"
                  disabled={!paths.length}
                  onClick={() => task(desk("clear"))}
                >
                  <Trash2 />
                  Clear shelf
                </button>
              </div>
              {!floating && paths.length > 0 && <LocalRename s={shelf} />}
              <div className="shelfItems scroll">
                {shelf.items.map((p, i) => (
                  <div className="row shelfRow" key={p.path} title={p.path}>
                    <span className="toolGlyph cPDF">
                      {p.folder ? <Folder /> : <File />}
                    </span>
                    <div className="flex-1 min-w-0">
                      <b className="truncate">{p.name}</b>
                      <small className="truncate">
                        {p.missing
                          ? "Unavailable"
                          : p.folder
                            ? "Folder"
                            : bytes(p.size)}
                      </small>
                    </div>
                    <div className="row tight">
                      <IconButton
                        title="Show in Explorer"
                        icon={FolderOpen}
                        disabled={p.missing}
                        click={() => task(desk("reveal", [p.path]))}
                      />
                      {i > 0 && (
                        <IconButton
                          title="Move up"
                          icon={ArrowUp}
                          click={() => task(desk("up", [p.path]))}
                        />
                      )}
                      {i < paths.length - 1 && (
                        <IconButton
                          title="Move down"
                          icon={ArrowDown}
                          click={() => task(desk("down", [p.path]))}
                        />
                      )}
                      <IconButton
                        icon={X}
                        title={"Remove " + p.name}
                        click={() => task(desk("remove", [p.path]))}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {!floating && (
                <small>
                  Shelves are saved on this PC and shared with Quick Upload.
                  Clearing removes references only.
                </small>
              )}
            </div>
            <div className="well stack delivery">
              <div className="row">
                <CloudTitle />
                <h2>Delivery</h2>
              </div>
              <label className="field">
                Destination
                <select value={folder} onChange={(e) => target(e.target.value)}>
                  {entries.map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                One link for the batch
                <input
                  placeholder="Optional new folder name"
                  value={group}
                  onChange={(e) => combine(e.target.value)}
                />
              </label>
              <label className="field">
                Start time
                <input
                  aria-label="Scheduled upload"
                  type="datetime-local"
                  min={localTime(Date.now())}
                  value={when}
                  onChange={(e) => schedule(e.target.value)}
                />
              </label>
              {when ? (
                <small>
                  Keep originals in place. Runs when Rivlea is open after the
                  scheduled time.{" "}
                  <button className="text" onClick={() => schedule("")}>
                    Clear time
                  </button>
                </small>
              ) : (
                <small>Leave empty to upload immediately.</small>
              )}
              <label className="field">
                Access
                <select
                  value={viewer ? "viewer" : "private"}
                  onChange={(e) => share(e.target.value === "viewer")}
                >
                  <option value="private">Inherit only · no new access</option>
                  <option value="viewer">Anyone with link · Viewer</option>
                </select>
              </label>
              <div className="switchRow">
                Copy link after upload
                <Toggle
                  label="Copy link after upload"
                  on={copy}
                  change={auto}
                />
              </div>
              <button
                className="primary"
                disabled={!paths.length || shelf.items.some((f) => f.missing)}
                onClick={upload}
              >
                {when ? <CalendarClock /> : <Upload />}
                {!active
                  ? "Connect Drive"
                  : when
                    ? "Schedule upload"
                    : "Upload shelf"}
              </button>
            </div>
          </div>
          {recent.length > 0 && (
            <div className="recentClips">
              <button className="subtle" onClick={() => show(!links)}>
                <ClipboardList />
                Recent upload links · {recent.length}
              </button>
              {links &&
                recent.map((t) => (
                  <div className="row shelfRow" key={t.id}>
                    <Link2 size={16} />
                    <span className="flex-1 truncate">{t.name}</span>
                    <button
                      onClick={() =>
                        task(
                          cmd("copy", t.link).then(() => toast("Link copied")),
                        )
                      }
                    >
                      Copy
                    </button>
                  </div>
                ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
function CloudTitle() {
  return <Upload className="violet" size={17} />;
}
