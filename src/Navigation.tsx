import { ArrowUp, ArrowDown, Eye, EyeOff, Pin, PinOff } from "lucide-react";
import { useApp, pref, type Page } from "./store";
import { navPages } from "./workModel";
import { IconButton } from "./ui";
export function Navigation() {
  const { hidden, pinned, navOrder } = useApp((s) => s.settings);
  const order = [...new Set([...navOrder, ...navPages])].filter((n) =>
    navPages.includes(n),
  );
  function move(i: number, d: number) {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    pref({ navOrder: next });
  }
  function toggle(key: "pinned" | "hidden", n: Page) {
    const a = key === "hidden" ? hidden : pinned;
    pref({ [key]: a.includes(n) ? a.filter((v) => v !== n) : [...a, n] });
  }
  return (
    <>
      <p>
        Pin pages at the top, change their order within a group or hide them.
        All pages stay available in the command palette.
      </p>
      {order.map((n, i) => (
        <div className="row config" key={n}>
          <span className="flex-1">{n}</span>
          <IconButton
            title={"Move " + n + " up"}
            icon={ArrowUp}
            disabled={!i}
            click={() => move(i, -1)}
          />
          <IconButton
            title={"Move " + n + " down"}
            icon={ArrowDown}
            disabled={i === order.length - 1}
            click={() => move(i, 1)}
          />
          <IconButton
            title={(pinned.includes(n) ? "Unpin " : "Pin ") + n}
            active={pinned.includes(n)}
            icon={pinned.includes(n) ? PinOff : Pin}
            click={() => toggle("pinned", n)}
          />
          <IconButton
            title={(hidden.includes(n) ? "Show " : "Hide ") + n}
            icon={hidden.includes(n) ? EyeOff : Eye}
            click={() => toggle("hidden", n)}
          />
        </div>
      ))}
      <button
        onClick={() =>
          pref({ navOrder: [], pinned: [], hidden: [], closed: [] })
        }
      >
        Reset navigation
      </button>
    </>
  );
}
