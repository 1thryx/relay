import { useState } from "react";
import { Pin, Plus, Pencil, FolderMinus, Check, X } from "lucide-react";
import { task, call, ask } from "./store";
import { IconButton } from "./ui";
import type { Desk } from "./workspace";
export function Shelves({ s }: { s: Desk }) {
  const [mode, edit] = useState(""),
    [name, type] = useState("");
  const cur = s.shelves?.find((a) => a.id === s.current);
  if (!cur) return null;
  const change = async (action: string, id = cur.id) => {
    await call("shelves", { action, id, name });
    edit("");
    type("");
  };
  if (mode)
    return (
      <form
        className="row shelfChoice"
        onSubmit={(e) => {
          e.preventDefault();
          task(change(mode));
        }}
      >
        <input
          autoFocus
          aria-label="Shelf name"
          placeholder="Name this shelf"
          maxLength={48}
          value={name}
          onChange={(e) => type(e.target.value)}
        />
        <button className="primary" disabled={!name.trim()}>
          <Check />
          {mode === "create" ? "Create" : "Save"}
        </button>
        <IconButton icon={X} title="Cancel" click={() => edit("")} />
      </form>
    );
  return (
    <div className="row shelfChoice">
      <select
        aria-label="Current shelf"
        value={cur.id}
        onChange={(e) => task(change("select", e.target.value))}
      >
        {s.shelves?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.pinned ? "Pinned · " : ""}
            {a.name} ({a.count})
          </option>
        ))}
      </select>
      <IconButton
        icon={Plus}
        title="Create shelf"
        click={() => {
          type("");
          edit("create");
        }}
      />
      <IconButton
        icon={Pencil}
        title="Rename shelf"
        click={() => {
          type(cur.name);
          edit("rename");
        }}
      />
      <IconButton
        icon={Pin}
        title={cur.pinned ? "Unpin shelf" : "Pin shelf"}
        active={!!cur.pinned}
        click={() => task(change("pin"))}
      />
      {cur.id !== "main" && (
        <IconButton
          icon={FolderMinus}
          title="Delete shelf"
          click={() =>
            ask(
              "Delete " + cur.name + "?",
              "Removes this shelf and its references. All original files stay in place.",
              () => change("delete"),
            )
          }
        />
      )}
    </div>
  );
}
