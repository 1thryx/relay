import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Camera,
  Circle,
  Pause,
  Play,
  Square,
  Mic,
  VolumeX,
} from "lucide-react";
import { ask, call, task, native, toast, go, useApp } from "./store";
import { useBusy } from "./ui";
import { desk } from "./workspace";
type Area = { x: number; y: number; width: number; height: number };
type Status = { phase: string; seconds: number; audio: boolean };
const send = <T,>(action: string, options?: unknown) =>
  call<T>("recorder", { action, options });
export function RecordingStatus() {
  const [state, update] = useState<Status | null>(null);
  useEffect(() => {
    if (!native) return;
    const off = listen<Status | null>("capture-state", (e) =>
      update(e.payload),
    );
    return () => {
      off.then((f) => f());
    };
  }, []);
  if (!state) return null;
  const { phase, seconds, audio } = state;
  const paused = phase === "Paused",
    saving = phase.startsWith("Saving");
  return (
    <div className="recordBar row" role="status">
      <i />
      <span>
        {phase} · {Math.floor(seconds / 60)}:
        {String(seconds % 60).padStart(2, "0")}
      </span>
      {audio ? (
        <Mic aria-label="Audio enabled" />
      ) : (
        <VolumeX aria-label="No audio" />
      )}
      {phase !== "Countdown" && !saving && (
        <button onClick={() => task(send(paused ? "resume" : "pause"))}>
          {paused ? <Play /> : <Pause />}
          {paused ? "Resume" : "Pause"}
        </button>
      )}
      {!saving && (
        <button onClick={() => task(send("stop"))}>
          <Square />
          {phase === "Countdown" ? "Cancel" : "Stop"}
        </button>
      )}
    </div>
  );
}
export function Recorder({ open }: { open: (p: string) => Promise<void> }) {
  const [mode, select] = useState("desktop"),
    [title, name] = useState(""),
    [audio, device] = useState(""),
    [mics, inputs] = useState<string[]>([]),
    [displays, monitors] = useState<Area[]>([]),
    [index, screen] = useState(0);
  const [box, area] = useState<Area>({ x: 0, y: 0, width: 800, height: 600 }),
    [fps, rate] = useState(30),
    [height, size] = useState(1080),
    [delay, count] = useState(3),
    [seconds, duration] = useState(60),
    [cursor, draw] = useState(true),
    [quality, level] = useState(23),
    [format, output] = useState("mp4"),
    [file, save] = useState("");
  const { run, busy, error } = useBusy();
  const launch = useApp((s) => s.launchTool);
  const [expanded, expand] = useState(launch === "record");
  useEffect(() => {
    if (launch === "record") {
      expand(true);
      useApp.setState({ launchTool: undefined });
    }
  }, [launch]);
  useEffect(() => {
    if (native && expanded) task(send<Area[]>("displays").then(monitors));
  }, [expanded]);
  function start(shot: boolean) {
    const rect = mode === "monitor" ? displays[index] : box;
    const subject =
      mode === "desktop"
        ? "all displays"
        : mode === "window"
          ? "window “" + title + "”"
          : mode === "monitor"
            ? "display " + (index + 1)
            : "a " +
              box.width +
              " × " +
              box.height +
              " region at " +
              box.x +
              ", " +
              box.y;
    ask(
      (shot ? "Capture " : "Record ") + subject + "?",
      (!shot
        ? "Up to " +
          seconds +
          " seconds · " +
          format.toUpperCase() +
          " · " +
          (audio ? "Audio from " + audio : "No audio") +
          ". "
        : "") +
        "Starts in " +
        delay +
        " seconds. Hide private content. Saved locally in Activity.",
      async () => {
        task(
          run(async () => {
            save("");
            const result = await send<{ files: string[] }>(
              shot ? "capture" : "record",
              {
                consent: true,
                mode,
                title,
                area: rect,
                seconds,
                fps,
                height,
                delay,
                quality,
                format,
                cursor,
                audio: shot ? "" : audio,
              },
            );
            if (shot) await open(result.files[0]);
            else save(result.files[0]);
            toast(shot ? "Screenshot saved" : "Recording saved in Activity");
          }),
        );
      },
    );
  }
  return (
    <details
      className="well captureOptions"
      open={expanded}
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>Screen recorder and screenshot options</summary>
      <fieldset disabled={busy}>
        <div className="pairFilters">
          <label>
            Capture area
            <select value={mode} onChange={(e) => select(e.target.value)}>
              <option value="desktop">All displays</option>
              <option value="monitor">One display</option>
              <option value="region">Rectangle</option>
              <option value="window">Window by title</option>
            </select>
          </label>
          {mode === "monitor" && (
            <label>
              Display
              <select value={index} onChange={(e) => screen(+e.target.value)}>
                {displays.map((m, i) => (
                  <option key={i} value={i}>
                    Display {i + 1} · {m.width} × {m.height}
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode === "window" && (
            <label>
              Exact window title
              <input value={title} onChange={(e) => name(e.target.value)} />
            </label>
          )}
          {mode === "region" &&
            (["x", "y", "width", "height"] as const).map((k) => (
              <label key={k}>
                {k.toUpperCase()} · px
                <input
                  type="number"
                  value={box[k]}
                  onChange={(e) =>
                    area({ ...box, [k]: Math.trunc(+e.target.value) })
                  }
                />
              </label>
            ))}
          <label>
            Countdown
            <select value={delay} onChange={(e) => count(+e.target.value)}>
              {[1, 3, 5, 10, 15].map((n) => (
                <option key={n} value={n}>
                  {n} seconds
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row between flex-wrap">
          <label className="row">
            <input
              type="checkbox"
              checked={cursor}
              onChange={(e) => draw(e.target.checked)}
            />
            Include cursor
          </label>
          <button onClick={() => start(true)}>
            <Camera />
            Take screenshot
          </button>
        </div>
        <div className="pairFilters">
          <label>
            Format
            <select
              value={format}
              onChange={(e) => {
                output(e.target.value);
                if (e.target.value === "gif") device("");
              }}
            >
              <option value="mp4">MP4</option>
              <option value="webm">WebM</option>
              <option value="gif">GIF · 12 fps</option>
            </select>
          </label>
          <label>
            Frame rate
            <select value={fps} onChange={(e) => rate(+e.target.value)}>
              {[15, 24, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n} fps
                </option>
              ))}
            </select>
          </label>
          <label>
            Size limit
            <select value={height} onChange={(e) => size(+e.target.value)}>
              {[720, 1080, 1440, 0].map((n) => (
                <option key={n} value={n}>
                  {n ? n + "p" : "Original"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Quality
            <select value={quality} onChange={(e) => level(+e.target.value)}>
              <option value={18}>High</option>
              <option value={23}>Balanced</option>
              <option value={28}>Smaller file</option>
            </select>
          </label>
          <label>
            Max seconds
            <input
              type="number"
              min={1}
              max={3600}
              value={seconds}
              onChange={(e) => duration(Math.trunc(+e.target.value))}
            />
          </label>
        </div>
        <div className="row flex-wrap">
          <button
            disabled={format === "gif"}
            onClick={() =>
              run(async () => {
                const list = await send<string[]>("audio");
                inputs(list);
                device("");
                if (!list.length)
                  toast("No compatible DirectShow audio inputs found.");
              })
            }
          >
            Find audio inputs
          </button>
          <select
            aria-label="Recording audio"
            value={audio}
            disabled={format === "gif"}
            onChange={(e) => device(e.target.value)}
          >
            <option value="">No audio</option>
            {mics.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <button
            disabled={
              seconds < 1 ||
              seconds > 3600 ||
              (mode === "window" && !title.trim()) ||
              (mode === "monitor" && !displays[index])
            }
            className="primary"
            onClick={() => start(false)}
          >
            <Circle size={14} />
            Start recording
          </button>
        </div>
        <small>
          FFmpeg · Windows desktop pixels. Choose a microphone or a system mix
          input if your device provides one. Use the floating controls to pause,
          resume or stop.
        </small>
      </fieldset>
      {busy && <p>Capture in progress. See Activity for this job.</p>}
      {error && <p className="error">{error}</p>}
      {file && (
        <div className="row flex-wrap">
          <button onClick={() => task(desk("reveal", [file]))}>
            Show recording
          </button>
          <button
            onClick={() =>
              task(desk("add", [file]).then(() => go("Drop Shelf")))
            }
          >
            Add recording to shelf
          </button>
        </div>
      )}
    </details>
  );
}
