import { useState } from "react";
import {
  Folder,
  Upload,
  FolderClosed,
  ChevronDown,
  Lock,
  Link2,
  Users,
  PanelsTopLeft,
  PictureInPicture2,
  Clipboard,
  Pin,
  Ellipsis,
  ArrowUpRight,
} from "lucide-react";
import {
  cmd,
  go,
  modal,
  task,
  pick,
  set,
  get,
  useApp,
  requireUser,
  floating,
  saveLocal,
  pref,
  toast,
  type Access,
  type Role,
  type Entry,
  root,
} from "./store";
import { FolderArt, DriveLogo } from "./Art";
import { IconButton, Toggle } from "./ui";
import { Recent } from "./Transfers";
export const roles = {
  private: "Private",
  reader: "Viewer",
  commenter: "Commenter",
  writer: "Editor",
};
export const label = (a: Access) =>
  a.role === "private"
    ? "Private"
    : a.emails.length
      ? "Specific people"
      : "Anyone · " + roles[a.role];
export function AccessForm({
  value,
  change,
  existing = false,
}: {
  value: Access;
  change: (a: Access) => void;
  existing?: boolean;
}) {
  const [addresses, write] = useState(value.emails.join(", "));
  const scope =
    value.role === "private"
      ? "private"
      : value.emails.length
        ? "people"
        : "anyone";
  return (
    <div className="stack">
      <div className="row">
        <select
          aria-label="Access"
          value={scope}
          className="flex-1"
          onChange={(e) =>
            change({
              role: e.target.value === "private" ? "private" : "reader",
              emails:
                e.target.value === "people"
                  ? addresses.split(",").map((v) => v.trim())
                  : [],
            })
          }
        >
          {!existing && <option value="private">Private</option>}
          <option value="anyone">Anyone with the link</option>
          <option value="people">Specific people</option>
        </select>
        {scope !== "private" && (
          <select
            aria-label="Role"
            value={value.role}
            onChange={(e) => change({ ...value, role: e.target.value as Role })}
          >
            {(["reader", "commenter", "writer"] as const).map((k) => (
              <option key={k} value={k}>
                {roles[k]}
              </option>
            ))}
          </select>
        )}
      </div>
      {scope === "people" && (
        <input
          type="email"
          multiple
          required
          placeholder="Email addresses, separated by commas"
          value={addresses}
          onChange={(e) => {
            write(e.target.value);
            change({
              ...value,
              emails: e.target.value.split(",").map((v) => v.trim()),
            });
          }}
        />
      )}
      <p>
        {scope === "people"
          ? "Recipients can access the link. No invitation email is sent."
          : scope === "private"
            ? "Adds no new permissions. Access inherited from the destination still applies."
            : value.role === "writer"
              ? "Anyone with this link can change the content."
              : "Anyone with this link can " +
                (value.role === "reader" ? "view" : "comment on") +
                " supported files."}
      </p>
    </div>
  );
}
export function Options({ defaults = false }: { defaults?: boolean }) {
  const s = useApp();
  const { access, copy, destination } = defaults ? s.local : s;
  return (
    <div className="options">
      <button
        className="setting"
        onClick={() => {
          if (requireUser()) modal("destination");
        }}
      >
        <span>Destination</span>
        <b>
          <FolderClosed size={16} className="violet" />
          <span className="truncate" title={destination.name}>
            {destination.name}
          </span>
          <ChevronDown size={14} />
        </b>
      </button>
      <button className="setting" onClick={() => modal("share")}>
        <span>Link access</span>
        <b>
          {access.role === "private" ? (
            <Lock size={15} />
          ) : access.emails.length ? (
            <Users size={15} />
          ) : (
            <Link2 size={15} />
          )}
          <span className="truncate" title={label(access)}>
            {label(access)}
          </span>
          <ChevronDown size={14} />
        </b>
      </button>
      <div className="row between autolink">
        <div className="row">
          <Link2 size={17} />
          <span>Auto-copy link</span>
        </div>
        <Toggle
          label="Automatically copy links"
          on={copy}
          change={(v) => (defaults ? saveLocal({ copy: v }) : set({ copy: v }))}
        />
      </div>
    </div>
  );
}
export default function Quick() {
  const { active, settings, dragging, accounts, local, destination } = useApp();
  const current = accounts.find((a) => a.id === active);
  return (
    <div className={"workspace quick scroll " + (floating ? "floating" : "")}>
      {!floating ? (
        <div className="row between pagehead">
          <h1>Quick Share</h1>
          <div className="row">
            <button
              className="subtle shelfShortcut"
              title="Open Drop Shelf"
              aria-label="Drop Shelf"
              onClick={() => go("Drop Shelf")}
            >
              <PanelsTopLeft />
              <span>Drop Shelf</span>
            </button>
            <button
              className="subtle popout"
              aria-label="Floating window"
              onClick={() => task(cmd("quick"))}
              title={"Open floating uploader · " + settings.hotkey}
            >
              <PictureInPicture2 size={16} />
              <span>Floating window</span>
              <kbd>{settings.hotkey}</kbd>
            </button>
          </div>
        </div>
      ) : (
        <div className="row between">
          <button
            className="subtle quickUser min-w-0"
            onClick={() => modal("account")}
          >
            <DriveLogo size={16} />
            <span className="truncate">
              {current?.email || "Connect Google Drive"}
            </span>
          </button>
          <button className="subtle" onClick={() => go("Drop Shelf")}>
            <PanelsTopLeft /> Shelf
          </button>
          <IconButton
            icon={Pin}
            title="Always on top"
            active={settings.top}
            click={() => pref({ top: !settings.top })}
          />
        </div>
      )}
      <div
        className={"dropzone " + (dragging ? "over" : "")}
        onDragOver={(e) => e.preventDefault()}
      >
        <FolderArt />
        <div className="dropContent">
          <h2>
            {dragging ? "Release to upload" : "Drop files or folders here"}
          </h2>
          <button
            className="paste"
            onClick={() => task(pick("paste"))}
            title="Paste files or a screenshot"
          >
            <Clipboard size={14} /> Paste from clipboard <kbd>Ctrl</kbd>
            <kbd>V</kbd>
          </button>
          <div className="row choose">
            <button className="primary" onClick={() => task(pick())}>
              <Upload />
              Browse files
            </button>
            <button onClick={() => task(pick("folder"))}>
              <Folder />
              Select folder
            </button>
          </div>
        </div>
      </div>
      {!current && !floating && (
        <button className="primary" onClick={() => modal("account")}>
          Connect Google Drive
        </button>
      )}
      <Options />
      {!floating && local.pins.length > 0 && (
        <div className="pinTargets">
          <span>
            <Pin size={14} />
            Upload to
          </span>
          {[root, ...local.pins.map((t) => t.at(-1)!)].map((item) => (
            <button
              key={item.id}
              title={item.name}
              aria-pressed={destination.id === item.id}
              onClick={() => set({ destination: item })}
            >
              <FolderClosed />
              <span className="truncate">{item.name}</span>
            </button>
          ))}
        </div>
      )}
      <Recent compact={floating} />
      {floating && !current && (
        <button onClick={() => modal("account")} className="primary">
          Connect Google Drive
        </button>
      )}
    </div>
  );
}
