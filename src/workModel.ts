import type { Page, Settings } from "./store";
export type Work = {
  id: string;
  kind: string;
  name: string;
  state: string;
  created: number;
  updated: number;
  error: string;
  input: number;
  output: number;
  count: number;
};
export const live = (w: Work) => w.state === "Running" || w.state === "Queued";
export const groups: Record<string, Page[]> = {
  Workspace: [
    "Home",
    "Quick Share",
    "Recent Files",
    "Favorites",
    "Shared Files",
    "Collections",
  ],
  "Cloud storage": ["My Drive", "Cloud Bridge", "Vault", "Trash"],
  Productivity: ["Capture", "Global Search", "Drop Shelf", "File Tools"],
  Management: ["Folder Sync", "Automations", "Storage"],
  System: ["Uploads", "Activity"],
};
export const navPages = Object.values(groups).flat();
export function arranged(p: Settings) {
  const valid = (n: Page) => navPages.includes(n);
  const order = [...new Set([...p.navOrder.filter(valid), ...navPages])];
  const visible = order.filter((n) => !p.hidden.includes(n) && available(n));
  return Object.entries({ Pinned: p.pinned, ...groups })
    .map(([name, items]) => ({
      name,
      items: visible.filter(
        (n) =>
          items.includes(n) && (name === "Pinned" || !p.pinned.includes(n)),
      ),
    }))
    .filter((g) => g.items.length);
}
export function fuzzy(text: string, q: string) {
  const source = text.toLowerCase();
  let idx = 0;
  for (const c of q.trim().toLowerCase()) {
    idx = source.indexOf(c, idx) + 1;
    if (!idx) return false;
  }
  return true;
}
export const tiers = {
  core: "Free",
  automation: "Pro",
  migration: "Pro",
  storage: "Pro",
  advancedTools: "Pro",
  sync: "Pro",
  vault: "Pro",
  accounts: "Pro",
} as const;
export type Entitlements = {
  enabled: (feature: keyof typeof tiers) => boolean;
};
export const development: Entitlements = { enabled: () => true };

const access: Partial<Record<Page, keyof typeof tiers>> = {
  Automations: "automation",
  "Cloud Bridge": "migration",
  Storage: "storage",
  "Folder Sync": "sync",
  Vault: "vault",
  "File Tools": "advancedTools",
};
export function available(page: Page, license: Entitlements = development) {
  const feature = access[page];
  return !feature || license.enabled(feature);
}

export type GroupMode = "Recent" | "Status" | "Type" | "Batch";
export function groupTasks<
  T extends {
    id: string;
    state: string;
    kind: string;
    created: number;
    batch?: string;
  },
>(rows: T[], by: GroupMode) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key =
      by === "Recent"
        ? ""
        : by === "Type"
          ? row.kind
          : by === "Batch"
            ? row.batch
              ? "Batch " + row.batch
              : "Other tasks"
            : row.state;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return Array.from(groups.entries());
}
export function rememberCommand(saved: string[], name: string) {
  return [name, ...saved.filter((n) => n !== name)].slice(0, 6);
}
