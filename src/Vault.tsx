import { useEffect, useState, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  ShieldCheck,
  Lock,
  LockOpen,
  Plus,
  Folder,
  File,
  ArrowUp,
  FolderPlus,
  Download,
  FolderInput,
  CloudUpload,
  HardDrive,
  RefreshCw,
} from "lucide-react";
import { useApp, call, toast, task, ask, native, go, get } from "./store";
import { useBusy, IconButton } from "./ui";
import { bytes } from "./store";
import { targets } from "./workspace";
type Item = {
  id: string;
  name: string;
  remote: string;
  path: string;
  minutes: number;
};
type Status = {
  items: Item[];
  installed: boolean;
  open?: { id: string; expires: number } | null;
};
type Entry = { name: string; size: number; folder: boolean };
type Listing = { items: Entry[]; skipped: number };
const invoke = <T,>(action: string, input: Record<string, unknown> = {}) =>
  call<T>("vault_action", { action, input });
const pathOf = (dir: string, name: string) =>
  [dir, name].filter(Boolean).join("/");
export default function Vault() {
  const { accounts, active, local } = useApp();
  const { run, busy, error } = useBusy();
  const [state, set] = useState<Status>({ items: [], installed: true }),
    [selected, select] = useState(""),
    [creating, create] = useState(false),
    [restoring, restoreMode] = useState(false),
    [backup, chooseBackup] = useState(""),
    [useCode, usingCode] = useState(false);
  const [mode, change] = useState<"unlock" | "change" | "recover">("unlock");
  const [remotes, sources] = useState<{ name: string; kind: string }[]>([]);
  const [remote, connect] = useState(""),
    [root, folder] = useState(""),
    [minutes, delay] = useState(get().settings.vaultTimeout),
    [name, title] = useState("");
  const [code, save] = useState(""),
    [time, tick] = useState(Date.now());
  const [rows, list] = useState<Listing>(),
    [path, cd] = useState(""),
    [rename, move] = useState(""),
    [target, edit] = useState(""),
    [adding, make] = useState(false);
  const [parent, dest] = useState("root"),
    [usage, count] = useState<{ count: number; bytes: number }>();
  const revision = useRef(0);
  const current = state.items.find((i) => i.id === selected);
  const opened = !!current && current.id === state.open?.id;
  const person = accounts.find((a) => a.id === active);
  const id = current?.id;
  function clear() {
    revision.current++;
    restoreMode(false);
    chooseBackup("");
    usingCode(false);
    list(undefined);
    cd("");
    save("");
    make(false);
    move("");
    edit("");
    count(undefined);
    change("unlock");
    set((v) => ({ ...v, open: null }));
  }
  async function status() {
    const data = await invoke<Status>("status");
    set(data);
    select(
      (v) =>
        data.open?.id ||
        data.items.find((a) => a.id === v)?.id ||
        data.items[0]?.id ||
        "",
    );
    return data;
  }
  async function browse(dir: string, vid = id) {
    const v = revision.current;
    const r = await invoke<Listing>("list", { id: vid, path: dir });
    if (v !== revision.current) return;
    list({
      ...r,
      items: r.items.sort(
        (a, b) =>
          Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name),
      ),
    });
    cd(dir);
    tick(Date.now());
    await status();
  }
  useEffect(() => {
    if (!native) return;
    const off = listen("vault-locked", clear);
    task(
      run(async () => {
        const v = await status();
        if (v.open) await browse("", v.open.id);
      }),
    );
    return () => {
      revision.current++;
      off.then((f) => f());
      task(invoke("lock"));
    };
  }, []);
  useEffect(() => {
    if (!opened) return;
    const timer = setInterval(() => {
      tick(Date.now());
      if (state.open && Date.now() >= state.open.expires)
        task(
          status().then((s) => {
            if (!s.open) clear();
          }),
        );
    }, 1000);
    return () => clearInterval(timer);
  }, [state.open, opened]);
  async function submit(form: HTMLFormElement) {
    const fields = new FormData(form);
    const password = String(fields.get("password") || "");
    const next = String(fields.get("next") || "");
    if (
      (restoring || creating || !current || mode !== "unlock") &&
      String(fields.get("again")) !==
        (restoring ? next : creating || !current ? password : next)
    )
      throw Error("The passphrases do not match.");
    const action = restoring
      ? "restore"
      : creating || !current
        ? "create"
        : mode === "unlock"
          ? "unlock"
          : "change";
    form.reset();
    const v = revision.current;
    const response = await invoke<{ recovery: string; id: string } | null>(
      action,
      {
        id: id || "",
        password,
        new_password: next,
        recovery: restoring ? useCode : mode === "recover",
        folder: backup,
        name,
        remote,
        path: root,
        minutes,
      },
    );
    if (v !== revision.current) return;
    change("unlock");
    create(false);
    restoreMode(false);
    chooseBackup("");
    usingCode(false);
    title("");
    connect("");
    folder("");
    const fresh = await status();
    if (response?.recovery) {
      save(response.recovery);
      return;
    }
    if (fresh.open) await browse("", fresh.open.id);
  }
  async function lock() {
    clear();
    await invoke("lock");
    await status();
  }
  async function add() {
    const files = await call<string[]>("pick", { kind: "files" });
    if (!files.length) return;
    await invoke("add", { id, path, files });
    toast("Encryption complete");
    await browse(path);
  }
  async function take(action: "export" | "backup", entry?: string) {
    const [folder] = await call<string[]>("pick", { kind: "folder" });
    if (!folder) return;
    await invoke(action, { id, path: entry || "", folder });
    toast(
      action === "export"
        ? "Decrypted copy saved"
        : "Encrypted backup verified",
    );
    await status();
  }
  return (
    <div className="workspace bench scroll vaultRoom">
      <div className="row between flex-wrap">
        <h1>Vault</h1>
        {opened ? (
          <button onClick={() => task(lock())}>
            <Lock />
            Lock now
          </button>
        ) : (
          state.items.length > 0 && (
            <button
              disabled={busy}
              onClick={() => {
                restoreMode(false);
                chooseBackup("");
                create(!creating);
                change("unlock");
              }}
            >
              {creating ? (
                "Back to vaults"
              ) : (
                <>
                  <Plus />
                  New vault
                </>
              )}
            </button>
          )
        )}
      </div>
      <p className="intro">
        Experimental · Encrypted storage on this PC or a connected Cloud Bridge
        provider. Keep an independent backup.
      </p>
      {!state.installed && (
        <p className="banner">
          Install the Rivlea cloud pack to use encrypted storage.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {busy && <small role="status">Working…</small>}
      {opened && state.open && current ? (
        <>
          <div className="row vaultTag flex-wrap">
            <LockOpen size={17} />
            <strong className="truncate">{current.name}</strong>
            <small className="truncate">{current.remote || "This PC"}</small>
            <span>
              {Math.max(0, Math.ceil((state.open.expires - time) / 1000))}s
              until lock
            </span>
          </div>
          {code ? (
            <div className="well stack vaultKey">
              <h2>Save your recovery code</h2>
              <p>
                Store this code in a password manager. It is shown once. Keep a
                separate encrypted backup including Recovery.kdbx. Rivlea cannot
                reset lost secrets.
              </p>
              <code className="select-text">{code}</code>
              <button
                className="primary"
                onClick={() => {
                  save("");
                  task(run(() => browse("")));
                }}
              >
                I saved the code
              </button>
            </div>
          ) : (
            <>
              <div className="row flex-wrap">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => run(add)}
                >
                  <Plus />
                  Encrypt files
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    make(true);
                    move("");
                    edit("");
                  }}
                >
                  <FolderPlus />
                  New folder
                </button>
                <button disabled={busy} onClick={() => run(() => browse(path))}>
                  <RefreshCw />
                  Refresh
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      count(await invoke("usage", { id }));
                      await status();
                    })
                  }
                >
                  <HardDrive />
                  {usage
                    ? bytes(usage.bytes) + " encrypted"
                    : "Measure storage"}
                </button>
              </div>
              {(adding || rename) && (
                <div className="well stack">
                  <label className="stack">
                    {adding
                      ? "Folder name"
                      : "Move or rename · enter the full path inside this vault"}
                    <input
                      autoFocus
                      value={target}
                      onChange={(e) => edit(e.target.value)}
                    />
                  </label>
                  <div className="row">
                    <button
                      disabled={busy || !target.trim()}
                      onClick={() =>
                        run(async () => {
                          await invoke(adding ? "mkdir" : "move", {
                            id,
                            path: adding ? pathOf(path, target.trim()) : rename,
                            target: target.trim(),
                          });
                          make(false);
                          move("");
                          edit("");
                          await browse(path);
                        })
                      }
                    >
                      {adding ? "Create" : "Move file"}
                    </button>
                    <button
                      onClick={() => {
                        make(false);
                        move("");
                        edit("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <div className="row">
                <IconButton
                  title="Parent folder"
                  icon={ArrowUp}
                  disabled={!path || busy}
                  click={() =>
                    task(
                      run(() => browse(path.split("/").slice(0, -1).join("/"))),
                    )
                  }
                />
                <b className="truncate">{path || "Vault contents"}</b>
              </div>
              {rows?.skipped ? (
                <p>
                  Some entries have unsupported names. Check the underlying
                  provider.
                </p>
              ) : null}
              {rows && !rows.items.length && (
                <div className="well">
                  This folder is empty. Use Encrypt files to add a protected
                  copy.
                </div>
              )}
              {rows?.items.map((f) => {
                const full = pathOf(path, f.name);
                return (
                  <div className="logRow" key={full}>
                    {f.folder ? <Folder size={17} /> : <File size={17} />}
                    {f.folder ? (
                      <button
                        className="subtle truncate"
                        onClick={() => run(() => browse(full))}
                        disabled={busy}
                      >
                        {f.name}
                      </button>
                    ) : (
                      <>
                        <b className="truncate flex-1">{f.name}</b>
                        <small>{bytes(f.size)}</small>
                        <IconButton
                          icon={FolderInput}
                          disabled={busy}
                          title="Move or rename"
                          click={() => {
                            make(false);
                            move(full);
                            edit(full);
                          }}
                        />
                        <IconButton
                          icon={Download}
                          disabled={busy}
                          title="Export decrypted copy"
                          click={() =>
                            ask(
                              "Export a decrypted copy?",
                              "Choose a private NTFS folder. Anyone with access to the new file will be able to read it.",
                              () => take("export", full),
                            )
                          }
                        />
                      </>
                    )}
                  </div>
                );
              })}
              <details className="well">
                <summary>Back up encrypted data and keys</summary>
                <p className="intro">
                  Make a verified copy of encrypted objects and both protected
                  key files. Drive backups first stage a copy on this PC. Check
                  available space. Older backups keep their original passwords.
                </p>
                <div className="row flex-wrap">
                  <button
                    disabled={busy}
                    onClick={() => run(() => take("backup"))}
                  >
                    Export backup
                  </button>
                  {person && (
                    <>
                      <select
                        aria-label="Private Drive backup destination"
                        value={parent}
                        onChange={(e) => dest(e.target.value)}
                      >
                        {targets(local.destination, local.pins).map((f) => (
                          <option value={f.id} key={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                      <button
                        disabled={busy}
                        onClick={() =>
                          ask(
                            "Back up to Google Drive?",
                            "Queue an encrypted snapshot for " +
                              person.email +
                              ". Parent folder permissions apply. The encrypted staging copy stays on this PC.",
                            async () => {
                              if (get().active !== active)
                                throw Error(
                                  "Switch back to the original account.",
                                );
                              await invoke("drive", { id, target: parent });
                              toast("Encrypted backup queued");
                              await status();
                            },
                          )
                        }
                      >
                        <CloudUpload />
                        Back up to Drive
                      </button>
                    </>
                  )}
                </div>
              </details>
              <small>
                Leaving this page locks the vault. Long operations can be
                interrupted when the lock timer expires.
              </small>
            </>
          )}
        </>
      ) : (
        <form
          key={
            restoring
              ? "restore" + String(useCode)
              : (creating ? "create" : id) + mode
          }
          className="well stack vaultKey"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            task(run(() => submit(form)));
          }}
        >
          <div className="vaultShield">
            <ShieldCheck size={28} />
          </div>
          {restoring ? (
            <>
              <h2>Restore a backup</h2>
              <small>
                Use a trusted Rivlea backup outside the app profile. Restores a
                new local vault with a five-minute lock. The original stays
                intact. Allow space for a full copy.
              </small>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  task(
                    run(async () => {
                      const [path] = await call<string[]>("pick", {
                        kind: "folder",
                      });
                      if (path) chooseBackup(path);
                    }),
                  )
                }
              >
                <Folder />
                <span title={backup} className="truncate">
                  {backup || "Select backup folder"}
                </span>
              </button>
              <label className="stack">
                New vault name
                <input
                  required
                  value={name}
                  onChange={(e) => title(e.target.value)}
                  maxLength={48}
                  placeholder="Restored archive"
                />
              </label>
              <label className="stack">
                Unlock backup with
                <select
                  value={useCode ? "code" : "pass"}
                  onChange={(e) => usingCode(e.target.value === "code")}
                  disabled={busy}
                >
                  <option value="pass">Original passphrase · Keys.kdbx</option>
                  <option value="code">Recovery code · Recovery.kdbx</option>
                </select>
              </label>
            </>
          ) : creating || !current ? (
            <>
              <h2>Create an encrypted vault</h2>
              <label className="stack">
                Vault name
                <input
                  value={name}
                  required
                  maxLength={48}
                  onChange={(e) => title(e.target.value)}
                  placeholder="Private archive"
                />
              </label>
              <label className="stack">
                Storage
                <select
                  value={remote}
                  onChange={(e) => connect(e.target.value)}
                >
                  <option value="">This PC · encrypted local folder</option>
                  {remotes.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name} · {r.kind}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row flex-wrap">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const r = await call<{ name: string; kind: string }[]>(
                        "cloud",
                        {
                          action: "remotes",
                          remote: "",
                          path: "",
                          target: "",
                          folder: "",
                        },
                      );
                      sources(r);
                      connect("");
                      if (!r.length)
                        toast(
                          "No connections found. Add a provider in Cloud Bridge.",
                        );
                    })
                  }
                >
                  Find connections
                </button>
                <button
                  type="button"
                  className="subtle"
                  onClick={() => go("Cloud Bridge")}
                >
                  Cloud Bridge
                </button>
              </div>
              {remote && (
                <label className="stack">
                  Remote parent path
                  <input
                    placeholder="Folder or bucket/folder"
                    value={root}
                    onChange={(e) => folder(e.target.value)}
                  />
                </label>
              )}
              <label className="stack">
                Lock after
                <select
                  value={minutes}
                  onChange={(e) => delay(Number(e.target.value))}
                >
                  {[1, 5, 15, 30, 60].map((m) => (
                    <option value={m} key={m}>
                      {m} minutes
                    </option>
                  ))}
                </select>
              </label>
              <small>
                Vault names and provider locations are visible on this PC. File
                contents and names are encrypted. Create a local vault to back
                up encrypted snapshots to Google Drive.
              </small>
            </>
          ) : (
            <>
              <h2>
                {mode === "unlock"
                  ? "Unlock vault"
                  : mode === "recover"
                    ? "Recover access"
                    : "Change password"}
              </h2>
              <select
                aria-label="Choose vault"
                value={id}
                disabled={busy}
                onChange={(e) => {
                  select(e.target.value);
                  change("unlock");
                }}
              >
                {state.items.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.remote || "This PC"}
                  </option>
                ))}
              </select>
            </>
          )}
          <label className="stack">
            {restoring
              ? useCode
                ? "Backup recovery code"
                : "Backup passphrase"
              : mode === "recover"
                ? "Recovery code"
                : "Passphrase"}
            <input
              autoComplete="off"
              type="password"
              name="password"
              minLength={14}
              required
              placeholder="At least 14 characters"
            />
          </label>
          {(restoring || mode !== "unlock") && (
            <label className="stack">
              New passphrase
              <input
                autoComplete="new-password"
                type="password"
                name="next"
                minLength={14}
                required
              />
            </label>
          )}
          {(restoring || creating || !current || mode !== "unlock") && (
            <label className="stack">
              Repeat passphrase
              <input
                type="password"
                autoComplete="new-password"
                name="again"
                required
              />
            </label>
          )}
          <button
            className="primary"
            type="submit"
            disabled={busy || !state.installed || (restoring && !backup)}
          >
            <Lock size={16} />
            {restoring
              ? busy
                ? "Verifying backup…"
                : "Restore and verify"
              : creating || !current
                ? "Create vault"
                : mode === "unlock"
                  ? "Unlock"
                  : "Save new password"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              restoreMode(!restoring);
              usingCode(false);
              chooseBackup("");
              change("unlock");
              title("");
            }}
          >
            {restoring ? "Cancel restore" : "Restore from backup"}
          </button>
          {!restoring && !creating && current && (
            <div className="row flex-wrap">
              {(["unlock", "change", "recover"] as const)
                .filter((v) => v !== mode)
                .map((v) => (
                  <button
                    className="subtle"
                    type="button"
                    disabled={busy}
                    key={v}
                    onClick={() => change(v)}
                  >
                    {v === "unlock"
                      ? "Back"
                      : v === "change"
                        ? "Change password"
                        : "Use recovery code"}
                  </button>
                ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
