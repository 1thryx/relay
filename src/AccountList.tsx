import type { CSSProperties } from "react";
import { useState } from "react";
import {
  Check,
  Settings2,
  RefreshCw,
  Plus,
  LogOut,
  Star,
  ChevronLeft,
} from "lucide-react";
import {
  account,
  useApp,
  ask,
  call,
  reload,
  bytes,
  toast,
  type Profile,
} from "./store";
import { useBusy } from "./ui";
import { identity, matchAccounts, swatches } from "./accountModel";
export function Avatar({ profile }: { profile: Profile }) {
  const { color, letter } = identity(profile);
  return (
    <span
      className="idAvatar"
      aria-hidden="true"
      style={{ "--id-color": color } as CSSProperties}
    >
      {letter}
    </span>
  );
}
export function AccountList({ add }: { add: () => void }) {
  const { active, accounts, quota, startupAccount } = useApp();
  const [q, find] = useState(""),
    [id, edit] = useState(""),
    [label, name] = useState(""),
    [color, paint] = useState(""),
    [startup, prefer] = useState(false);
  const { busy, error, run } = useBusy();
  const target = accounts.find((a) => a.id === id);
  const matches = matchAccounts(accounts, q);
  const switchTo = (a: Profile) => run(() => account("switch", a.id));
  return (
    <div className="stack idPanel">
      {target ? (
        <>
          <button
            className="subtle self-start"
            disabled={busy}
            onClick={() => edit("")}
          >
            <ChevronLeft />
            All accounts
          </button>
          <div className="row">
            <Avatar profile={target} />
            <span className="truncate">{target.email}</span>
          </div>
          <label className="stack">
            Local name
            <input
              autoFocus
              maxLength={36}
              placeholder={target.name}
              value={label}
              onChange={(e) => name(e.target.value)}
            />
          </label>
          <div className="row idColors" role="group" aria-label="Account color">
            {swatches.map((c, i) => (
              <button
                key={c}
                style={{ background: c }}
                disabled={busy}
                aria-label={
                  ["Violet", "Blue", "Mint", "Amber", "Rose", "Gray"][i]
                }
                aria-pressed={color === c}
                onClick={() => paint(c)}
              >
                {c === color && <Check size={16} />}
              </button>
            ))}
          </div>
          <label className="row">
            <input
              type="checkbox"
              checked={startup}
              onChange={(e) => prefer(e.target.checked)}
            />
            Use this account when Rivlea starts
          </label>
          <small>
            {startup
              ? "Also used if Explorer starts Rivlea. Check this account’s default sharing settings."
              : "Without a default, Rivlea opens the last active account."}
          </small>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await call("personalize", { id, label, color, startup });
                await reload();
                edit("");
                toast("Account preferences saved");
              })
            }
          >
            Save preferences
          </button>
          <div className="row flex-wrap between">
            <button
              disabled={busy}
              onClick={() => run(() => account("reconnect", id))}
            >
              <RefreshCw />
              Reconnect
            </button>
            <button
              disabled={busy}
              className="subtle"
              onClick={() =>
                ask(
                  "Disconnect Google Drive?",
                  "Remove the local sign-in for " +
                    target.email +
                    ", its cached previews, sync pairs and watch rules. Files and transfer history stay in place. Revoke Google access separately.",
                  () => account("disconnect", id),
                )
              }
            >
              <LogOut />
              Disconnect
            </button>
          </div>
          <small>
            {busy
              ? "Waiting for Rivlea or Google…"
              : "Reconnect using the same Google account and access level."}
          </small>
        </>
      ) : (
        <>
          {accounts.length > 2 && (
            <input
              type="search"
              data-focus
              placeholder="Find an account"
              aria-label="Find an account"
              value={q}
              onChange={(e) => find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches.length === 1)
                  void switchTo(matches[0]);
              }}
            />
          )}
          <div className="idList">
            {matches.map((a) => {
              const current = a.id === active,
                { display, color } = identity(a),
                usage = current && quota ? quota : a.quota;
              return (
                <div
                  key={a.id}
                  className={"idLine" + (current ? " idCurrent" : "")}
                  style={{ "--id-color": color } as CSSProperties}
                >
                  <button
                    className="idPick"
                    disabled={busy}
                    aria-current={current ? "true" : undefined}
                    onClick={() => switchTo(a)}
                    title={
                      (current ? "Current account · " : "Switch to ") + a.email
                    }
                  >
                    <Avatar profile={a} />
                    <span className="idBody">
                      <span className="row">
                        <b className="truncate">{display}</b>
                        {startupAccount === a.id && (
                          <Star
                            size={13}
                            fill="currentColor"
                            aria-label="Startup default"
                          />
                        )}
                        {current && <Check size={15} aria-label="Current" />}
                      </span>
                      <span className="truncate">{a.email}</span>
                      {usage?.limit && +usage.limit > 0 && (
                        <progress
                          value={+usage.usage}
                          max={+usage.limit}
                          aria-label="Storage used"
                        />
                      )}
                      <small>
                        {usage?.usage != null
                          ? bytes(usage.usage) +
                            (usage.limit && +usage.limit > 0
                              ? " / " + bytes(usage.limit)
                              : "") +
                            " · "
                          : ""}
                        {a.full ? "Full Drive" : "Rivlea files only"}
                      </small>
                    </span>
                  </button>
                  <button
                    className="icon"
                    title={"Manage " + a.email}
                    aria-label={"Manage " + a.email}
                    disabled={busy}
                    onClick={() => {
                      name(a.alias || "");
                      paint(color);
                      prefer(a.id === startupAccount);
                      edit(a.id);
                    }}
                  >
                    <Settings2 size={17} />
                  </button>
                </div>
              );
            })}
            {!matches.length && <p>No accounts match this search.</p>}
          </div>
          <button className="primary" onClick={add} disabled={busy}>
            <Plus />
            Add Google account
          </button>
          <small>
            Switching updates both windows. Existing transfers continue on their
            original accounts. Shelves are shared on this PC.
          </small>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
