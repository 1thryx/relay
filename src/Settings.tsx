import { version } from "../package.json";
import { useState, type ReactNode } from "react";
import { FolderOpen, Check, ArrowUpRight, AlertCircle } from "lucide-react";
import { Portable } from "./Portable";
import { Navigation } from "./Navigation";
import { Tools, Updates, Feedback } from "./Release";
import { Accounts } from "./Accounts";
import { Options } from "./Quick";
import { Mark } from "./Art";
import {
  useApp,
  task,
  cmd,
  set,
  pref,
  ask,
  web,
  pick,
  toast,
  saveLocal,
  localDefaults,
  modal,
  requireUser,
  go,
  call,
  type Settings as Prefs,
} from "./store";
import { bindings, keyName } from "./shortcuts";
import { themes, palette, categories } from "./themes";
import { Toggle } from "./ui";
function Row({
  name,
  hint = "",
  children,
}: {
  name: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="row between config">
      <div>
        <b>{name}</b>
        {hint && <p>{hint}</p>}
      </div>
      {children}
    </div>
  );
}
export default function Settings() {
  const { settings: p, section: t, local, folder, active } = useApp();
  const m = p.media;
  const toggle = (name: string, key: keyof Prefs, hint = "") => (
    <Row name={name} hint={hint}>
      <Toggle label={name} on={!!p[key]} change={(v) => pref({ [key]: v })} />
    </Row>
  );
  const num = (
    name: string,
    key: keyof Prefs,
    min: number,
    max: number,
    hint = "",
  ) => (
    <Row name={name} hint={hint}>
      <input
        aria-label={name}
        type="number"
        min={min}
        max={max}
        defaultValue={Number(p[key])}
        key={key}
        onBlur={(e) => {
          const n = Math.round(Math.min(max, Math.max(min, +e.target.value)));
          pref({ [key]: n });
          e.target.value = String(n);
        }}
      />
    </Row>
  );
  const select = (name: string, key: keyof Prefs, values: string[]) => (
    <Row name={name}>
      <select
        aria-label={name}
        value={String(p[key])}
        onChange={(e) => pref({ [key]: e.target.value })}
      >
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </Row>
  );
  const media = (patch: Partial<typeof m>) =>
    pref({ media: { ...m, ...patch } });
  function configure(action: string, key: string) {
    if (
      Object.entries({ ...bindings, ...p.keys, "Quick Upload": p.hotkey }).some(
        ([n, v]) => n !== action && v === key,
      ) ||
      ["Ctrl+V", "Escape", "Tab", "Alt+F4"].includes(key)
    )
      return toast("This shortcut is already in use.", true);
    if (key === "Ctrl+Shift+Space")
      return toast("Reserved for Rivlea Spotlight.", true);
    if (action === "Quick Upload") pref({ hotkey: key });
    else pref({ keys: { ...p.keys, [action]: key } });
  }
  return (
    <div className="workspace settings">
      <h1>Settings</h1>
      <div className="settingsGrid">
        <div className="menu scroll">
          {categories.map((n) => (
            <button
              key={n}
              className={t === n ? "selected" : ""}
              onClick={() => set({ section: n })}
            >
              {n}
            </button>
          ))}
        </div>
        <section className="scroll stack" key={t}>
          <h2>{t}</h2>
          {t === "Portable settings" && <Portable />}
          {t === "Navigation" && <Navigation />}
          {t === "Storage Analysis" && (
            <>
              {num(
                "Large file threshold in MiB",
                "largeFileMiB",
                0,
                1048576,
                "The Largest view opens with this minimum size. Zero includes all files.",
              )}
              {num(
                "Days without activity",
                "inactiveDays",
                1,
                3650,
                "Applies to inactive files and old archives. Some views can be unreported.",
              )}
              <button onClick={() => go("Storage")}>Analyze storage</button>
            </>
          )}{" "}
          {t === "Folder Sync" && (
            <>
              <Row
                name="New schedule interval"
                hint="Used when setting up a new pair. Existing schedules keep their interval."
              >
                <select
                  aria-label="Default check interval"
                  value={p.defaultSyncMinutes}
                  onChange={(e) =>
                    pref({ defaultSyncMinutes: Number(e.target.value) })
                  }
                >
                  {[1, 5, 15, 30, 60, 360, 1440].map((n) => (
                    <option value={n} key={n}>
                      {n < 60 ? n + " min" : n / 60 + " hr"}
                    </option>
                  ))}
                </select>
              </Row>
              <button onClick={() => go("Folder Sync")}>
                Review folder pairs
              </button>
            </>
          )}{" "}
          {t === "Automations" && (
            <>
              {num(
                "New rule delay in minutes",
                "defaultWait",
                0,
                10080,
                "Applies to all routes in a new recipe. Existing rules are unchanged.",
              )}
              <button onClick={() => go("Automations")}>
                Manage automations
              </button>
            </>
          )}{" "}
          {t === "Vault" && (
            <>
              <Row
                name="Lock new vaults after"
                hint="Restored vaults use five minutes. Existing vaults retain their timer."
              >
                <select
                  aria-label="New vault lock timer"
                  value={p.vaultTimeout}
                  onChange={(e) =>
                    pref({ vaultTimeout: Number(e.target.value) })
                  }
                >
                  {[1, 5, 15, 30, 60].map((n) => (
                    <option key={n} value={n}>
                      {n} min
                    </option>
                  ))}
                </select>
              </Row>
              <button
                onClick={() =>
                  task(
                    call("vault_action", { action: "lock", input: {} }).then(
                      () => toast("Vault locked"),
                    ),
                  )
                }
              >
                Lock all vaults
              </button>
              <button onClick={() => go("Vault")}>Open Vault</button>
            </>
          )}{" "}
          {t === "Search and Indexing" && (
            <>
              <Row
                name="Local folder"
                hint="Choose text extraction, search by meaning and image recognition separately when indexing. Model data stays on this PC."
              >
                <button onClick={() => go("Global Search")}>Open search</button>
              </Row>
              <Row
                name="Forget local index"
                hint="Clears indexed metadata, extracted text and vectors for all accounts on this PC. Originals stay intact."
              >
                <button
                  onClick={() =>
                    ask(
                      "Clear local index?",
                      "You will need to select the folder again to rebuild the index.",
                      () => call("local_index", { action: "clear" }),
                    )
                  }
                >
                  Clear index
                </button>
              </Row>
              <Row
                name="Saved search filters"
                hint="Removes saved Global Search filters from this PC."
              >
                <button
                  disabled={!p.savedQueries.length}
                  onClick={() =>
                    ask(
                      "Remove saved filters?",
                      "This clears your saved filters across accounts.",
                      async () => {
                        await pref({ savedQueries: [] });
                      },
                    )
                  }
                >
                  Clear saved filters
                </button>
              </Row>
            </>
          )}{" "}
          {t === "General" && (
            <>
              {toggle(
                "Notifications",
                "notifications",
                "Use Windows notifications when transfers finish.",
              )}
              {toggle(
                "Background transfers",
                "background",
                "Closing the main window keeps Rivlea in the system tray. Quit from the tray to exit.",
              )}
              {toggle(
                "Rivlea Spotlight",
                "spotlight",
                "Press Ctrl+Shift+Space from another app to search Drive and run commands.",
              )}
              {num(
                "Local workers",
                "workers",
                1,
                4,
                "Applies to tools and cloud copies after restarting Rivlea.",
              )}
              {toggle("Keep Quick Upload on top", "top")}
              {select("Default view", "view", ["List", "Compact", "Grid"])}
            </>
          )}
          {t === "Appearance" && (
            <>
              <div className="themeGrid">
                {themes.map((v, i) => (
                  <button
                    key={v}
                    data-theme={v}
                    className={p.theme === v ? "accentBorder" : ""}
                    onClick={() => pref({ theme: v, accent: "" })}
                  >
                    <i style={{ background: palette[i] }} />
                    {v.replace(/^Relay /, "Rivlea ")}
                    {p.theme === v && <Check size={13} />}
                  </button>
                ))}
              </div>
              <Row name="Accent color">
                <div className="row">
                  <input
                    type="color"
                    aria-label="Accent color"
                    value={p.accent || palette[themes.indexOf(p.theme)]}
                    onChange={(e) => pref({ accent: e.target.value })}
                  />
                  <button onClick={() => pref({ accent: "" })}>Reset</button>
                </div>
              </Row>
              {select("Interface density", "density", [
                "Compact",
                "Standard",
                "Relaxed",
              ])}
              {num("Font size (px)", "font", 12, 16)}
              {num("Sidebar width (px)", "sidebar", 190, 310)}
              {num("Thumbnail width (px)", "thumbnail", 115, 240)}
              {select("Motion", "motion", ["Off", "Subtle", "Full"])}
            </>
          )}
          {t === "Google Accounts" && <Accounts />}
          {t === "Uploads" && (
            <>
              {num("Concurrent uploads", "uploads", 1, 8)}
              {num(
                "Upload limit (KiB/s)",
                "bandwidth",
                0,
                1000000,
                "Set to 0 for unlimited bandwidth.",
              )}
              {num("Automatic retries", "retry", 0, 8)}
              {select("Duplicate queue entries", "duplicates", [
                "prevent",
                "allow",
              ])}
              <Row
                name="Screenshot filename prefix"
                hint="Rivlea adds a date and unique suffix."
              >
                <input
                  aria-label="Screenshot name"
                  className="w-36"
                  defaultValue={p.screenshot}
                  onBlur={(e) =>
                    pref({ screenshot: e.target.value.trim() || "Screenshot" })
                  }
                />
              </Row>
            </>
          )}
          {t === "Downloads" && (
            <>
              {num("Concurrent downloads", "downloads", 1, 8)}
              <Row name="Download folder" hint={folder || "Windows Downloads"}>
                <button onClick={() => task(pick("directory"))}>
                  <FolderOpen />
                  Choose
                </button>
              </Row>
              <p>
                Duplicates get a numbered filename. Folder archives are streamed
                to ZIP. Interrupted exports and ZIPs restart from the beginning.
              </p>
            </>
          )}
          {t === "Sharing" &&
            (active ? (
              <>
                <p>
                  Defaults for this Google account, including Explorer uploads.
                  Quick Share can override them for this session.
                </p>
                <Options defaults />
                <button
                  onClick={() => {
                    set({
                      access: local.access,
                      destination: local.destination,
                      copy: local.copy,
                    });
                    toast("Applied to Quick Share");
                  }}
                >
                  Apply defaults to Quick Share
                </button>
              </>
            ) : (
              <button onClick={() => modal("account")}>
                Connect Drive to set defaults
              </button>
            ))}
          {t === "Media Optimization" && (
            <>
              <Row
                name="Optimize before uploading"
                hint="Requires FFmpeg and ffprobe on your system PATH. Conversions use a separate temporary file."
              >
                <Toggle
                  label="Optimize"
                  on={m.enabled}
                  change={(enabled) => media({ enabled })}
                />
              </Row>
              <Row name="Convert still images">
                <select
                  value={m.image}
                  onChange={(e) => media({ image: e.target.value })}
                >
                  {["off", "webp", "jpeg", "png"].map((v) => (
                    <option key={v} value={v}>
                      {v.toUpperCase()}
                    </option>
                  ))}
                </select>
              </Row>
              <Row name="Convert video to MP4">
                <Toggle
                  label="MP4"
                  on={m.video}
                  change={(video) => media({ video })}
                />
              </Row>
              <Row name="Maximum width">
                <select
                  value={m.width}
                  onChange={(e) => media({ width: +e.target.value })}
                >
                  {[640, 1280, 1920, 2560, 3840].map((v) => (
                    <option key={v} value={v}>
                      {v}px
                    </option>
                  ))}
                </select>
              </Row>
              <Row name="Lossy quality" hint="Applies to JPEG, WebP and MP4.">
                <div className="row">
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={m.quality}
                    onChange={(e) => media({ quality: +e.target.value })}
                  />
                  {m.quality}
                </div>
              </Row>
              <Row name="Remove source metadata">
                <Toggle
                  label="Remove metadata"
                  on={m.strip}
                  change={(strip) => media({ strip })}
                />
              </Row>
              <button onClick={() => web("https://ffmpeg.org/download.html")}>
                Get FFmpeg <ArrowUpRight />
              </button>
            </>
          )}
          {t === "Keyboard Shortcuts" && (
            <>
              <p>Click a shortcut, then press the new combination.</p>
              {Object.entries({ ...bindings, "Quick Upload": p.hotkey }).map(
                ([n, k]) => (
                  <Row key={n} name={n}>
                    <button
                      onKeyDown={(e) => {
                        if (["Control", "Shift", "Alt", "Tab"].includes(e.key))
                          return;
                        e.preventDefault();
                        e.stopPropagation();
                        configure(n, keyName(e.nativeEvent));
                      }}
                    >
                      {p.keys[n] || k}
                    </button>
                  </Row>
                ),
              )}
              <button
                onClick={() => pref({ keys: {}, hotkey: "Ctrl+Shift+U" })}
              >
                Restore defaults
              </button>
            </>
          )}
          {t === "Windows Integration" && (
            <>
              {toggle(
                "Start Rivlea with Windows",
                "startup",
                "Start in the system tray.",
              )}
              {toggle("Minimize to tray", "minTray")}
              {toggle(
                "Explorer context menu",
                "explorer",
                "“Upload and share with Rivlea” immediately queues the selection using the active account’s sharing defaults. On Windows 11 check Show more options.",
              )}
            </>
          )}
          {t === "Storage and Cache" && (
            <>
              {num("Local cache limit (MB)", "cache", 0, 2048)}
              <Row
                name="Metadata and thumbnails"
                hint="Clear Drive thumbnails, listings and scan results. To remove indexed text, open Global Search."
              >
                <button
                  onClick={() =>
                    task(cmd("clearCache").then(() => toast("Cache cleared")))
                  }
                >
                  Clear cache
                </button>
              </Row>
              <Row
                name="Local history"
                hint="Clear transfers and sharing events for this account. Drive files stay intact."
              >
                <button
                  disabled={!active}
                  onClick={() =>
                    ask(
                      "Clear local history?",
                      "This removes the local records of completed and cancelled transfers, recent files and sharing changes.",
                      async () => {
                        await cmd("clearHistory");
                        saveLocal({ recent: [] });
                      },
                    )
                  }
                >
                  Clear history
                </button>
              </Row>
            </>
          )}
          {t === "Privacy and Security" && (
            <>
              <p>
                File transfers go directly to Google Drive. Refresh tokens and
                upload sessions are stored in Windows Credential Manager. Rivlea
                keeps file names, transfer paths, local collections and sharing
                history in SQLite under your Windows account. Shelves, search
                data, scan results and local task records also stay in the
                profile. Clear the local search index separately in Global
                Search.
              </p>
              <p>
                To stop future access, disconnect the account in Rivlea and
                remove the app from your Google Account.
              </p>
              <button
                onClick={() => web("https://myaccount.google.com/connections")}
              >
                Manage Google connections <ArrowUpRight />
              </button>
            </>
          )}
          {t === "Local tools" && <Tools />}
          {t === "Updates" && <Updates />}
          {t === "Feedback" && <Feedback />}
          {t === "About" && (
            <>
              <div className="row">
                <Mark />
                <h2>Rivlea</h2>
                <small>{version}</small>
              </div>
              <p>Windows x64 · Beta</p>
              <button onClick={() => set({ section: "Updates" })}>
                Updates
              </button>
              <button onClick={() => set({ section: "Feedback" })}>
                Feedback
              </button>
              <p>Upload. Organize. Share.</p>
              <button onClick={() => modal("help")}>Shortcuts and help</button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
