export const emptyRoute = () => ({
  label: "",
  parent: "",
  extensions: "",
  contains: "",
  mime: "",
  minimum: 0,
  rename: "",
  optimize: false,
});
export type Route = ReturnType<typeof emptyRoute>;
export type Flow = {
  routes: Route[];
  pattern: string;
  title: string;
  source: string;
  daily: string;
  interval: number;
  manual: boolean;
  startup: boolean;
  waitMinutes: number;
  modifiedDays: number;
  folderContains: string;
  branchExtensions: string;
  branchParent: string;
  branchLabel: string;
  minimum: number;
  maximum: number;
  contains: string;
  extensions: string;
  recurse: boolean;
  optimize: boolean;
  rename: string;
  copy: boolean;
  public: boolean;
  group: boolean;
  destination: string;
  parent: string;
  include: boolean;
  logic: string;
};
export function stages(d: Flow) {
  return [
    "watch",
    "filter",
    ...(d.waitMinutes ? ["wait"] : []),
    ...(d.optimize ? ["optimize"] : []),
    ...(d.rename ? ["rename"] : []),
    "upload",
    ...(d.public ? ["viewer"] : []),
    ...(d.copy ? ["clipboard"] : []),
    ...(d.branchParent ? ["alternate"] : []),
    ...(d.routes ?? []).map((_, i) => "route" + (i + 1)),
  ];
}
export function graph(d: Flow) {
  const nodes = stages(d);
  return {
    version: d.routes?.length ? 2 : 1,
    nodes,
    edges: nodes
      .slice(1)
      .map((n, i) => [
        n === "alternate" || n.startsWith("route")
          ? d.waitMinutes
            ? "wait"
            : "filter"
          : nodes[i],
        n,
      ]),
  };
}
export function recipe(d: Flow) {
  const {
    title,
    daily,
    minimum,
    maximum,
    contains,
    extensions,
    recurse,
    optimize,
    rename,
    copy,
    group,
    logic,
  } = d;
  return JSON.stringify(
    {
      version: 1,
      interval: d.interval || 0,
      manual: !!d.manual,
      startup: !!d.startup,
      waitMinutes: d.waitMinutes ?? 0,
      modifiedDays: d.modifiedDays ?? 0,
      folderContains: d.folderContains ?? "",
      pattern: d.pattern ?? "",
      routes: (d.routes ?? []).map((r) => ({
        extensions: r.extensions,
        contains: r.contains,
        mime: r.mime,
        minimum: r.minimum,
        rename: r.rename,
        optimize: r.optimize,
      })),
      title,
      daily,
      minimum,
      maximum,
      contains,
      extensions,
      recurse,
      optimize,
      rename,
      copy,
      group,
      logic,
    },
    null,
    2,
  );
}
export function parseRecipe(json: string, empty: Flow) {
  if (json.length > 8192) throw Error("Recipe too large.");
  const raw = JSON.parse(json);
  if (!raw || raw.version !== 1)
    throw Error("Choose a version 1 Rivlea recipe.");
  raw.interval ??= 0;
  raw.manual ??= false;
  raw.startup ??= false;
  raw.waitMinutes ??= 0;
  raw.modifiedDays ??= 0;
  raw.folderContains ??= "";
  raw.pattern ??= "";
  raw.routes ??= [];
  if (!Array.isArray(raw.routes) || raw.routes.length > 6)
    throw Error("Invalid routes.");
  raw.routes = raw.routes.map((r: unknown) => {
    if (!r || typeof r !== "object") throw Error("Invalid route.");
    const input = r as Route;
    const safe = emptyRoute();
    for (const k of ["extensions", "contains", "mime", "rename"] as const) {
      const v = input[k];
      if (typeof v !== "string" || v.length > 256)
        throw Error("Invalid route filter.");
      safe[k] = v;
    }
    if (
      !Number.isSafeInteger(input.minimum) ||
      input.minimum < 0 ||
      typeof input.optimize !== "boolean"
    )
      throw Error("Invalid routing options.");
    return { ...safe, minimum: input.minimum, optimize: input.optimize };
  });
  const safe = JSON.parse(recipe(empty));
  for (const k of Object.keys(safe)) {
    const v = raw[k];
    if (
      typeof v !== typeof safe[k] ||
      (typeof v === "string" && v.length > 256) ||
      (typeof v === "number" && (!Number.isSafeInteger(v) || v < 0))
    )
      throw Error("Invalid " + k);
    safe[k] = v;
  }
  if (
    safe.waitMinutes > 10080 ||
    safe.modifiedDays > 3650 ||
    [safe.startup, safe.manual, safe.interval, safe.daily].filter(Boolean)
      .length > 1 ||
    (!safe.recurse && safe.folderContains.trim())
  )
    throw Error("Check the trigger, subfolder filter and delay.");
  if (!["all", "any", "none"].includes(safe.logic))
    throw Error("Choose a supported match condition.");
  return {
    ...empty,
    ...safe,
    public: false,
    branchParent: "",
    branchExtensions: "",
    branchLabel: "",
    include: false,
    source: "",
    parent: "root",
    destination: "My Drive",
  } as Flow;
}
