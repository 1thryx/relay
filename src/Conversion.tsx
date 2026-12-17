import { Toggle } from "./ui";
export const conversion = {
  audio: "mp3",
  kbps: 160,
  channels: 2,
  rate: 48000,
  video: "mp4",
  codec: "libx264",
  mute: false,
  fps: 0,
  crf: 23,
  quality: 86,
  rotation: 0,
  flip: "none",
  square: false,
  sourceEncoding: "utf-8-sig",
  encoding: "utf-8",
};
type Values = typeof conversion & { width: number; format: string };
export function Conversion<T extends Values>({
  op,
  o,
  edit,
}: {
  op: string;
  o: T;
  edit: (n: T) => void;
}) {
  const toggle = (k: "square" | "mute", label: string) => (
    <div className="row">
      <Toggle label={label} on={o[k]} change={(b) => edit({ ...o, [k]: b })} />
      {label}
    </div>
  );
  const field = (
    k: keyof Values,
    label: string,
    values: (string | number)[],
  ) => (
    <label>
      {label}
      <select
        value={String(o[k])}
        onChange={(e) =>
          edit({
            ...o,
            [k]:
              typeof values[0] === "number"
                ? Number(e.target.value)
                : e.target.value,
          })
        }
      >
        {values.map((n) => (
          <option key={n} value={n}>
            {n === 0 && k === "fps" ? "Auto" : n}
          </option>
        ))}
      </select>
    </label>
  );
  const enc = ["utf-8", "utf-8-sig", "utf-16", "cp1252", "cp1256"];
  if (!["sound", "video", "image", "encoding"].includes(op)) return null;
  return (
    <div className="formgrid">
      {op === "encoding" && (
        <>
          {field("sourceEncoding", "Read as", enc)}
          {field("encoding", "Write as", enc)}
        </>
      )}
      {op === "image" && (
        <>
          {field("rotation", "Clockwise degrees", [0, 90, 180, 270])}
          {field("flip", "Flip", ["none", "horizontal", "vertical"])}
          {["jpg", "webp", "avif"].includes(o.format) &&
            field("quality", "Quality", [35, 50, 65, 75, 80, 86, 90, 95, 100])}
          {toggle("square", "Crop to square")}
        </>
      )}
      {op === "sound" && (
        <>
          {field("audio", "Audio format", [
            "mp3",
            "wav",
            "flac",
            "aac",
            "ogg",
            "m4a",
            "opus",
          ])}
          {!["wav", "flac"].includes(o.audio) &&
            field("kbps", "Bitrate (kbps)", [64, 96, 128, 160, 192, 256, 320])}
          {o.audio !== "opus" &&
            field("rate", "Sample rate (Hz)", [22050, 44100, 48000])}
          {field("channels", "Channels", [1, 2])}
        </>
      )}
      {op === "video" && (
        <>
          {field("video", "Container", [
            "mp4",
            "mov",
            "mkv",
            "avi",
            "webm",
            "gif",
          ])}
          {field("width", "Maximum width", [480, 720, 1280, 1920, 2560, 3840])}
          {field(
            "fps",
            "Frames per second",
            [0, 10, 12, 15, 24, 25, 30, 50, 60],
          )}
          {["mp4", "mov", "mkv"].includes(o.video) &&
            field("codec", "Video codec", ["libx264", "libx265"])}
          {!["gif", "avi"].includes(o.video) &&
            field(
              "crf",
              "CRF · lower is sharper",
              [16, 19, 21, 23, 25, 28, 31, 35],
            )}
          {o.video !== "gif" && toggle("mute", "Remove audio")}
        </>
      )}
    </div>
  );
}
