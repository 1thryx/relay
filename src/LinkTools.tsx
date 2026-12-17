import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { History, QrCode, Replace, Check } from "lucide-react";
import {
  type FileItem,
  call,
  drive,
  task,
  bytes,
  toast,
  reload,
  get,
  modal,
  ask,
} from "./store";
import { useBusy } from "./ui";

type Version = {
  id: string;
  modifiedTime: string;
  size?: string;
  originalFilename?: string;
  keepForever?: boolean;
};
export default function LinkTools({ file }: { file: FileItem }) {
  const [qr, show] = useState(false),
    [versions, update] = useState<Version[]>(),
    [cursor, next] = useState("");
  const { run, busy, error } = useBusy();
  async function load() {
    const page = await drive<{ revisions?: Version[]; nextPageToken?: string }>(
      { op: "versions", file: file.id, cursor },
    );
    update([...(versions || []), ...(page.revisions || [])]);
    next(page.nextPageToken || "");
  }
  async function replace() {
    const uid = get().active;
    const paths = await call<string[]>("pick", { kind: "files" });
    if (!paths.length || uid !== get().active || get().modal !== "share")
      return;
    if (paths.length !== 1) throw Error("Choose exactly one file.");
    ask(
      "Replace the contents of " + file.name + "?",
      "The Drive link and existing permissions will stay the same. Everyone who can open this file will see the new contents from " +
        paths[0] +
        ".",
      async () => {
        if (get().active !== uid) throw Error("Account changed.");
        await call("replace_file", { file: file.id, path: paths[0] });
        await reload();
        modal();
        toast("New version added to Uploads");
      },
    );
  }
  return (
    <div className="linkTools">
      <div className="row flex-wrap">
        <button onClick={() => show(!qr)} aria-expanded={qr}>
          <QrCode />
          QR code
        </button>
        {!file.mimeType.startsWith("application/vnd.google-apps.") && (
          <>
            <button
              disabled={busy}
              onClick={() =>
                versions ? (update(undefined), next("")) : task(run(load))
              }
            >
              <History />
              Versions
            </button>
            <button disabled={busy} onClick={() => task(run(replace))}>
              <Replace />
              Replace file
            </button>
          </>
        )}
      </div>
      {qr && (
        <div className="qrBox">
          <QRCodeSVG
            value={file.webViewLink!}
            size={162}
            marginSize={4}
            level="M"
          />
          <small>
            Scan to open this link. Existing permissions still apply.
          </small>
        </div>
      )}
      {versions && (
        <div className="revisionList scroll">
          {versions
            .slice()
            .reverse()
            .map((v) => (
              <div key={v.id} className="row between">
                <span>{new Date(v.modifiedTime).toLocaleString()}</span>
                <small>
                  {v.size && bytes(v.size)}{" "}
                  {v.keepForever && <Check size={14} />}
                </small>
              </div>
            ))}
          {!versions.length && <small>No revisions returned.</small>}
          {cursor && (
            <button disabled={busy} onClick={() => task(run(load))}>
              Load more
            </button>
          )}
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
