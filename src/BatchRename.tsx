import { AdvancedRules } from "./RenameRules";
import { useState } from "react";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { get, drive, modal, refresh, toast, set } from "./store";
import { initialRename, renamePlan, matchesOrder } from "./features";
import { Dialog, useBusy, Toggle } from "./ui";
export default function BatchRename() {
  const [{ files, account }] = useState(() => ({
    files: matchesOrder(get().files, get().selected),
    account: get().active,
  }));
  const [opts, edit] = useState(initialRename),
    [count, progress] = useState(0);
  const { result, changes, issue } = renamePlan(files, opts);
  const { busy, error, run } = useBusy();
  const textField = (
    key: "prefix" | "suffix" | "find" | "replacement",
    label: string,
    placeholder: string,
  ) => (
    <label>
      {label}
      <input
        disabled={busy}
        data-focus={key === "prefix" ? "true" : undefined}
        value={opts[key]}
        placeholder={placeholder}
        onChange={(e) => edit({ ...opts, [key]: e.target.value })}
      />
    </label>
  );
  async function submit() {
    if (issue || !changes.length || busy) return;
    let done = 0;
    const current = () =>
      get().active === account &&
      get().modal === "batchRename" &&
      get().selected.length === files.length &&
      files.every((f) => get().selected.some((v) => v.id === f.id));
    try {
      for (const { file, name } of changes) {
        if (!current())
          throw Error("Selection changed. Remaining items were skipped.");
        const original = await drive({ op: "get", file: file.id });
        if (original.name !== file.name || original.trashed)
          throw Error("A file changed in Drive. Refresh before trying again.");
        if (!current()) throw Error("Rename stopped.");
        await drive({ op: "rename", file: file.id, name });
        progress(++done);
      }
      if (current()) {
        set({ selected: [] });
        modal();
        toast("Renamed " + done + " items");
      }
    } catch (e) {
      const message = done + " of " + changes.length + " renamed. " + String(e);
      if (current()) throw Error(message);
      if (get().active === account) toast(message, true);
    } finally {
      refresh();
    }
  }
  return (
    <Dialog title={"Rename " + files.length + " items"}>
      <div className="stack batchRename">
        <div className="renameFields">
          {textField("find", "Find", "Text to replace")}
          {textField("replacement", "Replace with", "Leave empty to remove")}
          {textField("prefix", "Prefix", "Before the name")}
          {textField("suffix", "Suffix", "After the name")}
        </div>
        <div className="row between">
          <div className="row">
            <Toggle
              on={opts.number}
              label="Add numbering"
              change={(v) => {
                if (!busy) edit({ ...opts, number: v });
              }}
            />
            Add numbering
          </div>
          {opts.number && (
            <label className="row">
              Start at{" "}
              <input
                disabled={busy}
                type="number"
                min="0"
                max="999999"
                value={opts.start}
                onChange={(e) =>
                  edit({ ...opts, start: e.target.valueAsNumber || 0 })
                }
              />
            </label>
          )}
        </div>
        <AdvancedRules opts={opts} edit={edit} />
        <div className="row between">
          <b>Preview</b>
          <small>{changes.length} changes</small>
        </div>
        <div className="renamePreview scroll">
          {result.map(({ file, name, changed, invalid }) => (
            <div key={file.id}>
              <span title={file.name}>{file.name}</span>
              <ArrowRight size={13} />
              <span
                title={name}
                className={invalid ? "error" : changed ? "violet" : "muted"}
              >
                {name || "Empty name"}
              </span>
            </div>
          ))}
        </div>
        <p>
          File extensions stay intact. Changes apply in list order to the
          selected items in Google Drive.
        </p>
        {(issue || error) && (
          <p className="error" role="alert">
            {error || issue}
          </p>
        )}
        {count > 0 && !busy ? (
          <button type="button" onClick={() => modal()}>
            Close and review changes
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void run(submit)}
            className="primary"
            disabled={busy || !!issue || !changes.length}
          >
            {busy ? (
              <>
                <LoaderCircle className="spin" />
                {count} of {changes.length} renamed
              </>
            ) : (
              "Rename " + changes.length + " in Drive"
            )}
          </button>
        )}
      </div>
    </Dialog>
  );
}
