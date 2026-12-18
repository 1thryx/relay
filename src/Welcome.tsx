import { useState } from "react";
import { FolderArt, Google } from "./Art";
import {
  ArrowRight,
  ShieldCheck,
  LoaderCircle,
  Link2,
  FolderSync,
  Search,
} from "lucide-react";
import { account, call, go, pref, task, useApp, modal } from "./store";
import { useBusy } from "./ui";
import "@fontsource/roboto/latin-500.css";
export function SignIn({ welcome = false }: { welcome?: boolean }) {
  const { busy, error, run } = useBusy();
  const [details, show] = useState(false);
  const { configured } = useApp();
  return (
    <div className="signIn">
      <p className="scopeText">
        Rivlea can use files it creates and items you explicitly open with it.
        Your other Drive files stay out of view.
      </p>
      {configured ? (
        <button
          type="button"
          className="googleCTA"
          disabled={busy}
          onClick={() => run(() => account("connect", "", false))}
        >
          {busy ? <LoaderCircle className="spin" aria-hidden /> : <Google />}
          {busy ? "Continue in your browser…" : "Sign in with Google"}
        </button>
      ) : (
        <button className="primary" onClick={() => modal("account")}>
          Configure developer sign-in
        </button>
      )}
      {busy ? (
        <button
          className="subtle"
          onClick={() =>
            task(
              call("account", { action: "cancelSignIn", uid: "", full: false }),
            )
          }
        >
          Cancel sign-in
        </button>
      ) : (
        welcome && (
          <button
            className="subtle"
            onClick={() => {
              pref({ skipWelcome: true });
              go("File Tools");
            }}
          >
            Use local tools instead <ArrowRight size={16} />
          </button>
        )
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button
        className="subtle scopeLink"
        aria-expanded={details}
        onClick={() => show(!details)}
      >
        <ShieldCheck size={15} />
        How Rivlea uses your data
      </button>
      {details && (
        <div className="scopeInfo">
          <p>
            Google handles sign-in in your browser. Rivlea keeps your sign-in
            token in Windows Credential Manager. File transfers go directly to
            Google Drive. New uploads add no sharing permission by default.
            Destination folders may already be shared.
          </p>
          <p>
            Transfer history, names and local settings stay in your Windows
            profile. Disconnect in Google Accounts and revoke access in Google
            to stop future use. Support reports stay local until you choose to
            share them.
          </p>
        </div>
      )}
    </div>
  );
}
export function Welcome() {
  return (
    <div className="firstPage scroll">
      <div className="firstGrid">
        <div className="firstArt" aria-hidden="true">
          <div className="orbit">
            <div className="orbitLine"></div>
            <div className="floatSymbol sync">
              <FolderSync />
            </div>
            <div className="floatSymbol chain">
              <Link2 />
            </div>
            <div className="floatSymbol find">
              <Search />
            </div>
            <FolderArt />
          </div>
          <div className="firstReceipt">
            <span>
              <ShieldCheck size={15} />
            </span>{" "}
            Private by default
          </div>
        </div>
        <section className="firstCopy">
          <h1>Welcome to Rivlea</h1>
          <p className="firstLead">
            Upload, organize and share files from your desktop.
          </p>
          <SignIn welcome />
        </section>
      </div>
    </div>
  );
}
