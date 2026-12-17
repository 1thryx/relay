import { useState } from "react";
import { useApp, task, ask, pref, cmd, toast, call } from "./store";
import { exported, imported } from "./preferencesModel";
export function Portable() {
  const p = useApp((s) => s.settings),
    [raw, write] = useState("");
  return (
    <div className="stack">
      <p>
        Copy your appearance, navigation and transfer limits to another
        computer. Account data, paths, shortcuts, search terms and sharing
        defaults stay here.
      </p>
      <button
        onClick={() =>
          task(
            cmd("copy", exported(p)).then(() =>
              toast("Preferences copied as JSON"),
            ),
          )
        }
      >
        Copy preferences
      </button>
      <textarea
        aria-label="Preferences JSON"
        placeholder="Paste a settings backup"
        rows={5}
        maxLength={12000}
        value={raw}
        onChange={(e) => write(e.target.value)}
      />
      <button
        disabled={!raw.trim()}
        onClick={() =>
          task(
            (async () => {
              const patch = imported(raw);
              ask(
                "Apply these preferences?",
                Object.keys(patch).join(", "),
                async () => {
                  await call("preferences", { local: false, patch });
                  write("");
                  toast("Preferences saved");
                },
              );
            })(),
          )
        }
      >
        Review preferences
      </button>
    </div>
  );
}
