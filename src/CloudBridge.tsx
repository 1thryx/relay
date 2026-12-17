import { useState } from "react";
import {
  Cloud,
  Folder,
  File,
  ArrowRight,
  ChevronLeft,
  CloudUpload,
  RotateCw,
  Search,
  HardDrive,
} from "lucide-react";
import { call, task, ask, bytes, toast } from "./store";
import { useBusy } from "./ui";
import { desk } from "./workspace";
type Remote = { name: string; kind: string };
type Quota = { used: number | null; free: number | null; total: number | null };
type Matches = {
  hits: { remote: string; path: string; size: number }[];
  failed: string[];
  limited: boolean;
};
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
    [selected, select] = useState<Row[]>([]),
    [check, verify] = useState(false),
    [term, find] = useState(""),
    [all, everywhere] = useState(false),
    [matches, results] = useState<Matches>(),
    [quota, storage] = useState<Quota>(),
    [limit, more] = useState(300);
  const chosen = selected[0];
  const pick = (row?: Row) => select(row ? [row] : []);
  const filtered = entries.filter((f) =>
    f.Name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  async function search() {
    results(await send<Matches>("search", all ? "" : remote, term));
  }
  async function copy() {
    await call("cloud", {
      action: "batch",
      remote,
      path,
      target,
      folder: dest,
      names: selected.map((f) => f.Name),
      verify: check,
    });
    pick();
    toast(
      check
        ? "Batch verified. The destination matches the source."
        : "Copy finished. Existing files were skipped.",
    );
  }
  async function browse(name: string, dir: string) {
    const rows = await send<Row[]>("list", name, dir);
    list(
      rows.sort(
        (a, b) =>
          Number(b.IsDir) - Number(a.IsDir) || a.Name.localeCompare(b.Name),
      ),
    );
    set(name);
    storage(undefined);
    more(300);
    results(undefined);
    if (target === name) to("");
    cd(dir);
    pick(undefined);
    query("");
  }
  const full = (name: string) => [path, name].filter(Boolean).join("/");
  async function connect() {
    const r = await send<Remote[]>("remotes");
    save(r);
    results(undefined);
    storage(undefined);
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
          <section className="well stack cloudFind">
            <form
              className="row flex-wrap"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy && term.trim().length >= 2) task(run(search));
              }}
            >
              <input
                className="flex-1 min-w-0"
                aria-label="Search provider files"
                placeholder="Find files in subfolders"
                type="search"
                value={term}
                onChange={(e) => {
                  find(e.target.value);
                  results(undefined);
                }}
                disabled={busy}
                maxLength={128}
              />
              <label className="row syncRecursive">
                <input
                  type="checkbox"
                  checked={all}
                  disabled={busy}
                  onChange={(e) => {
                    everywhere(e.target.checked);
                    results(undefined);
                  }}
                />
                All connections
              </label>
              <button
                disabled={busy || term.trim().length < 2 || (!remote && !all)}
              >
                <Search />
                Search
              </button>
            </form>
            <small>
              Search file paths from the{" "}
              {all ? "configured roots" : (remote || "selected") + " root"} up
              to 12 levels deep. This can use provider requests.
            </small>
            {matches && (
              <>
                <div className="row between">
                  <b>
                    {matches.hits.length} matches
                    {matches.limited ? " · first 500" : ""}
                  </b>
                  <button disabled={busy} onClick={() => results(undefined)}>
                    Close
                  </button>
                </div>
                {!!matches.failed.length && (
                  <p className="error">
                    Could not finish searching {matches.failed.join(", ")}.
                    Check connections or try a smaller remote.
                  </p>
                )}
                <div className="scroll cloudHits">
                  {matches.hits.map((hit, i) => (
                    <button
                      className="row subtle"
                      key={i}
                      disabled={busy}
                      title={"Show in " + hit.remote + ":/" + hit.path}
                      onClick={() =>
                        task(
                          run(async () => {
                            const bits = hit.path.split("/");
                            const name = bits.pop()!;
                            await browse(hit.remote, bits.join("/"));
                            query(name);
                          }),
                        )
                      }
                    >
                      <Folder />
                      <strong>{hit.remote}</strong>
                      <span className="flex-1 truncate text-left">
                        {hit.path}
                      </span>
                      <small>{hit.size < 0 ? "" : bytes(hit.size)}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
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
                <button
                  disabled={busy}
                  onClick={() =>
                    task(
                      run(async () =>
                        storage(await send<Quota>("quota", remote)),
                      ),
                    )
                  }
                >
                  <HardDrive />
                  Storage
                </button>
                <button disabled={busy} onClick={() => task(run(upload))}>
                  <CloudUpload />
                  Send shelf
                </button>
              </div>
              {quota && (
                <small>
                  {[
                    ["used", quota.used],
                    ["free", quota.free],
                    ["total", quota.total],
                  ]
                    .map(([k, v]) =>
                      typeof v === "number" && v >= 0 ? bytes(v) + " " + k : "",
                    )
                    .filter(Boolean)
                    .join(" · ") || "This provider did not report a quota."}
                </small>
              )}
              <input
                type="search"
                placeholder="Filter this folder"
                value={q}
                onChange={(e) => {
                  query(e.target.value);
                  more(300);
                }}
              />
              {chosen && (
                <div className="well stack">
                  <div className="row between flex-wrap">
                    <h3
                      className="truncate"
                      title={selected.map((f) => f.Name).join("\n")}
                    >
                      {selected.length > 1
                        ? selected.length + " items selected"
                        : chosen.Name}
                    </h3>
                    <button disabled={busy} onClick={() => pick()}>
                      Clear
                    </button>
                  </div>
                  <small>
                    Folders keep their names and structure. Existing files are
                    skipped.
                  </small>
                  {selected.length === 1 && !chosen.IsDir && (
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
                  <label className="row syncRecursive">
                    <input
                      type="checkbox"
                      checked={check}
                      disabled={busy}
                      onChange={(e) => verify(e.target.checked)}
                    />
                    Verify contents after copying
                  </label>
                  {check && (
                    <small>
                      Verification reads both copies through this PC and may add
                      bandwidth charges. A different existing copy will fail
                      verification.
                    </small>
                  )}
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
                        selected.map((f) => f.Name).join(", ") +
                          " → " +
                          target +
                          ":/" +
                          dest +
                          ". Existing files are skipped. Destination permissions apply. " +
                          (check
                            ? "Verification downloads both copies. "
                            : "") +
                          "Keep Rivlea running. You can cancel in Activity.",
                        copy,
                      )
                    }
                  >
                    <ArrowRight />
                    {check ? "Copy and verify" : "Copy to provider"}
                  </button>
                </div>
              )}
              {!!filtered.length && (
                <div className="row between flex-wrap">
                  <small>
                    {filtered.length} matches · Select up to 50 items
                  </small>
                  <button
                    disabled={busy}
                    onClick={() => select(filtered.slice(0, 50))}
                  >
                    Select {Math.min(50, filtered.length)}
                  </button>
                </div>
              )}
              {filtered.slice(0, limit).map((f, i) => (
                <div className="row shelfRow" key={i}>
                  <label className="row syncRecursive">
                    <input
                      type="checkbox"
                      aria-label={"Select " + f.Name}
                      checked={selected.includes(f)}
                      disabled={
                        busy || (!selected.includes(f) && selected.length >= 50)
                      }
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...selected, f]
                            : selected.filter((x) => x !== f),
                        )
                      }
                    />
                  </label>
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
                    <span className="truncate flex-1 text-left">{f.Name}</span>
                  </button>
                  <small>{f.IsDir ? "Folder" : bytes(f.Size)}</small>
                  <button onClick={() => pick(f)} disabled={busy}>
                    Copy…
                  </button>
                </div>
              ))}
              <small>
                {entries.length} items · Copy operations skip existing file
                names.
              </small>
              {filtered.length > limit && (
                <button onClick={() => more(limit + 300)}>Show more</button>
              )}
            </>
          )}
        </>
      )}
      {busy && <progress />}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
