export type Flow = {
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
  ];
}
export function graph(d: Flow) {
  const nodes = stages(d);
  return {
    version: 1,
    nodes,
    edges: nodes
      .slice(1)
      .map((n, i) => [
        n === "alternate" ? (d.waitMinutes ? "wait" : "filter") : nodes[i],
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
