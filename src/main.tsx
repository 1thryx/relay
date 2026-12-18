import { RecordingStatus } from "./Recorder";
import { lazy, Suspense, useEffect, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig, motion } from "motion/react";
import { Upload, X } from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import "./workbench.css";
import {
  useApp,
  task,
  drive,
  set,
  cmd,
  init,
  floating,
  refresh,
  type Quota,
  problem,
  get,
} from "./store";
import { shortcuts } from "./shortcuts";
import { Titlebar, Sidebar } from "./Layout";
import { Waiting, Notice } from "./ui";
import Quick from "./Quick";
import Activity, { useWork } from "./Activity";
import "./workspace.css";
import "./next.css";
import "./release.css";
import { Guard, incident, useUpdateChecks } from "./Release";
import { Welcome } from "./Welcome";
const Vault = lazy(() => import("./Vault"));
const Capture = lazy(() => import("./Capture"));
const Sync = lazy(() => import("./Sync"));
const GlobalSearch = lazy(() => import("./GlobalSearch"));
const Shelf = lazy(() => import("./Shelf")),
  Automations = lazy(() => import("./Automations")),
  Storage = lazy(() => import("./Storage")),
  CloudBridge = lazy(() => import("./CloudBridge"));
const Dialogs = lazy(() => import("./Dialogs")),
  Browser = lazy(() => import("./Browser")),
  Settings = lazy(() => import("./Settings")),
  Transfers = lazy(() => import("./Transfers"));
function App() {
  useWork();
  useUpdateChecks();
  const {
    ready,
    settings: p,
    warning,
    page,
    active,
    revision,
    dragging,
    modal,
  } = useApp();
  useEffect(() => {
    task(
      init().catch((e) => {
        incident("startup");
        set({
          ready: true,
          warning: "Startup failed. Close Rivlea and try again.",
        });
        throw e;
      }),
    );
    window.addEventListener("keydown", shortcuts);
    window.addEventListener("online", refresh);
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && get().active) refresh();
    }, 180000);
    return () => {
      window.removeEventListener("keydown", shortcuts);
      clearInterval(id);
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(
      () =>
        task(
          drive<{ storageQuota: Quota }>({ op: "about" }).then((r) => {
            if (active === get().active) {
              const q = r.storageQuota;
              set({ quota: q });
              if (
                !floating &&
                q.limit &&
                +q.limit > 0 &&
                +q.usage / +q.limit >= 0.9 &&
                !sessionStorage.getItem("quota:" + active)
              ) {
                sessionStorage.setItem("quota:" + active, "1");
                problem(
                  "Google storage is over 90% full. Open Storage to review your largest files.",
                );
              }
            }
          }),
        ),
      500,
    );
    return () => clearTimeout(timer);
  }, [active, revision]);
  const welcome =
    ready && !floating && !active && !p.skipWelcome && page === "Quick Share";
  const reduced =
    p.motion === "Off" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const theme =
    p.theme === "System"
      ? matchMedia("(prefers-color-scheme:light)").matches
        ? "Relay Light"
        : "Relay Dark"
      : p.theme;
  const style = {
    "--side": (p.collapsed ? 66 : p.sidebar) + "px",
    "--panel": p.inspector + "px",
    "--thumb": p.thumbnail + "px",
    "--font": p.font + "px",
    ...(p.accent ? { "--accent": p.accent } : {}),
  } as CSSProperties;
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"}>
      <div
        className={"app " + (floating ? "floatApp" : welcome ? "firstRun" : "")}
        data-theme={theme}
        data-density={p.density}
        data-motion={p.motion}
        style={style}
      >
        <Titlebar />
        <RecordingStatus />
        <div className="shell">
          {!floating && !welcome && <Sidebar />}
          <main>
            {warning && (
              <button
                className="banner"
                onClick={() => {
                  set({ warning: "" });
                  task(cmd("clearWarning"));
                }}
              >
                {warning}
                <X />
              </button>
            )}
            <Suspense fallback={<Waiting />}>
              <motion.div
                className="page"
                key={page}
                initial={{ opacity: reduced ? 1 : 0.55, y: reduced ? 0 : 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: p.motion === "Full" ? 0.23 : 0.13 }}
              >
                {!ready ? (
                  <Waiting />
                ) : welcome ? (
                  <Welcome />
                ) : page === "Drop Shelf" || page === "File Tools" ? (
                  <Shelf key={active} />
                ) : page === "Vault" ? (
                  <Vault key={active} />
                ) : page === "Capture" ? (
                  <Capture />
                ) : page === "Folder Sync" ? (
                  <Sync key={active} />
                ) : page === "Global Search" ? (
                  <GlobalSearch key={active} />
                ) : page === "Activity" ? (
                  <Activity />
                ) : page === "Automations" ? (
                  <Automations key={active} />
                ) : page === "Storage" ? (
                  <Storage key={active} />
                ) : page === "Cloud Bridge" ? (
                  <CloudBridge />
                ) : floating || page === "Quick Share" ? (
                  <Quick key={active} />
                ) : page === "Settings" ? (
                  <Settings />
                ) : page === "Uploads" ? (
                  <Transfers key={active} />
                ) : (
                  <Browser key={active} />
                )}
              </motion.div>
            </Suspense>
          </main>
        </div>
        {modal && (
          <Suspense fallback={null}>
            <Dialogs key={modal} />
          </Suspense>
        )}
        {dragging && page !== "Vault" && page !== "Quick Share" && (
          <div className="veil drag">
            <Upload size={44} />
            {[
              "Drop Shelf",
              "File Tools",
              "Storage",
              "Automations",
              "Cloud Bridge",
              "Activity",
              "Global Search",
              "Folder Sync",
              "Capture",
            ].includes(page)
              ? "Drop to collect"
              : "Drop to upload"}
          </div>
        )}
        <Notice />
      </div>
    </MotionConfig>
  );
}
window.addEventListener("unhandledrejection", (e) => {
  incident("promise");
  problem(e.reason);
});
window.addEventListener("error", () => incident("script"));
createRoot(document.getElementById("root")!).render(
  <Guard>
    <App />
  </Guard>,
);
