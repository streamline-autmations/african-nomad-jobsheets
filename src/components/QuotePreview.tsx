import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DocumentOverlay } from "./DocumentOverlay";
import { QuoteSheet } from "./QuoteSheets";
import {
  QUOTE_FIELDS,
  QUOTE_TYPE_LABELS,
  buildQuoteSnapshot,
  defaultQuoteFields,
  snapshotsEqual,
  todayInJohannesburg,
  type QuoteCustomerDefaults,
  type QuoteType,
} from "../lib/clientQuote";
import { downloadElementAsPdf } from "../lib/pdfDownload";
import { issueClientQuote, logClientQuoteEvent, type IssuedQuote, type QuoteEventKind } from "../lib/quoteRegister";
import { errorMessage } from "../lib/errors";
import type { JobSheet } from "../types";

type QuotePreviewProps =
  | {
      /** A quote for a job sheet: numbered on its first print/download. */
      quoteType: QuoteType;
      job: JobSheet;
      customer?: QuoteCustomerDefaults;
      onClose: () => void;
    }
  | {
      /** A quote from the register: reprinted from its snapshot under its own number. */
      issued: IssuedQuote;
      onClose: () => void;
    };

export function QuotePreview(props: QuotePreviewProps) {
  const fromJob = "job" in props ? props : null;
  const printRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<QuoteEventKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only true while the app's own print runs; otherwise the print stylesheet blanks the quote,
  // so the browser's File > Print can't produce an unnumbered or unlogged copy.
  const [printArmed, setPrintArmed] = useState(false);
  const [issued, setIssued] = useState<IssuedQuote | null>("issued" in props ? props.issued : null);
  // shortcut: typed details live only while this preview is open; the issued snapshot keeps what was printed.
  const [edits, setEdits] = useState<Record<string, string>>({});

  const snapshot = fromJob
    ? buildQuoteSnapshot(fromJob.quoteType, fromJob.job, {
        ...defaultQuoteFields(fromJob.quoteType, fromJob.job, fromJob.customer),
        ...edits,
      })
    : issued!.snapshot;
  // Any edit after issuing makes it a different quote, numbered on its next print.
  const current = issued && snapshotsEqual(issued.snapshot, snapshot) ? issued : null;

  async function run(kind: QuoteEventKind) {
    if (busy) return;
    setError(null);
    setBusy(kind);
    try {
      let quote: IssuedQuote;
      if (fromJob) {
        if (fromJob.job.id === "draft") {
          throw new Error("Save the job sheet first: quotes are numbered and filed against a saved job sheet.");
        }
        quote = await issueClientQuote(fromJob.job.id, snapshot, kind);
        // Keep the local snapshot (equal to the stored one) and render the number before printing.
        const shown = { ...quote, snapshot };
        flushSync(() => setIssued(shown));
      } else {
        quote = issued!;
        await logClientQuoteEvent(quote.id, kind);
      }
      if (kind === "print") {
        flushSync(() => setPrintArmed(true));
        // afterprint, not the line after print(): not every browser blocks inside print().
        window.addEventListener("afterprint", () => setPrintArmed(false), { once: true });
        window.print();
      } else if (printRef.current) {
        const safeCustomer = (quote.customerName || "customer").replace(/[^a-z0-9]+/gi, "-");
        await downloadElementAsPdf(printRef.current, `Quote-${quote.quoteNumber}-${safeCustomer}.pdf`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <DocumentOverlay onPrintShortcut={() => void run("print")}>
      <div className="nsa-doc-toolbar no-print">
        {/* Closing mid-print would leave window.print() to print the job sheet behind the overlay. */}
        <button type="button" className="btn-secondary" disabled={busy !== null} onClick={props.onClose}>
          Close
        </button>
        {error && <span className="banner banner-error">{error}</span>}
        <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => void run("download")}>
          {busy === "download" ? "Downloading…" : "Download PDF"}
        </button>
        <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => void run("print")}>
          {busy === "print" ? "Numbering…" : "Print / Save as PDF"}
        </button>
      </div>

      {fromJob && (
        <details className="doc-customer-panel no-print" open>
          <summary>{QUOTE_TYPE_LABELS[fromJob.quoteType]}: details printed on the quote</summary>
          {/* Locked while numbering, so what prints is exactly the snapshot that was filed. */}
          <fieldset className="form-grid quote-fields" disabled={busy !== null}>
            {QUOTE_FIELDS[fromJob.quoteType].map(({ key, label, multiline }) => (
              <label key={key} className="field">
                <span>{label}</span>
                {multiline ? (
                  <textarea
                    rows={3}
                    value={snapshot.fields[key] ?? ""}
                    onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                  />
                ) : (
                  <input
                    type="text"
                    value={snapshot.fields[key] ?? ""}
                    onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                  />
                )}
              </label>
            ))}
          </fieldset>
        </details>
      )}

      <div className={printArmed ? undefined : "quote-print-guard"}>
        <QuoteSheet
          ref={printRef}
          snapshot={snapshot}
          quoteNumber={current?.quoteNumber ?? null}
          quoteDate={current?.quoteDate ?? todayInJohannesburg()}
        />
      </div>
    </DocumentOverlay>
  );
}
