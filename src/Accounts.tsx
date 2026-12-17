import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  FileJson,
  LogOut,
  ShieldCheck,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import {
  account,
  ask,
  web,
  modal,
  useApp,
  native,
  call,
  reload,
  toast,
} from "./store";
import { IconButton, useBusy } from "./ui";
import { DriveLogo, Google } from "./Art";
export function Accounts() {
  const { accounts, active, configured } = useApp();
  const [full, broad] = useState(false);
  type Download = { project: string; fingerprint: string };
  const [recent, found] = useState<Download | null>(null);
  async function detect() {
    found(await call<Download | null>("recent_client", { fingerprint: null }));
  }
  useEffect(() => {
    if (configured || !native) return;
    const search = () => void detect().catch(() => found(null));
    search();
    window.addEventListener("focus", search);
    return () => window.removeEventListener("focus", search);
  }, [configured]);
  async function useDownloaded() {
    if (!recent) return;
    const result = await call<{ installed: boolean } | null>("recent_client", {
      fingerprint: recent.fingerprint,
    });
    await reload();
    if (!result?.installed)
      throw Error("Verify the configured credentials before signing in.");
    await account("connect", "", false);
  }
  const { busy, error, run } = useBusy();
  return (
    <div className="stack accounts">
      {accounts.map((a) => (
        <div className="row accountRow" key={a.id}>
          <button
            disabled={busy}
            className="subtle grow justify-start"
            onClick={() => run(() => account("switch", a.id))}
          >
            <DriveLogo />
            <span className="left flex-1 truncate">
              {a.email || a.name}
              <small>{a.full ? "Full Drive" : "Relay files only"}</small>
            </span>
            {a.id === active && <Check size={16} />}
          </button>
          <IconButton
            icon={LogOut}
            title="Disconnect"
            click={() =>
              ask(
                "Disconnect account?",
                "Relay will remove the local credential and cached previews. Drive files and local history stay in place. Revoke access separately in your Google Account.",
                () => account("disconnect", a.id),
              )
            }
          />
        </div>
      ))}
      {!configured && recent ? (
        <>
          <div className="group stack">
            <div className="row success">
              <FileJson size={18} />
              Desktop client found in Downloads
            </div>
            <h3>{recent.project}</h3>
            <p>
              Check that this is your Google Cloud project. Relay will store
              this client on your PC and open Google to connect only files
              created or opened through Relay.
            </p>
          </div>
          <button
            disabled={busy}
            className="primary"
            onClick={() => run(useDownloaded)}
          >
            {busy ? <LoaderCircle className="spin" /> : <Google />}
            {busy ? "Finish in your browser…" : "Use this client and sign in"}
          </button>
        </>
      ) : !configured ? (
        <>
          <p>
            One-time setup. Download a Desktop app JSON from Google Cloud, then
            come back here. Relay checks Downloads for a recent client.
          </p>
          <div className="steps">
            <button
              onClick={() =>
                web("https://console.cloud.google.com/projectcreate")
              }
            >
              <span>1</span>
              <div>
                Create or select a Google Cloud project
                <small>
                  Choose a project for Relay. No billing setup is needed.
                </small>
              </div>
              <ArrowUpRight />
            </button>
            <button
              onClick={() =>
                web(
                  "https://console.cloud.google.com/apis/library/drive.googleapis.com",
                )
              }
            >
              <span>2</span>
              <div>
                Enable the Google Drive API
                <small>Check the project name before enabling it.</small>
              </div>
              <ArrowUpRight />
            </button>
            <button
              onClick={() =>
                web("https://console.cloud.google.com/auth/overview")
              }
            >
              <span>3</span>
              <div>
                Set up Google Auth Platform
                <small>
                  For personal Gmail, pick External and add your email in
                  Audience → Test users.
                </small>
              </div>
              <ArrowUpRight />
            </button>
            <button
              onClick={() =>
                web("https://console.cloud.google.com/auth/clients")
              }
            >
              <span>4</span>
              <div>
                Create a Desktop app client
                <small>Choose Desktop app, then download the JSON.</small>
              </div>
              <ArrowUpRight />
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="row success">
            <ShieldCheck size={16} />
            Desktop credentials configured
          </div>
          <button
            className={"accessChoice " + (!full ? "on" : "")}
            onClick={() => broad(false)}
          >
            Relay files only
            <small>
              Access files created by or explicitly authorized for Relay.
            </small>
          </button>
          <button
            className={"accessChoice " + (full ? "on" : "")}
            onClick={() => broad(true)}
          >
            Full Google Drive
            <small>
              View, edit, share and delete existing files throughout Drive.
              Choose this to manage your library.
            </small>
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(() => account("connect", "", full))}
          >
            {busy ? <LoaderCircle className="spin" /> : <Google />}
            {busy ? "Finish in your browser…" : "Continue with Google"}
          </button>
        </>
      )}
      {!configured && native && (
        <button
          className="subtle"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const pick = await call<Download | null>("recent_client", {
                fingerprint: null,
              });
              found(pick);
              if (!pick)
                toast(
                  "No recent desktop JSON found. Choose the file manually.",
                );
            })
          }
        >
          <RefreshCw />
          Check Downloads again
        </button>
      )}
      {native ? (
        <button
          className={configured || recent ? "subtle" : "primary"}
          disabled={busy}
          onClick={() => run(() => account("import"))}
        >
          <FileJson />{" "}
          {configured
            ? "Replace credentials"
            : recent
              ? "Choose a different JSON"
              : "Choose desktop JSON"}
        </button>
      ) : (
        <p className="banner">
          Launch Relay on Windows to import your credentials and sign in.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <small className="row">
        <ShieldCheck size={15} />
        Credentials stay in Windows Credential Manager.
      </small>
    </div>
  );
}
