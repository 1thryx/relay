import { useState } from "react";
import {
  Cloud,
  Folder,
  File,
  ArrowRight,
  ChevronLeft,
  CloudUpload,
  RotateCw,
} from "lucide-react";
import { call, task, ask, bytes, toast } from "./store";
import { useBusy } from "./ui";
import { desk } from "./workspace";
type Remote = { name: string; kind: string };
type Row = { Name: string; Size: number; IsDir: boolean };
const send = <T,>(
  action: string,
  remote = "",
  path = "",
  target = "",
  folder = "",
  paths?: string[],
) => call<T>("cloud", { action, remote, path, target, folder, paths });
export default function CloudBridge() {
  const { error, run, busy } = useBusy(),
    [accounts, save] = useState<Remote[]>(),
    [remote, set] = useState(""),
    [path, cd] = useState(""),
    [entries, list] = useState<Row[]>([]),
    [q, query] = useState(""),
    [target, to] = useState(""),
    [dest, folder] = useState(""),
    [chosen, pick] = useState<Row>();
  async function browse(name: string, dir: string) {
    const rows = await send<Row[]>("list", name, dir);
    list(
      rows.sort(
        (a, b) =>
          Number(b.IsDir) - Number(a.IsDir) || a.Name.localeCompare(b.Name),
      ),
    );
    set(name);
    cd(dir);
    pick(undefined);
    query("");
  }
  const full = (name: string) => [path, name].filter(Boolean).join("/");
  async function connect() {
    const r = await send<Remote[]>("remotes");
    save(r);
    set("");
    list([]);
    cd("");
    pick(undefined);
    to("");
    if (r.length) await browse(r[0].name, "");
  }
  async function upload() {
    const { items } = await desk();
    if (!items.length || items.some((i) => i.folder))
      throw Error("Collect individual files in Drop Shelf first.");
    ask(
      "Send " + items.length + " files?",
      "Copy shelf originals to " +
        remote +
        ":/" +
        path +
        ". Existing files are skipped. Destination access applies.",
      async () => {
        await send(
          "send",
          remote,
          path,
          "",
          "",
          items.map((i) => i.path),
        );
        await browse(remote, path);
        toast("Copy finished. Existing names were skipped.");
      },
    );
  }
  return (
    <div className="workspace scroll bench">
      <div className="row between flex-wrap">
        <h1>Cloud Bridge</h1>
        <button
          disabled={busy}
          onClick={() =>
            ask(
              "Open provider setup?",
              "Starts the installed rclone configuration wizard in a separate terminal. Finish sign-in there and choose Find connections.",
              async () => {
                await send("configure");
              },
            )
          }
        >
          Configure providers
        </button>
        <button disabled={busy} onClick={() => task(run(connect))}>
          <RotateCw />
          Find connections
        </button>
      </div>
      <p className="intro">
        Browse configured rclone providers and copy files between them.
        Transfers use this PC and may incur provider charges.
      </p>
      {!accounts?.length && (
        <div className="well bridgeSetup">
          <div className="cloudArt">
            <span>
              <Cloud />
            </span>
            <span>
              <ArrowRight />
            </span>
            <span>
              <CloudUpload />
            </span>
          </div>
          <h2>
            {accounts ? "No supported connections" : "Connect another provider"}
          </h2>
          <p>
            Use OneDrive, Dropbox, Google Drive, Box, S3, WebDAV and other
            supported rclone connections.
          </p>
          <ol>
            <li>Use Rivlea’s cloud pack, or install rclone on your PATH.</li>
            <li>
              Choose Configure providers or run{" "}
              <code>scripts/connect-cloud.ps1</code>
              to connect your providers. These sign-ins are separate from
              Rivlea’s Google account.
            </li>
            <li>Choose Find connections. Credentials stay with rclone.</li>
          </ol>
          <button
            className="primary"
            disabled={busy}
            onClick={() => task(run(connect))}
          >
            <Cloud />
            Find connections
          </button>
        </div>
      )}
      {!!accounts?.length && (
        <>
          <div className="row flex-wrap">
            {accounts.map((a) => (
              <button
                key={a.name}
                className={a.name === remote ? "primary" : ""}
                disabled={busy}
                onClick={() => task(run(() => browse(a.name, "")))}
              >
                <Cloud />
                {a.name} · {a.kind}
              </button>
            ))}
          </div>
          {remote && (
            <>
              {accounts.find((a) => a.name === remote)?.kind === "crypt" && (
                <p className="notice30">
                  Encrypted remote · Sending here uses your rclone crypt
                  settings. Exporting or copying from here decrypts content. A
                  regular destination receives readable files.
                </p>
              )}
              <div className="row between flex-wrap">
                <button
                  disabled={busy || !path}
                  onClick={() =>
                    task(
                      run(() =>
                        browse(remote, path.split("/").slice(0, -1).join("/")),
                      ),
                    )
                  }
                >
                  <ChevronLeft />
                  Up
                </button>
                <span className="truncate flex-1">
                  {remote}:/{path}
                </span>
                <button disabled={busy} onClick={() => task(run(upload))}>
                  <CloudUpload />
                  Send shelf
                </button>
              </div>
              <input
                type="search"
                placeholder="Filter this folder"
                value={q}
                onChange={(e) => query(e.target.value)}
              />
              {chosen && (
                <div className="well stack">
                  <h3 className="truncate">
                    Copy {chosen.Name} {chosen.IsDir ? "contents" : ""}
                  </h3>
                  {!chosen.IsDir && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        ask(
                          "Export a readable local copy?",
                          chosen.Name +
                            " will be saved in Rivlea’s local workshop. This decrypts items from encrypted remotes.",
                          async () => {
                            const v = await send<{ files: string[] }>(
                              "export",
                              remote,
                              full(chosen.Name),
                            );
                            await desk("reveal", v.files);
                            toast("Export saved. Find it in Activity.");
                          },
                        )
                      }
                    >
                      Export to this PC
                    </button>
                  )}
                  <div className="formgrid">
                    <label>
                      Destination provider
                      <select
                        value={target}
                        onChange={(e) => to(e.target.value)}
                      >
                        <option value="">Choose provider</option>
                        {accounts
                          .filter((a) => a.name !== remote)
                          .map((a) => (
                            <option key={a.name}>{a.name}</option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Destination folder
                      <input
                        value={dest}
                        onChange={(e) => folder(e.target.value)}
                        placeholder="Root"
                      />
                    </label>
                  </div>
                  <button
                    className="primary"
                    disabled={busy || !target || target === remote}
                    onClick={() =>
                      ask(
                        (accounts.find((a) => a.name === remote)?.kind ===
                        "crypt"
                          ? "Decrypt and copy to "
                          : "Copy to ") +
                          target +
                          "?",
                        full(chosen.Name) +
                          " → " +
                          target +
                          ":/" +
                          dest +
                          ". Existing files are skipped. Destination permissions apply. Keep Rivlea running.",
                        async () => {
                          await send(
                            "copy",
                            remote,
                            full(chosen.Name),
                            target,
                            dest,
                          );
                          pick(undefined);
                          toast("Copy finished. Existing names were skipped.");
                        },
                      )
                    }
                  >
                    <ArrowRight />
                    Copy to provider
                  </button>
                </div>
              )}
              {entries
                .filter((f) => f.Name.toLowerCase().includes(q.toLowerCase()))
                .slice(0, 500)
                .map((f, i) => (
                  <div className="row shelfRow" key={i}>
                    <button
                      className="subtle min-w-0 flex-1"
                      disabled={busy}
                      onClick={() =>
                        f.IsDir
                          ? task(run(() => browse(remote, full(f.Name))))
                          : pick(f)
                      }
                    >
                      {f.IsDir ? <Folder /> : <File />}
                      <span className="truncate flex-1 text-left">
                        {f.Name}
                      </span>
                    </button>
                    <small>{f.IsDir ? "Folder" : bytes(f.Size)}</small>
                    <button onClick={() => pick(f)} disabled={busy}>
                      Copy…
                    </button>
                  </div>
                ))}
              <small>
                {entries.length} items · Up to 500 matches shown. Copy
                operations skip existing file names.
              </small>
            </>
          )}
        </>
      )}
      {busy && <progress />}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
