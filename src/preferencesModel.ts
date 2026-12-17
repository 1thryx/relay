import type { Settings, Page } from "./store";
import { themes } from "./themes.ts";
import { navPages } from "./workModel.ts";
const ranges = {
  font: [12, 16],
  sidebar: [190, 310],
  thumbnail: [115, 240],
  workers: [1, 4],
  uploads: [1, 8],
  downloads: [1, 8],
  retry: [0, 8],
  bandwidth: [0, 1000000],
};
const enums = {
  theme: themes,
  motion: ["Off", "Subtle", "Full"],
  density: ["Compact", "Standard", "Relaxed"],
  view: ["List", "Compact", "Grid"],
};
function checked(raw: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  for (const [k, [min, max]] of Object.entries(ranges)) {
    const n = raw[k];
    if (n === undefined) continue;
    if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max)
      throw Error("Invalid " + k);
    data[k] = n;
  }
  for (const [k, values] of Object.entries(enums)) {
    if (raw[k] === undefined) continue;
    if (!values.includes(raw[k] as string)) throw Error("Unknown " + k);
    data[k] = raw[k];
  }
  if (raw.accent !== undefined) {
    if (
      typeof raw.accent !== "string" ||
      (!/^#[0-9a-f]{6}$/i.test(raw.accent) && raw.accent !== "")
    )
      throw Error("Invalid accent color");
    data.accent = raw.accent;
  }
  for (const k of ["pinned", "navOrder", "hidden"]) {
    const v = raw[k];
    if (!Array.isArray(v)) continue;
    data[k] = [...new Set(v.filter((n) => navPages.includes(n as Page)))];
  }
  return data as Partial<Settings>;
}
export function exported(p: Settings) {
  return JSON.stringify({ version: 1, preferences: checked(p) }, null, 2);
}
export function imported(str: string) {
  if (str.length > 12000) throw Error("Settings file too large.");
  const v = JSON.parse(str);
  if (v?.version !== 1 || !v.preferences)
    throw Error("Choose a version 1 preferences backup.");
  const data = checked(v.preferences);
  if (!Object.keys(data).length) throw Error("No supported preferences.");
  return data;
}
