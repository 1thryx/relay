import {
  PanelLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  Minus,
  Square,
  X,
  Settings2,
  Settings,
  House,
  HardDrive,
  ArrowUpFromLine,
  Link2,
  Clock3,
  Star,
  Layers3,
  Trash2,
  ChevronsUpDown,
  Cloud,
  CloudOff,
  Zap,
  CircleHelp,
  FolderOpen,
  PanelTop,
  Download,
  Keyboard,
  ArrowUpRight,
  LayoutGrid,
  Layers2,
  WandSparkles,
  Workflow,
  ChartPie,
  CloudCog,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  useApp,
  set,
  get,
  upFolder,
  pref,
  pages,
  go,
  modal,
  cmd,
  task,
  native,
  floating,
  running,
  bytes,
  type Page,
} from "./store";
import { IconButton, Resize } from "./ui";
import { Mark, DriveLogo, Google } from "./Art";
export const icons = [
  House,
  HardDrive,
  Zap,
  ArrowUpFromLine,
  Link2,
  Clock3,
  Star,
  Layers3,
  Trash2,
  Layers2,
  WandSparkles,
  Workflow,
  ChartPie,
  CloudCog,
  Settings,
];
export function Titlebar() {
  const { settings, back, forward, page, trail, search } = useApp();
  const inFolder = page === "My Drive" && (trail.length > 1 || !!search);
  const win = native ? getCurrentWindow() : null;
  function navigate(prev: boolean) {
    const list = prev ? back : forward;
    const next = list.at(-1);
    if (!next) return;
    set(
      prev
        ? { back: list.slice(0, -1), forward: [...forward, page] }
        : { forward: list.slice(0, -1), back: [...back, page] },
    );
    go(next, "", false);
  }
  return (
    <header data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <Mark />
        <span data-tauri-drag-region>
          {floating
            ? page === "Drop Shelf"
              ? "Drop Shelf"
              : "Quick Upload"
            : "Relay"}
        </span>
        {!floating && (
          <IconButton
            title="Toggle sidebar"
            icon={PanelLeft}
            click={() => pref({ collapsed: !settings.collapsed })}
          />
        )}
      </div>
      {!floating && (
        <>
          <div className="row tight" data-tauri-drag-region>
            <IconButton
              title={inFolder ? "Parent folder" : "Back"}
              disabled={!back.length && !inFolder}
              icon={ChevronLeft}
              click={() => (inFolder ? upFolder() : navigate(true))}
            />
            <IconButton
              title="Forward"
              disabled={!forward.length}
              icon={ChevronRight}
              click={() => navigate(false)}
            />
          </div>
          <button
            className="searchbar"
            title="Search files or run a command"
            onClick={() => modal("palette")}
          >
            <Search size={15} />
            <span className="truncate">Search files or run a command</span>
            <kbd>Ctrl K</kbd>
          </button>
        </>
      )}
      <div className="window-actions row tight" data-tauri-drag-region>
        {floating ? (
          <IconButton
            icon={ArrowUpRight}
            title="Show Relay"
            click={() => task(cmd("main"))}
          />
        ) : (
          <IconButton
            icon={CircleHelp}
            title="Help and shortcuts"
            click={() => modal("help")}
          />
        )}
        {native && (
          <>
            <button title="Minimize" onClick={() => task(win!.minimize())}>
              <Minus size={15} />
            </button>
            {!floating && (
              <button
                title="Maximize or restore"
                onClick={() => task(win!.toggleMaximize())}
              >
                <Square size={12} />
              </button>
            )}
            <button
              className="close"
              title="Close"
              onClick={() => task(win!.close())}
            >
              <X size={16} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
export function Sidebar() {
  const { page, settings, accounts, active, quota, transfers } = useApp();
  const account = accounts.find((a) => a.id === active),
    q = quota || account?.quota;
  const count = transfers.filter(running).length;
  function item(name: Page) {
    const I = icons[pages.indexOf(name)];
    return (
      <button
        key={name}
        className={page === name ? "chosen" : ""}
        aria-current={page === name ? "page" : undefined}
        title={name}
        onClick={() => {
          if (name === "Uploads") set({ mode: "Uploads" });
          go(name);
        }}
      >
        <I size={17} />
        <span>{name}</span>
        {name === "Uploads" && count > 0 && <small>{count}</small>}
      </button>
    );
  }
  return (
    <aside className={"side " + (settings.collapsed ? "collapsed" : "")}>
      <button
        className="account"
        title={account?.email || "Connect Google Drive"}
        onClick={() => modal("account")}
      >
        <div className="driveLogo">
          <DriveLogo size={22} />
        </div>
        <span className="flex-1 min-w-0">
          <b className="truncate">{account?.name || "Google Drive"}</b>
          <small className="truncate">
            {account?.email || "Not connected"}
          </small>
        </span>
        <ChevronsUpDown size={15} />
      </button>
      <nav>
        {pages.slice(0, 2).map(item)}
        <hr />
        {pages.slice(2, 5).map(item)}
        <hr />
        {pages.slice(9, 14).map(item)}
        <hr />
        {pages.slice(5, 9).map(item)}
      </nav>
      <div className="bottom">
        <div className="storage">
          {account && q ? (
            <>
              <div className="row">
                <Cloud size={16} />
                <button className="quotaLink" onClick={() => go("Storage")}>
                  Storage
                </button>
                {q.limit && +q.limit > 0 && (
                  <small className="usageRate">
                    {+q.usage > 0 && +q.usage / +q.limit < 0.01
                      ? "<1"
                      : Math.round((100 * +q.usage) / +q.limit)}
                    % used
                  </small>
                )}
              </div>
              {q.limit && (
                <progress
                  aria-label="Google storage used"
                  max={+q.limit}
                  value={+q.usage}
                />
              )}
              <p>
                {bytes(q.usage)} used{q.limit ? " of " + bytes(q.limit) : ""}
              </p>
              {q.limit && (
                <p className="available">
                  {bytes(Math.max(0, +q.limit - +q.usage))} available
                </p>
              )}
            </>
          ) : (
            <>
              <div className="row">
                <Cloud size={17} />
                Drive storage
              </div>
              <p>Connect Google Drive to see your available space.</p>
              <button onClick={() => modal("account")}>
                <Google />
                Connect Drive
              </button>
            </>
          )}
        </div>
        <hr />
        {item("Settings")}
      </div>
      {!settings.collapsed && <Resize side="sidebar" />}
    </aside>
  );
}
