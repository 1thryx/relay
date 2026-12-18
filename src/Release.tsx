import { Component, useEffect, useState, type ReactNode } from "react";
import {
  ArrowDownToLine,
  Check,
  Copy,
  Download,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { version } from "../package.json";
import {
  native,
  call,
  task,
  toast,
  go,
  set,
  pref,
  cmd,
  useApp,
  get,
  floating,
} from "./store";
import { Toggle, useBusy } from "./ui";
type Pack = "core" | "ai" | "media" | "cloud" | "speech";
type Health = Record<Pack, boolean> & {
  support?: string;
  incident?: { at: number; version: string; kind: string } | null;
};
const packs: [Pack, string, string][] = [
  [
    "core",
    "File tools",
    "Convert images, extract text, work with PDFs and archives. Includes a private Python runtime.",
  ],
  [
    "media",
    "Media",
    "Add FFmpeg for conversion, recording and upload optimization.",
  ],
  [
    "ai",
    "Offline search",
    "Search by meaning and describe images with MiniLM and CLIP. Includes File tools.",
  ],
  [
    "speech",
    "Transcription",
    "Turn speech into text locally with Whisper. Includes File tools. Install Media for video.",
  ],
  [
    "cloud",
    "Cloud Bridge",
    "Add rclone for optional cloud providers and encrypted storage.",
  ],
];
const maintenance = <T,>(action: string, value?: string) =>
  call<T>("maintenance", { action, value: value ?? null });
export function incident(kind: "promise" | "script" | "render" | "startup") {
  if (native && !floating) void maintenance("incident", kind).catch(() => {});
}
export class Guard extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    incident("render");
  }
  render() {
    return this.state.failed ? (
      <section className="recovery" role="alert">
        <h2>Rivlea couldn't show this view</h2>
        <p>
          Reload the window to return to the workspace. If this keeps happening,
          open Feedback in Settings.
        </p>
        <button onClick={() => window.location.reload()}>Reload Rivlea</button>
      </section>
    ) : (
      this.props.children
    );
  }
}
export function openTools() {
  set({ section: "Local tools" });
  go("Settings");
}
function useHealth() {
  const [health, change] = useState<Health>();
  const [error, problem] = useState("");
  useEffect(() => {
    let live = true;
    const read = () => {
      if (native)
        maintenance<Health>("status")
          .then((v) => {
            if (live) change(v);
          })
          .catch(() => {
            if (live) problem("Unable to read installed components.");
          });
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
    };
  }, []);
  return { health, change, error };
}
export function Tools() {
  const { health, change, error } = useHealth();
  const { busy, run, error: failed } = useBusy();
  const [installing, select] = useState<Pack>();
  return (
    <section className="supportSection">
      <p>
        Google Drive works without any extras. Install just the features you
        want on this PC. Large downloads can take a few minutes.
      </p>
      <div>
        {packs.map(([id, name, copy]) => (
          <div className="supportRow" key={id}>
            <div>
              <b>{name}</b>
              <p>{copy}</p>
            </div>
            {health?.[id] ? (
              <span className="toolState">
                <Check size={16} />
                Ready
              </span>
            ) : (
              <button
                disabled={!health || busy}
                aria-label={"Install " + name}
                onClick={() => {
                  select(id);
                  void run(async () => {
                    change(await maintenance<Health>("install", id));
                    toast(name + " installed");
                  });
                }}
              >
                {busy && id === installing ? (
                  <>
                    <LoaderCircle className="spin" size={15} />
                    Installing…
                  </>
                ) : (
                  <>
                    <ArrowDownToLine size={15} />
                    Install
                  </>
                )}
              </button>
            )}
          </div>
        ))}
      </div>
      {(error || failed) && (
        <p role="alert" className="error">
          {error || failed}
        </p>
      )}
      {busy && (
        <button onClick={() => go("Activity")}>
          View or cancel in Activity
        </button>
      )}
      <small>
        Downloads come from the tool publishers and package registries. Rivlea
        checks package hashes before installation. Your files stay on this PC
        during setup.
      </small>
    </section>
  );
}
type Update = { version: string } | null;
export function useUpdateChecks() {
  const { ready, updatesEnabled, settings } = useApp();
  useEffect(() => {
    if (
      !native ||
      floating ||
      !ready ||
      !updatesEnabled ||
      !settings.checkUpdates
    )
      return;
    let live = true;
    const check = async () => {
      const k = "rivlea-update-check";
      if (Date.now() - Number(localStorage.getItem(k) || 0) < 86400000) return;
      localStorage.setItem(k, String(Date.now()));
      const result = await maintenance<Update>("check");
      if (result && live && get().settings.checkUpdates)
        toast(
          "Rivlea " +
            result.version +
            " is available. Open Settings → Updates.",
        );
    };
    const launch = () => void check().catch(() => {});
    const timer = window.setTimeout(launch, 5000),
      interval = window.setInterval(launch, 3600000);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [ready, updatesEnabled, settings.checkUpdates]);
}
export function Updates() {
  const { settings, updatesEnabled } = useApp(),
    { busy, run, error } = useBusy();
  const [next, offer] = useState<Update | undefined>();
  return (
    <section className="supportSection">
      <div className="supportRow">
        <div>
          <b>Rivlea {version}</b>
          <p>Windows · 64-bit</p>
        </div>
        {updatesEnabled && (
          <button
            disabled={busy}
            onClick={() =>
              run(async () => offer(await maintenance<Update>("check")))
            }
          >
            <RefreshCw size={16} className={busy ? "spin" : ""} />
            Check now
          </button>
        )}
      </div>
      {!updatesEnabled ? (
        <p>
          This private build has no public update feed. Get the next installer
          directly from your beta organizer.
        </p>
      ) : (
        <>
          <div className="supportRow">
            <div>
              <b>Check automatically</b>
              <p>
                Check the release server daily. Updates install only after you
                approve.
              </p>
            </div>
            <Toggle
              label="Check automatically"
              on={settings.checkUpdates}
              change={(v) => pref({ checkUpdates: v })}
            />
          </div>
          {next === null && <p>You’re up to date.</p>}
          {next && (
            <>
              <p>
                Save your work first. Rivlea will verify the update signature
                and restart to install version {next.version}.
              </p>
              <button
                disabled={busy}
                className="primary"
                onClick={() => run(() => maintenance("update", next.version))}
              >
                <Download size={16} />
                Download and install {next.version}
              </button>
            </>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
export function Feedback() {
  const { health, change, error } = useHealth();
  const [text, write] = useState(""),
    [include, attach] = useState(false),
    [category, kind] = useState("Problem");
  const info = health?.incident;
  const report = [
    "Rivlea " + version + " · Windows x64 · " + category,
    text.trim(),
    ...(info && include
      ? [
          "Last incident · " +
            info.kind +
            " · " +
            new Date(info.at).toISOString() +
            " · v" +
            info.version,
        ]
      : []),
  ].join("\n\n");
  return (
    <section className="supportSection">
      <p>
        Describe what you expected and what happened. Leave out passwords,
        private links, email addresses and file paths.
      </p>
      <select
        aria-label="Feedback type"
        value={category}
        onChange={(e) => kind(e.target.value)}
      >
        <option>Problem</option>
        <option>Idea</option>
        <option>Other feedback</option>
      </select>
      <textarea
        aria-label="Your feedback"
        placeholder="What happened?"
        rows={4}
        maxLength={4000}
        value={text}
        onChange={(e) => write(e.target.value)}
      />
      {info ? (
        <>
          <div className="supportRow">
            <div>
              <b>Include last incident</b>
              <p>
                {info.kind} · v{info.version} ·{" "}
                {new Date(info.at).toLocaleString()}
              </p>
            </div>
            <Toggle
              label="Include last incident"
              on={include}
              change={attach}
            />
          </div>
          <button
            className="subtle"
            onClick={() => task(maintenance<Health>("forget").then(change))}
          >
            Delete local incident
          </button>
        </>
      ) : (
        <small>{error || "No local incident recorded."}</small>
      )}
      {health?.support && <p>Support · {health.support}</p>}
      <b>Report preview</b>
      <pre>{report}</pre>
      <button
        disabled={!text.trim() && !(include && info)}
        className="primary"
        onClick={() =>
          task(
            cmd("copy", report).then(() =>
              toast("Report copied. Share it with your beta organizer."),
            ),
          )
        }
      >
        <Copy size={15} />
        Copy report
      </button>
      {health?.support && (
        <button
          disabled={!text.trim() && !(include && info)}
          onClick={() => task(maintenance("draft", report))}
        >
          Open email draft
        </button>
      )}
      <small>
        Only the preview above is included. Review it before sharing. Nothing is
        sent automatically.
      </small>
    </section>
  );
}
