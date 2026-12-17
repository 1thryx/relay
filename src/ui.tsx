import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentType,
} from "react";
import {
  X,
  File,
  FileText,
  Folder,
  Image,
  Music,
  Film,
  Archive,
  Sheet,
  Code2,
  FileSliders,
  Link2,
} from "lucide-react";
import {
  defaults,
  type FileItem,
  modal,
  pref,
  get,
  set,
  isFolder,
  useApp,
} from "./store";
export type Icon = ComponentType<{ size?: number; className?: string }>;
export function IconButton({
  icon: I,
  title,
  click,
  active = false,
  disabled = false,
}: {
  icon: Icon;
  title: string;
  click: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={"icon " + (active ? "active" : "")}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        click();
      }}
    >
      <I size={16} />
    </button>
  );
}
export function Toggle({
  on,
  change,
  label,
}: {
  on: boolean;
  change: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="toggle"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => change(!on)}
    >
      <i />
    </button>
  );
}
export function Empty({
  icon: I,
  title,
  desc,
  children,
}: {
  icon: Icon;
  title: string;
  desc: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <I size={29} />
      <strong>{title}</strong>
      <p>{desc}</p>
      {children}
    </div>
  );
}
export function Dialog({
  title,
  children,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement;
    const el = document.querySelector<HTMLElement>(".dialog");
    (el?.querySelector<HTMLElement>("[data-focus]") || el)?.focus();
    function trap(e: KeyboardEvent) {
      if (e.key !== "Tab" || !el) return;
      const nodes = Array.from(
        el.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input,textarea,select,a[href]",
        ),
      ).filter((n) => n.offsetParent);
      if (
        e.shiftKey &&
        (document.activeElement === nodes[0] || document.activeElement === el)
      ) {
        nodes.at(-1)?.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
        nodes[0]?.focus();
        e.preventDefault();
      }
    }
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      prev?.focus();
    };
  }, []);
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) modal();
      }}
    >
      <section
        className={"dialog " + (wide ? "wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="row between">
          <h2 className="truncate">{title}</h2>
          <IconButton title="Close" icon={X} click={() => modal()} />
        </div>
        {children}
      </section>
    </div>
  );
}
export function Resize({ side }: { side: "sidebar" | "inspector" }) {
  const left = side === "sidebar",
    direction = left ? 1 : -1;
  const value = useApp((s) => s.settings[side]);
  const min = left ? 190 : 260,
    max = left ? 310 : 480;
  const drag = useRef<{
    start: number;
    width: number;
    previous: number;
  } | null>(null);
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  const reset = () => pref({ [side]: defaults[side] });
  return (
    <div
      className="splitter"
      data-edge={side}
      role="separator"
      aria-orientation="vertical"
      aria-label={left ? "Sidebar width" : "Details width"}
      title="Drag to resize or double-click to reset"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (e.key === "Home") reset();
        else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          const step =
            (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 32 : 8);
          pref({ [side]: clamp(value + direction * step) });
        } else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          start: e.clientX,
          width: e.currentTarget.parentElement!.offsetWidth,
          previous: value,
        };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const width = clamp(d.width + (e.clientX - d.start) * direction);
        if (width !== get().settings[side])
          set((s) => ({ settings: { ...s.settings, [side]: width } }));
      }}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        if (d)
          set((s) => ({ settings: { ...s.settings, [side]: d.previous } }));
      }}
      onLostPointerCapture={() => {
        const d = drag.current;
        drag.current = null;
        if (d && d.previous !== get().settings[side])
          pref({ [side]: get().settings[side] });
      }}
    />
  );
}
export function FileIcon({
  f,
  size = 21,
}: {
  f: { name: string; mimeType?: string };
  size?: number;
}) {
  const mime = f.mimeType || "",
    ext = f.name.split(".").pop()?.toLowerCase() || "";
  const [I, color] = isFolder(f as FileItem)
    ? [Folder, "#8e89ff"]
    : mime.includes("shortcut")
      ? [Link2, "#9698a2"]
      : mime.startsWith("video") || /^(mov|mp4|webm)$/.test(ext)
        ? [Film, "#d28fff"]
        : mime.startsWith("image") || /^(jpg|webp|jpeg|png|gif)$/.test(ext)
          ? [Image, "#62b9fc"]
          : mime.startsWith("audio")
            ? [Music, "#f2929c"]
            : mime.includes("spreadsheet") || /^(xlsx|csv)$/.test(ext)
              ? [Sheet, "#41d7a2"]
              : mime.includes("presentation")
                ? [FileSliders, "#f7bb61"]
                : mime.includes("pdf") || ext === "pdf"
                  ? [FileText, "#f88780"]
                  : /^(rar|zip|7z)$/.test(ext)
                    ? [Archive, "#e7bc73"]
                    : /^(jsx?|tsx?|py|json|html|css|rs)$/.test(ext)
                      ? [Code2, "#66dace"]
                      : mime.includes("document")
                        ? [FileText, "#6f99fc"]
                        : [File, "#a6abc1"];
  return <I size={size} color={color} fill={color + "21"} />;
}
export function Waiting() {
  return (
    <div className="skeleton">
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return {
    busy,
    error,
    run: async (fn: () => Promise<unknown>) => {
      if (busy) return;
      setError("");
      setBusy(true);
      try {
        await fn();
      } catch (e) {
        setError(String(e));
      } finally {
        setBusy(false);
      }
    },
  };
}
export function Notice() {
  const t = useApp((s) => s.toast);
  return t ? (
    <button
      role="status"
      onClick={() => set({ toast: undefined })}
      className={"toast " + (t.bad ? "bad" : "")}
    >
      {t.msg}
      <X size={14} />
    </button>
  ) : null;
}
