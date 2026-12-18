import { useEffect, useState } from "react";
import {
  FolderOpen,
  Workflow,
  Play,
  Pause,
  Trash2,
  Filter,
  CloudUpload,
  Plus,
  ChevronRight,
  Eye,
  Clock3,
  ArrowDown,
  Lock,
  Link2,
} from "lucide-react";
import {
  root,
  useApp,
  call,
  task,
  ask,
  toast,
  modal,
  native,
  go,
  get,
} from "./store";
import { useBusy, Toggle, IconButton } from "./ui";
import { targets, leaf } from "./workspace";
import { FlowMap } from "./FlowMap";
import { graph, emptyRoute, type Route } from "./workflowModel";
const presets = [
  ["Video delivery", "mp4, mov, mkv, webm", 100, true, ""],
  ["Photo exports", "jpg, jpeg, png, webp", 0, true, ""],
  ["Daily documents", "pdf, docx, xlsx, txt", 0, false, "18:00"],
  ["Custom rule", "", 0, false, ""],
] as const;
const initial = (i = 0) => ({
  title: String(presets[i][0]),
  source: "",
  extensions: String(presets[i][1]),
  minimum: Number(presets[i][2]),
  contains: "",
  maximum: 0,
  logic: "all",
  rename: "",
  recurse: false,
  include: false,
  public: false,
  copy: false,
  optimize: Boolean(presets[i][3]),
  daily: String(presets[i][4]),
  interval: 0,
  manual: false,
  startup: false,
  waitMinutes: 0,
  modifiedDays: 0,
  folderContains: "",
  branchExtensions: "",
  pattern: "",
  routes: [] as Route[],
  branchParent: "",
  branchLabel: "",
  group: false,
  parent: root.id,
  destination: root.name,
});
type Rule = ReturnType<typeof initial> & {
  id: string;
  enabled: boolean;
  last: number;
  count: number;
  warning: string;
};
export default function Automations() {
  const { active, local, accounts, transfers } = useApp();
  const [history, saveHistory] = useState<
    { id: string; rule: string; title: string; at: number; jobs: string[] }[]
  >([]);
  const byId = new Map(transfers.map((j) => [j.id, j]));
  const [rules, setRules] = useState<Rule[]>([]),
    [draft, edit] = useState(initial()),
    [open, toggle] = useState(false),
    [preview, show] = useState<{
      count: number;
      alternate?: number;
      routes?: number[];
      primary?: number;
      sample: string[];
    }>();
  const { run, error, busy } = useBusy();
  const destinations = targets(local.destination, local.pins);
  const patch = (p: Partial<Rule>) => {
    edit((d) => ({ ...d, ...p }));
    show(undefined);
  };
  const request = (action: string, input: unknown = {}) =>
    call<Rule[]>("workflows", { uid: active, action, input });
  useEffect(() => {
    if (!active || !native) return;
    let alive = true;
    const load = async () => {
      const list = await request("list");
      if (alive) setRules(list);
      const h = await call<typeof history>("workflows", {
        uid: active,
        action: "history",
        input: {},
      });
      if (alive) saveHistory(h);
    };
    task(load());
    const id = setInterval(() => task(load()), 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [active]);
  async function save() {
    if (active !== get().active) throw Error("Account changed.");
    setRules(await request("create", { ...draft, graph: graph(draft) }));
    toggle(false);
    edit(initial());
    show(undefined);
    toast("Automation enabled");
  }
  function start(i: number) {
    edit({ ...initial(i), waitMinutes: get().settings.defaultWait });
    toggle(true);
    show(undefined);
  }
  const summary = draft.startup
    ? "On next app launch"
    : draft.manual
      ? "Manual run"
      : draft.interval
        ? "Every " + draft.interval + " min"
        : draft.daily
          ? "Daily at " + draft.daily
          : "New or changed file";
  return (
    <div className="workspace scroll bench">
      <div className="row between flex-wrap">
        <h1>Automations</h1>
        {!open ? (
          <button className="primary" onClick={() => start(3)}>
            <Plus />
            New rule
          </button>
        ) : (
          <button onClick={() => toggle(false)}>Cancel</button>
        )}
      </div>
      <p className="intro">
        Watch local folders while Rivlea is running. Rules follow the active
        Drive account.
      </p>
      {!open && rules.length > 0 && (
        <section className="rules">
          {rules.map((r) => (
            <article className="well" key={r.id}>
              <div className="row">
                <div className={"stepIcon " + (r.enabled ? "mint" : "")}>
                  <Workflow />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="truncate">{r.title}</h3>
                  <small>
                    {r.enabled ? "Active" : "Paused"} · {r.count} queued{" "}
                    {r.last ? " · " + new Date(r.last).toLocaleString() : ""}
                  </small>
                </div>
                <IconButton
                  title={r.enabled ? "Pause rule" : "Resume rule"}
                  icon={r.enabled ? Pause : Play}
                  click={() =>
                    task(
                      run(async () =>
                        setRules(
                          await request(r.enabled ? "pause" : "resume", {
                            id: r.id,
                          }),
                        ),
                      ),
                    )
                  }
                />
                <IconButton
                  title="Duplicate as draft"
                  icon={Plus}
                  click={() => {
                    edit({
                      ...initial(3),
                      title: r.title + " copy",
                      pattern: r.pattern || "",
                      routes: (r.routes ?? []).map((v) => ({
                        ...v,
                        parent: "",
                        label: "",
                      })),
                      daily: r.daily,
                      interval: r.interval || 0,
                      manual: !!r.manual,
                      startup: !!r.startup,
                      waitMinutes: r.waitMinutes || 0,
                      modifiedDays: r.modifiedDays || 0,
                      folderContains: r.folderContains || "",
                      extensions: r.extensions,
                      contains: r.contains,
                      minimum: r.minimum,
                      maximum: r.maximum || 0,
                      logic: r.logic || "all",
                      rename: r.rename || "",
                      optimize: r.optimize,
                      copy: r.copy,
                      group: r.group,
                      recurse: r.recurse,
                    });
                    toggle(true);
                    show(undefined);
                  }}
                />
                <IconButton
                  title="Run now"
                  icon={Play}
                  disabled={busy || !r.enabled}
                  click={() =>
                    ask(
                      "Run " + r.title + "?",
                      "Check for new and changed files now using the saved destinations and sharing options. Stable files are queued once.",
                      async () => {
                        setRules(await request("run", { id: r.id }));
                        toast("Run requested");
                      },
                    )
                  }
                />
                <IconButton
                  title="Delete rule"
                  icon={Trash2}
                  click={() =>
                    ask(
                      "Remove " + r.title + "?",
                      "Files and previously queued transfers will stay where they are.",
                      async () => {
                        setRules(await request("delete", { id: r.id }));
                        modal();
                      },
                    )
                  }
                />
              </div>
              <div className="flowline">
                <span title={r.source}>{leaf(r.source)}</span>
                <ChevronRight />
                {r.extensions || "Any file"} · {r.logic || "all"} · ≥{" "}
                {r.minimum} MB{r.maximum ? " · ≤ " + r.maximum + " MB" : ""}
                {r.optimize ? " · Compress" : ""}
                <ChevronRight />
                <span>{r.destination}</span>
                {r.branchParent && (
                  <span>
                    {" "}
                    · {r.branchExtensions} → {r.branchLabel}
                  </span>
                )}
                {r.public ? <Link2 /> : <Lock />}
              </div>
              <small>
                {r.startup
                  ? "On app launch"
                  : r.manual
                    ? "Manual"
                    : r.interval
                      ? "Every " + r.interval + " min"
                      : r.daily
                        ? "Every day at " + r.daily
                        : "On change"}{" "}
                ·{" "}
                {r.public
                  ? "Anyone with the link can view"
                  : "No new permissions"}
                {r.waitMinutes ? " · Wait " + r.waitMinutes + " min" : ""}
                {r.copy ? " · Auto-copy" : ""}
                {r.group ? " · Dated folders" : ""}
              </small>
              {r.routes?.length > 0 && (
                <small>
                  {r.routes.map((v, i) => i + 1 + " → " + v.label).join(" · ")}
                </small>
              )}
              {r.warning && <p className="error">{r.warning}</p>}
            </article>
          ))}
        </section>
      )}
      {!open && history.length > 0 && (
        <details className="runList">
          <summary>Run history · {history.length} batches</summary>
          {history.map((h) => {
            const batch = h.jobs.map((id) => byId.get(id));
            const completed = batch.filter(
              (j) => j?.state === "Completed",
            ).length;
            const failed = batch.find((j) => j?.state === "Failed");
            const missing = batch.filter((j) => !j).length;
            return (
              <div className="logRow" key={h.id}>
                <div className="min-w-0 flex-1">
                  <b className="truncate">{h.title}</b>
                  <small>
                    {new Date(h.at).toLocaleString()} · {completed}/
                    {batch.length} tasks complete{" "}
                    {missing ? " · " + missing + " archived" : ""}
                  </small>
                  {failed && (
                    <p className="error">{failed.error || "Transfer failed"}</p>
                  )}
                </div>
                <button onClick={() => go("Uploads")}>Transfers</button>
              </div>
            );
          })}
        </details>
      )}
      {!open && (
        <>
          <h2 className="subhead">Start with a recipe</h2>
          <div className="recipes">
            {presets.slice(0, 3).map(([name, ext, min, compress, daily], i) => (
              <button key={name} onClick={() => start(i)}>
                <span className="row between">
                  <span
                    className={"stepIcon " + ["purple", "mint", "amber"][i]}
                  >
                    {daily ? <Clock3 /> : <Workflow />}
                  </span>
                  <ChevronRight />
                </span>
                <b>{name}</b>
                <small>
                  {compress
                    ? min
                      ? "Compress videos of 100 MB or more"
                      : "Convert images to WebP"
                    : "Back up changes at 6 PM"}
                </small>
                <small>{ext.toUpperCase()}</small>
              </button>
            ))}
          </div>
          <article className="well flowDemo">
            <h3>How a rule works</h3>
            <div className="exampleFlow">
              {[
                [FolderOpen, "Watch", "Exports"],
                [Filter, "Match", "MP4 · 100 MB+"],
                [CloudUpload, "Deliver", "MP4 · Drive"],
              ].map(([Icon, name, detail]: any, i) => (
                <div className="row" key={name}>
                  {i > 0 && <ChevronRight />}
                  <div className="stepIcon">
                    <Icon />
                  </div>
                  <div>
                    <b>{name}</b>
                    <small>{detail}</small>
                  </div>
                </div>
              ))}
            </div>
          </article>
          <p className="intro">
            Existing files are skipped unless you include them. You can pause a
            rule anytime.{" "}
            <button className="text" onClick={() => go("Uploads")}>
              View transfers <ChevronRight />
            </button>
          </p>
        </>
      )}
      {open && (
        <div className="flowEditor">
          <input
            className="ruleTitle"
            aria-label="Rule name"
            placeholder="Name this rule"
            maxLength={80}
            value={draft.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
          <FlowMap draft={draft} patch={patch} empty={initial(3)} />
          <article className="well">
            <div className="stepHeading">
              <span className="stepIcon purple">
                <FolderOpen />
              </span>
              <div>
                <small>TRIGGER</small>
                <h3>{summary}</h3>
              </div>
            </div>
            <div className="formgrid">
              <label className="span">
                Local folder
                <button
                  className="row"
                  onClick={() =>
                    task(
                      run(async () => {
                        const paths = await call<string[]>("pick", {
                          kind: "folder",
                        });
                        if (paths.length > 1)
                          throw Error("Choose one source folder.");
                        if (paths.length) patch({ source: paths[0] });
                      }),
                    )
                  }
                >
                  <FolderOpen />
                  <span className="truncate" title={draft.source}>
                    {draft.source || "Choose folder"}
                  </span>
                </button>
              </label>
              <label>
                Run
                <select
                  value={
                    draft.startup
                      ? "startup"
                      : draft.manual
                        ? "manual"
                        : draft.interval
                          ? "interval"
                          : draft.daily
                            ? "day"
                            : "change"
                  }
                  onChange={(e) =>
                    patch({
                      daily: e.target.value === "day" ? "18:00" : "",
                      startup: e.target.value === "startup",
                      manual: e.target.value === "manual",
                      interval: e.target.value === "interval" ? 15 : 0,
                    })
                  }
                >
                  <option value="change">On new or changed files</option>
                  <option value="day">Once a day</option>
                  <option value="interval">Recurring interval</option>
                  <option value="startup">On app launch</option>
                  <option value="manual">Manual only</option>
                </select>
              </label>
              {draft.startup && (
                <small>
                  Checks once per launch when this account is active, starting
                  next launch. Use Run now to check earlier.
                </small>
              )}
              {draft.interval > 0 && (
                <label>
                  Interval
                  <select
                    value={draft.interval}
                    onChange={(e) => patch({ interval: +e.target.value })}
                  >
                    {[1, 5, 15, 30, 60, 360, 1440].map((n) => (
                      <option key={n} value={n}>
                        {n} minutes
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {draft.daily && (
                <label>
                  Local time
                  <input
                    type="time"
                    value={draft.daily}
                    onChange={(e) => patch({ daily: e.target.value })}
                  />
                </label>
              )}
            </div>
            <div className="checks">
              <label>
                <input
                  type="checkbox"
                  checked={draft.recurse}
                  onChange={() =>
                    patch({ recurse: !draft.recurse, folderContains: "" })
                  }
                />{" "}
                Include subfolders
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={draft.include}
                  onChange={() => patch({ include: !draft.include })}
                />{" "}
                Include existing matches
              </label>
            </div>
          </article>
          <ArrowDown />
          <article className="well">
            <div className="stepHeading">
              <span className="stepIcon amber">
                <Filter />
              </span>
              <div>
                <small>CONDITIONS</small>
                <h3>Filter files</h3>
              </div>
            </div>
            <div className="formgrid">
              <label>
                Extensions
                <input
                  placeholder="All, or pdf, png"
                  value={draft.extensions}
                  onChange={(e) => patch({ extensions: e.target.value })}
                />
              </label>
              <label>
                Minimum size in MB
                <input
                  type="number"
                  min="0"
                  value={draft.minimum}
                  onChange={(e) =>
                    patch({ minimum: Math.max(0, Math.floor(+e.target.value)) })
                  }
                />
              </label>
              <label className="span">
                Name contains
                <input
                  value={draft.contains}
                  placeholder="Optional"
                  onChange={(e) => patch({ contains: e.target.value })}
                />
              </label>
              <label>
                Modified in last days · 0 for any
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={draft.modifiedDays}
                  onChange={(e) =>
                    patch({
                      modifiedDays: Math.min(
                        3650,
                        Math.max(0, Math.floor(+e.target.value)),
                      ),
                    })
                  }
                />
              </label>
              {draft.recurse && (
                <label>
                  Subfolder path contains
                  <input
                    maxLength={120}
                    placeholder="Exports/Final"
                    value={draft.folderContains}
                    onChange={(e) => patch({ folderContains: e.target.value })}
                  />
                </label>
              )}
              <label>
                Filename regex · always required if set
                <input
                  placeholder="(?i)^final"
                  maxLength={128}
                  value={draft.pattern}
                  onChange={(e) => patch({ pattern: e.target.value })}
                />
              </label>
              <label>
                Match
                <select
                  value={draft.logic}
                  onChange={(e) => patch({ logic: e.target.value })}
                >
                  <option value="all">All conditions</option>
                  <option value="any">Any condition</option>
                  <option value="none">None of the conditions</option>
                </select>
              </label>
              <label>
                Maximum MiB · 0 for any
                <input
                  type="number"
                  min="0"
                  value={draft.maximum}
                  onChange={(e) =>
                    patch({ maximum: Math.max(0, Math.floor(+e.target.value)) })
                  }
                />
              </label>
            </div>
          </article>
          <ArrowDown />
          <article className="well">
            <div className="stepHeading">
              <span className="stepIcon mint">
                <CloudUpload />
              </span>
              <div>
                <small>ACTIONS</small>
                <h3>Upload to Google Drive</h3>
              </div>
            </div>
            <label className="field">
              Delay before transfer · minutes
              <input
                type="number"
                min={0}
                max={10080}
                value={draft.waitMinutes}
                onChange={(e) =>
                  patch({
                    waitMinutes: Math.min(
                      10080,
                      Math.max(0, Math.floor(+e.target.value)),
                    ),
                  })
                }
              />
            </label>
            <small>
              Applies to both routes. Modified date and subfolder filters always
              apply, regardless of match mode.
            </small>
            <label className="field">
              Upload name · optional
              <input
                value={draft.rename}
                placeholder="{date}_{original_name}"
                onChange={(e) => patch({ rename: e.target.value })}
              />
            </label>
            <small>
              {
                "Use {date}, {number} and {original_name}. Local names stay unchanged."
              }
            </small>
            <label className="field">
              Destination ·{" "}
              {accounts.find((a) => a.id === active)?.email ||
                "No connected account"}
              <select
                value={draft.parent}
                onChange={(e) =>
                  patch({
                    parent: e.target.value,
                    branchParent:
                      e.target.value === draft.branchParent
                        ? ""
                        : draft.branchParent,
                    destination: e.target.selectedOptions[0].text,
                  })
                }
              >
                {destinations.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <small>
              Files inherit permissions from the chosen destination. Pin Drive
              folders to add destinations.
            </small>
            <label className="field">
              Alternate route for matching extensions
              <select
                value={draft.branchParent}
                onChange={(e) =>
                  patch({
                    branchParent: e.target.value,
                    branchLabel: e.target.selectedOptions[0].text,
                  })
                }
              >
                <option value="">No alternate route</option>
                {destinations
                  .filter((v) => v.id !== draft.parent)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </label>
            {draft.branchParent && (
              <>
                <label className="field">
                  Route these extensions
                  <input
                    placeholder="pdf, docx"
                    value={draft.branchExtensions}
                    onChange={(e) =>
                      patch({ branchExtensions: e.target.value })
                    }
                  />
                </label>
                <small>
                  Files passing the filters with these extensions go to{" "}
                  {draft.branchLabel} unchanged, with no new link permissions.
                  Actions below apply to the main route only.
                </small>
              </>
            )}
            <RouteRules
              routes={draft.routes}
              options={destinations.filter((d) => d.id !== draft.parent)}
              update={(routes) => patch({ routes })}
            />
            {(
              [
                [
                  "optimize",
                  "Optimize images to WebP and videos to MP4, up to 1920 px wide",
                ],
                ["group", "Create a dated folder for each batch"],
                ["public", "Grant viewer access to anyone with the link"],
                ["copy", "Copy links after upload"],
              ] as const
            ).map(([k, n]) => (
              <div className="switchRow" key={k}>
                {n}
                <Toggle
                  label={n}
                  on={draft[k]}
                  change={(v) => patch({ [k]: v })}
                />
              </div>
            ))}
          </article>
          <div className="row flex-wrap between">
            <button
              disabled={!draft.source || busy || !active}
              onClick={() =>
                task(
                  run(async () =>
                    show(
                      await call("workflows", {
                        action: "preview",
                        input: { ...draft, graph: graph(draft) },
                      }),
                    ),
                  ),
                )
              }
            >
              <Eye />
              Preview matches
            </button>
            {!active ? (
              <button onClick={() => modal("account")}>Connect Drive</button>
            ) : (
              <button
                className="primary"
                disabled={!draft.source || !draft.title.trim() || busy}
                onClick={() =>
                  ask(
                    "Enable " + draft.title + "?",
                    summary +
                      (draft.waitMinutes
                        ? " with a " + draft.waitMinutes + " minute delay"
                        : "") +
                      " in " +
                      draft.source +
                      " → " +
                      draft.destination +
                      (draft.branchParent
                        ? ". Alternate route for " +
                          draft.branchExtensions +
                          " to " +
                          draft.branchLabel +
                          " with inherited permissions"
                        : "") +
                      (draft.routes.length
                        ? ". Ordered routes to " +
                          draft.routes.map((v) => v.label).join(", ") +
                          ". Unmatched files follow the main route"
                        : "") +
                      ". " +
                      (draft.include
                        ? "Existing matches will also upload. "
                        : "Only new or changed matches will upload. ") +
                      (draft.public
                        ? "Anyone with the link will be able to view uploaded content."
                        : "Existing destination permissions apply."),
                    async () => {
                      await save();
                      modal();
                    },
                  )
                }
              >
                <Play />
                Enable rule
              </button>
            )}
          </div>
          {preview && (
            <div className="well">
              {preview.count} matches now · {preview.primary ?? 0} main ·{" "}
              {preview.routes?.map((n, i) => (
                <span key={i}>
                  {n} to {draft.routes[i]?.label} ·{" "}
                </span>
              ))}{" "}
              {preview.alternate
                ? preview.alternate + " via alternate route · "
                : ""}
              {draft.include
                ? "Included on first run"
                : "Skipped until changed"}
              {preview.sample.map((n, i) => (
                <small className="block" key={i}>
                  {n}
                </small>
              ))}
            </div>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function RouteRules({
  routes,
  options,
  update,
}: {
  routes: Route[];
  options: { id: string; name: string }[];
  update: (routes: Route[]) => void;
}) {
  const setRoute = (i: number, change: Partial<Route>) =>
    update(routes.map((r, n) => (n === i ? { ...r, ...change } : r)));
  function move(i: number, by: number) {
    const next = [...routes];
    next.splice(i + by, 0, ...next.splice(i, 1));
    update(next);
  }
  return (
    <section className="routeRules">
      <div className="row between flex-wrap">
        <b>Conditional routes</b>
        <button
          disabled={routes.length === 6}
          onClick={() => update([...routes, emptyRoute()])}
        >
          <Plus />
          Add route
        </button>
      </div>
      <small>
        After the alternate route, the first matching rule wins. All its
        conditions must match. Remaining files use the main route. Each
        destination inherits its folder permissions.
      </small>
      {routes.map((r, i) => (
        <article key={i} id={"route" + (i + 1)} className="routeCard">
          <div className="row between flex-wrap">
            <b>Route {i + 1}</b>
            <div className="row flex-wrap">
              <button
                className="subtle"
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                Up
              </button>
              <button
                className="subtle"
                disabled={i === routes.length - 1}
                onClick={() => move(i, 1)}
              >
                Down
              </button>
              <button
                className="subtle"
                onClick={() => update(routes.filter((_, n) => n !== i))}
              >
                Remove
              </button>
            </div>
          </div>
          <div className="pairFilters">
            <label>
              Extensions
              <input
                maxLength={100}
                value={r.extensions}
                placeholder="jpg, png"
                onChange={(e) => setRoute(i, { extensions: e.target.value })}
              />
            </label>
            <label>
              Name contains
              <input
                maxLength={100}
                placeholder="Final"
                value={r.contains}
                onChange={(e) => setRoute(i, { contains: e.target.value })}
              />
            </label>
            <label>
              MIME prefix
              <input
                maxLength={60}
                value={r.mime}
                placeholder="image/"
                onChange={(e) => setRoute(i, { mime: e.target.value })}
              />
            </label>
            <label>
              Minimum MiB
              <input
                min={0}
                max={1048576}
                type="number"
                value={r.minimum}
                onChange={(e) =>
                  setRoute(i, {
                    minimum: Math.min(
                      1048576,
                      Math.max(0, Math.floor(+e.target.value)),
                    ),
                  })
                }
              />
            </label>
            <label>
              Send to
              <select
                value={options.some((d) => d.id === r.parent) ? r.parent : ""}
                onChange={(e) =>
                  setRoute(i, {
                    parent: e.target.value,
                    label: e.target.selectedOptions[0].text,
                  })
                }
              >
                <option value="">Choose pinned folder</option>
                {options.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Upload name
              <input
                maxLength={120}
                value={r.rename}
                placeholder="{date}_{original_name}"
                onChange={(e) => setRoute(i, { rename: e.target.value })}
              />
            </label>
          </div>
          <label className="row syncRecursive">
            <input
              type="checkbox"
              checked={r.optimize}
              onChange={(e) => setRoute(i, { optimize: e.target.checked })}
            />
            Optimize photos and videos
          </label>
        </article>
      ))}
    </section>
  );
}
