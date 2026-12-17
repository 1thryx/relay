import type { Profile } from "./store";
export const swatches = [
  "#9986ff",
  "#4fb7f5",
  "#35c2a1",
  "#f3ad4d",
  "#f47898",
  "#a4b0c5",
];
export function identity(profile: Profile) {
  const display =
    profile.alias?.trim() ||
    profile.name ||
    profile.email?.split("@")[0] ||
    "Drive";
  let h = 0;
  for (const c of profile.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const color =
    profile.color && /^#[0-9a-f]{6}$/i.test(profile.color)
      ? profile.color
      : swatches[h % swatches.length];
  return {
    display,
    color,
    letter: Array.from(display)[0]?.toLocaleUpperCase() || "G",
  };
}
export function matchAccounts(items: Profile[], q: string) {
  const words = q.trim().toLocaleLowerCase().split(/\s+/);
  return items.filter((a) =>
    words.every((w) =>
      [a.email, a.name, a.alias].some((v) =>
        v?.toLocaleLowerCase().includes(w),
      ),
    ),
  );
}
