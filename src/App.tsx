import { useRef, useState } from "react";
import { JobSheetForm, type JobSheetFormHandle } from "./components/JobSheetForm";
import { ApprovalView } from "./components/ApprovalView";
import { NsaQuoteForm } from "./components/NsaQuoteForm";
import { NsaQuoteList } from "./components/NsaQuoteList";
import { QuoteRegister } from "./components/QuoteRegister";
import { supabaseConfigured } from "./lib/supabase";

type Tab = "new" | "approvals" | "nsa-new" | "nsa-quotes" | "quotes";

const COPY_NOTICE =
  "Copied as a new draft — you're now editing the copy. The original is unchanged.";

export default function App() {
  const [tab, setTab] = useState<Tab>("new");
  // Bumped after saving a new NSA quote so NsaQuoteList refetches when the
  // user switches to it, without the two components needing to share state.
  const [nsaQuoteListKey, setNsaQuoteListKey] = useState(0);
  // Set by Approvals' "Edit" button, read by JobSheetForm to load that sheet
  // instead of starting blank.
  const [editJobSheetId, setEditJobSheetId] = useState<string | null>(null);
  // Bumped by "New Job Sheet" so it always opens a blank sheet — a saved new
  // sheet stays open in the editor, under the same key, until then.
  const [newSheetCount, setNewSheetCount] = useState(0);
  // Shown above the form when it opens — e.g. to say it's now on a copy,
  // which otherwise looks identical to the original.
  const [editNotice, setEditNotice] = useState<string | null>(null);
  const jobSheetFormRef = useRef<JobSheetFormHandle>(null);

  function openInEditor(id: string, notice: string | null = null) {
    setEditJobSheetId(id);
    setEditNotice(notice);
    setTab("new");
  }

  return (
    <div className={`app-shell${tab === "new" ? " app-shell-wide" : ""}`}>
      <header className="app-header">
        <h1>African Nomad — Job Sheets</h1>
        <nav className="app-nav">
          <button
            type="button"
            className={tab === "new" ? "active" : ""}
            onClick={() => {
              setEditJobSheetId(null);
              setEditNotice(null);
              setNewSheetCount((n) => n + 1);
              setTab("new");
            }}
          >
            New Job Sheet
          </button>
          {tab === "new" && (
            <button type="button" onClick={() => jobSheetFormRef.current?.copy()}>
              Copy Job Sheet
            </button>
          )}
          <button
            type="button"
            className={tab === "approvals" ? "active" : ""}
            onClick={() => setTab("approvals")}
          >
            Approved Job Sheets
          </button>
          <button
            type="button"
            className={tab === "nsa-new" ? "active" : ""}
            onClick={() => setTab("nsa-new")}
          >
            New NSA Quote
          </button>
          <button
            type="button"
            className={tab === "nsa-quotes" ? "active" : ""}
            onClick={() => setTab("nsa-quotes")}
          >
            NSA Quotes
          </button>
          <button
            type="button"
            className={tab === "quotes" ? "active" : ""}
            onClick={() => setTab("quotes")}
          >
            Quotes
          </button>
        </nav>
      </header>

      <main className="app-main">
        {!supabaseConfigured && (
          <div className="banner banner-error">
            Supabase isn&apos;t configured — set VITE_SUPABASE_URL and
            VITE_SUPABASE_ANON_KEY in your .env.local.
          </div>
        )}
        {tab === "new" && (
          <JobSheetForm
            key={editJobSheetId ?? `new-${newSheetCount}`}
            ref={jobSheetFormRef}
            editJobSheetId={editJobSheetId}
            notice={editNotice}
            onCopied={(id) => openInEditor(id, COPY_NOTICE)}
          />
        )}
        {tab === "approvals" && (
          <ApprovalView
            onEditJobSheet={(id) => openInEditor(id)}
            onJobSheetCopied={(id) => openInEditor(id, COPY_NOTICE)}
          />
        )}
        {tab === "nsa-new" && (
          <NsaQuoteForm
            onSaved={() => {
              setNsaQuoteListKey((k) => k + 1);
              setTab("nsa-quotes");
            }}
          />
        )}
        {tab === "nsa-quotes" && <NsaQuoteList key={nsaQuoteListKey} />}
        {tab === "quotes" && <QuoteRegister />}
      </main>

      <footer className="app-footer">
        <a href="mailto:admin@africannomad.co.za">Support: admin@africannomad.co.za</a>
        <span aria-hidden="true"> · </span>
        <a href="/legal/privacy.html" target="_blank" rel="noreferrer">
          Privacy Policy
        </a>
        <span aria-hidden="true"> · </span>
        <a href="/legal/eula.html" target="_blank" rel="noreferrer">
          Terms
        </a>
      </footer>
    </div>
  );
}
