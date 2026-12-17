import { call, root, type Entry } from "./store";
export type ShelfItem = Entry & {
  path: string;
  stamp: string;
  size: number;
  folder: boolean;
  missing: boolean;
};
export type Desk = {
  undo?: number;
  current?: string;
  shelves?: (Entry & { count: number; pinned: number })[];
  items: ShelfItem[];
  installed: boolean;
};
export const desk = (action = "status", paths: string[] = []) =>
  call<Desk>("desk", { action, paths });
export function targets(destination: Entry, pins: Entry[][]) {
  const entries = [
    root,
    destination,
    ...pins.map((t) => t.at(-1)!).filter(Boolean),
  ];
  return [...new Map(entries.map((t) => [t.id, t])).values()];
}
export const leaf = (p: string) => p.split(/[\\/]/).at(-1) || p;
export function localTime(ms: number) {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
