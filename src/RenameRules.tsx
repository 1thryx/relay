import { useState } from "react";
import { initialRename, renamePlan, type RenameOptions } from "./features";
import { useApp, pref, ask, task, call, toast, type FileItem } from "./store";
import type { Desk } from "./workspace";
import { ArrowRight } from "lucide-react";
export function AdvancedRules({
  opts,
  edit,
}: {
  opts: RenameOptions;
  edit: (v: RenameOptions) => void;
}) {
  const [title, type] = useState("");
  const presets = useApp((s) => s.settings.renamePresets);
  return (
    <details>
      <summary>Templates, casing and presets</summary>
      <div className="renameFields">
        <label>
          Template
          <input
            value={opts.template}
            placeholder="{original_name}"
            onChange={(e) => edit({ ...opts, template: e.target.value })}
          />
        </label>
        <label>
          Letter case
          <select
            value={opts.casing}
            onChange={(e) => edit({ ...opts, casing: e.target.value })}
          >
            {["Original", "Uppercase", "Lowercase", "Title case"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Spaces
          <select
            value={opts.spaces}
            onChange={(e) => edit({ ...opts, spaces: e.target.value })}
          >
            {["Keep", "Remove", "Hyphens", "Underscores"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Number width
          <input
            type="number"
            min="1"
            max="10"
            value={opts.width}
            onChange={(e) => edit({ ...opts, width: +e.target.value })}
          />
        </label>
        <label>
          Preset name
          <input
            value={title}
            maxLength={40}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={!title.trim()}
          onClick={() => {
            pref({
              renamePresets: [
                { title: title.trim(), opts },
                ...presets.filter((x) => x.title !== title.trim()),
              ].slice(0, 25),
            });
            type("");
          }}
        >
          Save preset
        </button>
      </div>
      <small>
        {
          "Templates use {original_name}, {date}, {year}, {month}, {day}, {number} and {time}."
        }
      </small>
      <div className="row flex-wrap">
        {presets.map((p) => (
          <button type="button" key={p.title} onClick={() => edit(p.opts)}>
            {p.title}
          </button>
        ))}
      </div>
    </details>
  );
}
export function LocalRename({ s }: { s: Desk }) {
  const [opts, edit] = useState(initialRename);
  const files = s.items.map(
    (i) => ({ id: i.path, name: i.name, mimeType: "local" }) as FileItem,
  );
  const { issue, result, changes } = renamePlan(files, opts);
  const [busy, run] = useState(false);
  async function apply(undo: boolean) {
    run(true);
    try {
      const r = await call<{ count: number }>("rename_local", {
        id: s.current,
        undo,
        edits: undo
          ? []
          : changes.map((x) => ({
              path: x.file.id,
              stamp: s.items.find((i) => i.path === x.file.id)!.stamp,
              name: x.name,
            })),
      });
      toast(r.count + " files renamed");
      edit(initialRename);
    } finally {
      run(false);
    }
  }
  return (
    <details className="localRename">
      <summary>Bulk rename on this PC</summary>
      <div className="stack">
        <div className="renameFields">
          {(["find", "replacement", "prefix", "suffix"] as const).map((k) => (
            <label key={k}>
              {k[0].toUpperCase() + k.slice(1)}
              <input
                value={opts[k]}
                onChange={(e) => edit({ ...opts, [k]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Start at
            <input
              type="number"
              min="0"
              value={opts.start}
              onChange={(e) => edit({ ...opts, start: +e.target.value })}
            />
          </label>
          <label className="row">
            <input
              type="checkbox"
              checked={opts.number}
              onChange={(e) => edit({ ...opts, number: e.target.checked })}
            />
            Add numbering
          </label>
        </div>
        <AdvancedRules opts={opts} edit={edit} />
        <div className="renamePreview scroll">
          {result.map((r) => (
            <div key={r.file.id} title={r.file.id}>
              <span>{r.file.name}</span>
              <ArrowRight size={14} />
              <span className={r.invalid ? "error" : "violet"}>{r.name}</span>
            </div>
          ))}
        </div>
        {issue && <p className="error">{issue}</p>}
        <div className="row flex-wrap">
          <button
            className="primary"
            disabled={
              busy ||
              !!issue ||
              !changes.length ||
              s.items.some((i) => i.folder || i.missing)
            }
            onClick={() =>
              ask(
                "Rename " + changes.length + " local files?",
                "Changes the originals in their current folders. Extensions stay intact. Other shelves may need refreshing.",
                () => apply(false),
              )
            }
          >
            Rename {changes.length} files
          </button>
          {!!s.undo && (
            <button
              disabled={busy}
              onClick={() =>
                ask(
                  "Undo the last batch?",
                  "Only unchanged files still on this shelf can be restored.",
                  () => apply(true),
                )
              }
            >
              Undo last {s.undo}
            </button>
          )}
        </div>
        <small>
          Choose regular files only. Undo checks content and skips overwrites.
        </small>
      </div>
    </details>
  );
}
