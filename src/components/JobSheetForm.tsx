import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { CompanySelect } from "./CompanySelect";
import { JobSheetLinesGrid } from "./JobSheetLinesGrid";
import { JobSheetFiles } from "./JobSheetFiles";
import { JobSheetInternalDocument } from "./JobSheetInternalDocument";
import { JobSheetDocument } from "./JobSheetDocument";
import { withLineTotal } from "../lib/feeCalculations";
import { QUOTE_TYPE_LABELS, quoteTypesForCompany, type QuoteType } from "../lib/clientQuote";
import { linesToSheetRows, sheetRowsToLines, type SheetRow } from "../lib/jobSheetRows";
import {
  calculateJobSheetEditFinancials,
  copyJobSheet,
  fetchCommonExpenses,
  fetchCompanies,
  fetchJobSheetById,
  isJobSheetEditable,
  saveJobSheet,
  type EditableJobSheet,
  type SaveJobSheetInput,
} from "../lib/jobSheets";
import {
  AUTOSAVE_DELAY_MS,
  clearBackup,
  createSerialSaver,
  formSnapshot,
  readBackup,
  restoreDecision,
  writeBackup,
  type JobSheetBackup,
  type JobSheetFormState,
} from "../lib/jobSheetAutosave";
import {
  nsaQboCustomerLabel,
  syncAndFetchNsaQboCustomers,
  type NsaQboCustomer,
} from "../lib/nsaQboCustomers";
import type { CommonExpense, Company, JobSheet } from "../types";
import { errorMessage } from "../lib/errors";

interface JobSheetFormProps {
  /** When set, loads that existing sheet for editing instead of starting blank
   * (e.g. an AN Job Sheet created from an NSA Quote, which has no expenses yet). */
  editJobSheetId?: string | null;
  /** Shown as a banner above the form, e.g. after opening a fresh copy. */
  notice?: string | null;
  /** Called with the new draft's id once "Copy job sheet" has saved it, so
   * the caller can switch the editor over to the copy. */
  onCopied?: (id: string) => void;
}

const BLANK_SNAPSHOT = formSnapshot({
  companyId: "",
  customerNameRaw: "",
  isNewCustomer: false,
  selectedQboCustomerId: null,
  jobDescription: "",
  eventDate: "",
  rows: [],
});

interface RestoreOffer {
  backup: JobSheetBackup;
  stale: boolean;
}

/** The offer to make for a sheet's local backup, if any; drops a backup that
 * has nothing to offer. */
function restoreOfferFor(sheetId: string | undefined, savedSnapshot: string): RestoreOffer | null {
  const backup = readBackup(sheetId);
  const decision = restoreDecision(backup, savedSnapshot);
  if (!backup || decision === "none") {
    clearBackup(sheetId);
    return null;
  }
  return { backup, stale: decision === "stale" };
}

/** Lets the app header's "Copy Job Sheet" button run the same copy as the
 * form's own button, from whatever is on screen. */
export interface JobSheetFormHandle {
  copy: () => void;
}

export const JobSheetForm = forwardRef<JobSheetFormHandle, JobSheetFormProps>(function JobSheetForm(
  { editJobSheetId, notice, onCopied },
  ref,
) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [commonExpenses, setCommonExpenses] = useState<CommonExpense[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingSheet, setEditingSheet] = useState<EditableJobSheet>();
  const [companyId, setCompanyId] = useState("");
  const [customerNameRaw, setCustomerNameRaw] = useState("");
  // True means "not in QuickBooks yet, type the name" — the customer picker
  // below is the real QBO customer mirror (nsa_qbo_customers), not the old
  // customers table (that one was a QBD mirror that was never actually kept
  // in sync with anything and has been retired from this form).
  const [isNewCustomer, setIsNewCustomer] = useState(false);

  // Real customers mirrored from the connected QuickBooks Online company
  // (see api/qbo/sync-nsa-customers.ts). Linking a job sheet to one of these
  // is what lets the eventual NSA quote/invoice hand-off (ApprovalView)
  // auto-fill vendor number and address instead of retyping them.
  const [qboCustomers, setQboCustomers] = useState<NsaQboCustomer[]>([]);
  const [qboCustomersError, setQboCustomersError] = useState<string | null>(null);
  const [syncingQboCustomers, setSyncingQboCustomers] = useState(true);
  const [selectedQboCustomerId, setSelectedQboCustomerId] = useState<string | null>(null);
  const [staleCustomerNotice, setStaleCustomerNotice] = useState<string | null>(null);

  const [jobDescription, setJobDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  // The form works in sheet rows — the CLIENT and COMPANY EXPENSES columns
  // side by side, as the real spreadsheet lays them out. Split back into the
  // two arrays the database and the QBD pipeline actually store only at save
  // time; see lib/jobSheetRows.ts.
  const [rows, setRows] = useState<SheetRow[]>(() => linesToSheetRows([], []));

  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  // State lags a fast double-click; this doesn't.
  const copyInFlight = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  // What the database holds, as formSnapshot; undefined until an existing
  // sheet has loaded. On screen != this means unsaved changes.
  const [savedSnapshot, setSavedSnapshot] = useState<string | undefined>(
    editJobSheetId ? undefined : BLANK_SNAPSHOT,
  );
  const [restoreOffer, setRestoreOffer] = useState<RestoreOffer | null>(
    () => (editJobSheetId ? null : restoreOfferFor(undefined, BLANK_SNAPSHOT)),
  );
  // Mirrors of editingSheet / savedSnapshot that a save updates at once: a
  // save queued behind another runs before React re-renders, and must see
  // the row the first one inserted or a new sheet would be inserted twice.
  const sheetRef = useRef<EditableJobSheet | undefined>(undefined);
  // The id a new sheet is inserted under — see saveJobSheet's newId.
  const newIdRef = useRef<string>(crypto.randomUUID());
  const savedRef = useRef(savedSnapshot);
  // The header's Copy button sits a long way above the form's banners, so an
  // error has to come into view or the click looks like it did nothing.
  const saveErrorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (saveError) saveErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [saveError]);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [quotePreview, setQuotePreview] = useState<QuoteType | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchCompanies(), fetchCommonExpenses()])
      .then(([companiesData, expensesData]) => {
        if (cancelled) return;
        setCompanies(companiesData);
        setCommonExpenses(expensesData);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Every time this form opens, it syncs from QuickBooks for real — no
  // staleness check, no manual button. A failed sync still falls back to
  // whatever's already in the mirror rather than leaving the picker empty.
  useEffect(() => {
    let cancelled = false;
    setSyncingQboCustomers(true);
    syncAndFetchNsaQboCustomers()
      .then(({ customers, syncError }) => {
        if (cancelled) return;
        setQboCustomers(customers);
        setQboCustomersError(syncError);
      })
      .catch((err: unknown) => {
        if (!cancelled) setQboCustomersError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setSyncingQboCustomers(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!editJobSheetId) return;
    let cancelled = false;
    fetchJobSheetById(editJobSheetId)
      .then((job) => {
        if (cancelled) return;
        if (!isJobSheetEditable(job.status)) {
          throw new Error(`This job sheet is now ${job.status}. Open it in Approved Job Sheets to review its status.`);
        }
        const loaded: JobSheetFormState = {
          companyId: job.companyId,
          customerNameRaw: job.customerNameRaw,
          isNewCustomer: job.qboCustomerId === null,
          selectedQboCustomerId: job.qboCustomerId,
          jobDescription: job.jobDescription,
          eventDate: job.eventDate ?? "",
          rows: linesToSheetRows(job.clientLines, job.expenseLines),
        };
        const snapshot = formSnapshot(loaded);
        const sheet = { ...job, status: job.status };
        sheetRef.current = sheet;
        savedRef.current = snapshot;
        setEditingSheet(sheet);
        setCompanyId(loaded.companyId);
        setCustomerNameRaw(loaded.customerNameRaw);
        setIsNewCustomer(loaded.isNewCustomer);
        setSelectedQboCustomerId(loaded.selectedQboCustomerId);
        setJobDescription(loaded.jobDescription);
        setEventDate(loaded.eventDate);
        setRows(loaded.rows);
        setSavedSnapshot(snapshot);
        setRestoreOffer(restoreOfferFor(job.id, snapshot));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [editJobSheetId]);

  const editingId = editingSheet?.id;
  const editingApproved = editingSheet?.status === "approved";
  const storedCustomer = editingApproved && editingSheet.qboCustomerId ? editingSheet : null;
  const loadingEditor = Boolean(editJobSheetId && editJobSheetId !== editingId);

  // A draft reopened after QuickBooks renamed, merged or deleted its customer
  // still carries the old name and Id. The name drives the Sibanye 2.5%, and
  // a dead Id makes the QBO push fail, so bring both in line with the fresh
  // sync. Only acts on a sync that actually succeeded — on a failed sync the
  // mirror may just be stale, not the job sheet.
  useEffect(() => {
    if (editingApproved || syncingQboCustomers || loadingEditor || qboCustomersError) return;
    if (isNewCustomer || !selectedQboCustomerId || qboCustomers.length === 0) return;
    const customer = qboCustomers.find((c) => c.qboCustomerId === selectedQboCustomerId);
    if (!customer) {
      setStaleCustomerNotice(
        `"${customerNameRaw}" is no longer in QuickBooks — pick the customer again before saving.`,
      );
      setSelectedQboCustomerId(null);
      return;
    }
    const label = nsaQboCustomerLabel(customer, qboCustomers);
    if (label !== customerNameRaw) setCustomerNameRaw(label);
  }, [
    editingApproved,
    syncingQboCustomers,
    loadingEditor,
    qboCustomersError,
    isNewCustomer,
    selectedQboCustomerId,
    qboCustomers,
    customerNameRaw,
  ]);

  const selectedCompany = companies.find((c) => c.id === companyId);

  const { clientLines, expenseLines } = useMemo(() => sheetRowsToLines(rows), [rows]);

  const financials = useMemo(() => {
    return calculateJobSheetEditFinancials({
      companyId,
      companyName: selectedCompany?.name ?? "",
      customerName: customerNameRaw,
      clientLines: clientLines.map(withLineTotal),
      expenseLines: expenseLines.map(withLineTotal),
    }, editingSheet);
  }, [companyId, selectedCompany, customerNameRaw, clientLines, expenseLines, editingSheet]);

  // A print/download preview needs a full JobSheet shape, but this form
  // works from loose draft state that may not be saved yet — so this fills
  // in the fields a real saved row would have with drafty placeholders
  // rather than requiring a save first just to see what it'll look like.
  const selectedQboCustomer = qboCustomers.find((c) => c.qboCustomerId === selectedQboCustomerId);
  const draftJobSheet: JobSheet = useMemo(
    () => ({
      ...financials,
      id: editingId ?? "draft",
      companyId,
      customerId: null,
      customerNameRaw,
      qboCustomerId: selectedQboCustomerId,
      jobDescription,
      eventDate: eventDate || null,
      status: "draft",
      clientLines: clientLines.map(withLineTotal),
      expenseLines: expenseLines.map(withLineTotal),
      qbdEstimateTxnId: null,
      qbdInvoiceTxnId: null,
      nsaQuoteId: null,
      createdAt: new Date().toISOString(),
      approvedAt: null,
      syncedAt: null,
    }),
    [
      editingId,
      companyId,
      customerNameRaw,
      selectedQboCustomerId,
      jobDescription,
      eventDate,
      clientLines,
      expenseLines,
      financials,
    ],
  );

  function applyFormState(state: JobSheetFormState) {
    setCompanyId(state.companyId);
    setCustomerNameRaw(state.customerNameRaw);
    setIsNewCustomer(state.isNewCustomer);
    setSelectedQboCustomerId(state.selectedQboCustomerId);
    setStaleCustomerNotice(null);
    setJobDescription(state.jobDescription);
    setEventDate(state.eventDate);
    setRows(state.rows);
  }

  function validationError(): string | null {
    if (!selectedCompany) return "Select a company before saving.";
    if (!isNewCustomer && !selectedQboCustomerId) {
      return "Select a customer, or tick \"this customer isn't in QuickBooks yet\".";
    }
    if (isNewCustomer && !customerNameRaw.trim()) return "Type the new customer's name.";
    return null;
  }

  // What's on screen, ready for saveJobSheet / copyJobSheet.
  function formInput() {
    return {
      companyId,
      companyName: selectedCompany?.name ?? "",
      customerId: null,
      customerNameRaw,
      qboCustomerId: isNewCustomer ? null : selectedQboCustomerId,
      jobDescription,
      eventDate: eventDate || null,
      clientLines: clientLines.map(withLineTotal),
      expenseLines: expenseLines.map(withLineTotal),
    };
  }

  const formState: JobSheetFormState = useMemo(
    () => ({
      companyId,
      customerNameRaw,
      isNewCustomer,
      selectedQboCustomerId,
      jobDescription,
      eventDate,
      rows,
    }),
    [companyId, customerNameRaw, isNewCustomer, selectedQboCustomerId, jobDescription, eventDate, rows],
  );
  const currentSnapshot = useMemo(() => formSnapshot(formState), [formState]);
  const dirty = savedSnapshot !== undefined && currentSnapshot !== savedSnapshot;
  const invalid = validationError();
  // Approved sheets feed QuickBooks, so they only ever save on an explicit
  // click. A pending restore offer also holds auto-save, or it would save over
  // the edits being offered back.
  const autoSaveBlocked =
    editingApproved || Boolean(restoreOffer) || loadingEditor || savedSnapshot === undefined;

  // Read by saves that run after this render: a queued save, and the flush
  // when the form unmounts.
  const latest = useRef<
    | {
        input: SaveJobSheetInput;
        state: JobSheetFormState;
        snapshot: string;
        invalid: string | null;
        autoSaveBlocked: boolean;
      }
    | undefined
  >(undefined);
  latest.current = { input: formInput(), state: formState, snapshot: currentSnapshot, invalid, autoSaveBlocked };

  // Every save — Save, Copy's first save, auto-save — goes through this one
  // queue, so two never run at once and a new sheet is inserted exactly once.
  const [saver] = useState(() =>
    createSerialSaver(async () => {
      const now = latest.current;
      const existing = sheetRef.current;
      if (!now || now.invalid || savedRef.current === undefined) return;
      // What this save stores — half-filled row content isn't, so it stays unsaved.
      const target = formSnapshot(now.state, false);
      if (target === savedRef.current) return;
      setSaving(true);
      try {
        const saved = await saveJobSheet(now.input, existing, existing ? undefined : newIdRef.current);
        const sheet: EditableJobSheet = { ...saved, status: existing?.status ?? "draft" };
        sheetRef.current = sheet;
        savedRef.current = target;
        setEditingSheet(sheet);
        setSavedSnapshot(target);
        setSavedAt(new Date());
        setSaveError(null);
        if (!existing) {
          // From here on its backup lives under its id. Only drop the "new"
          // backup if it is this sheet's — another tab may own it.
          if (readBackup(undefined)?.newId === sheet.id) clearBackup(undefined);
          // Edits made during the insert: if this editor has unmounted, its
          // backup effect can no longer move them under the new id.
          const after = latest.current;
          if (after && after.snapshot !== target) {
            writeBackup(sheet.id, { at: new Date().toISOString(), base: target, state: after.state });
          }
        }
      } finally {
        setSaving(false);
      }
    }),
  );

  const autoSave = useCallback(() => {
    // During a copy, pending edits belong to the copy, not the original.
    if (latest.current?.autoSaveBlocked || copyInFlight.current) return;
    saver.save().catch((err: unknown) => setSaveError(errorMessage(err)));
  }, [saver]);

  useEffect(() => {
    if (!dirty || invalid || autoSaveBlocked) return;
    const timer = setTimeout(autoSave, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentSnapshot, dirty, invalid, autoSaveBlocked, autoSave]);

  // Leaving the tab, or the app going to the background (phones kill
  // background tabs), saves now rather than in three seconds.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") autoSave();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      autoSave();
    };
  }, [autoSave]);

  // Anything not in the database yet — an invalid new sheet, an approved
  // sheet, a failed or offline save — is kept on this device until saved.
  useEffect(() => {
    if (savedSnapshot === undefined || restoreOffer) return;
    if (dirty) {
      writeBackup(editingId, {
        at: new Date().toISOString(),
        base: savedSnapshot,
        state: formState,
        newId: editingId ? undefined : newIdRef.current,
      });
    }
    else clearBackup(editingId);
  }, [dirty, editingId, formState, savedSnapshot, restoreOffer]);

  const unsaved = dirty || saving;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  async function handleSave() {
    setSaveError(null);
    if (invalid) {
      setSaveError(invalid);
      return;
    }
    try {
      await saver.save();
    } catch (err) {
      setSaveError(errorMessage(err));
    }
  }

  // Copies what's on screen — including edits not saved yet, which then live
  // in the copy only; the original keeps whatever it was last saved with. A
  // sheet that was never saved is saved as a draft first, so "copy" always
  // leaves two job sheets behind: the original and the copy.
  async function handleCopy() {
    if (loadingEditor || loadError || copyInFlight.current) return;
    setSaveError(null);

    if (invalid) {
      setSaveError(invalid);
      return;
    }

    const who = customerNameRaw || "this customer";
    const confirmed = window.confirm(
      editingId
        ? `Copy this job sheet for ${who}? A new draft copy will be created and opened.`
        : `This job sheet for ${who} isn't saved yet. Save it as a draft and make a copy of it? ` +
            "The copy will be opened.",
    );
    if (!confirmed) return;

    const { input } = latest.current!;
    copyInFlight.current = true;
    setCopying(true);
    try {
      // Through the save queue: if an auto-save is already inserting this
      // sheet, this waits for it rather than inserting a second row.
      if (!sheetRef.current) await saver.save();
      const copy = await copyJobSheet(input);
      // The edits went into the copy; don't let the unmount flush or a local
      // backup put them into the original as well.
      latest.current!.autoSaveBlocked = true;
      clearBackup(sheetRef.current?.id);
      onCopied?.(copy.id);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      copyInFlight.current = false;
      setCopying(false);
    }
  }

  useImperativeHandle(ref, () => ({ copy: () => void handleCopy() }));

  if (loadError) {
    return (
      <div className="banner banner-error">
        Couldn&apos;t load the editor: {loadError}
      </div>
    );
  }

  if (loadingEditor) {
    return <p>Loading job sheet…</p>;
  }

  return (
    <div className="job-sheet-form">
      {notice && <div className="banner banner-success">{notice}</div>}
      {restoreOffer && (
        <div className="banner banner-warning" role="alert">
          <p>
            This device has unsaved changes to this job sheet from{" "}
            {new Date(restoreOffer.backup.at).toLocaleString()}.
            {restoreOffer.stale &&
              " The saved job sheet has changed since then — restoring replaces those changes once you save."}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                // A restored new sheet keeps the id its first editor may
                // already be inserting, so the two can't make two rows.
                if (restoreOffer.backup.newId && !sheetRef.current) {
                  newIdRef.current = restoreOffer.backup.newId;
                }
                applyFormState(restoreOffer.backup.state);
                setRestoreOffer(null);
              }}
            >
              Restore unsaved changes
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                clearBackup(editingId);
                setRestoreOffer(null);
              }}
            >
              Discard
            </button>
          </div>
        </div>
      )}
      {editingApproved ? (
        <div className="banner banner-warning">
          Editing an approved job sheet. Changes apply to the internal sheet only. Existing
          NSA documents and QuickBooks records, including pending Desktop entries, keep their original values.
        </div>
      ) : editingId && (
        <div className="banner">Editing an existing draft — changes replace what&apos;s there.</div>
      )}

      {/* Locked while a copy runs (edits would land in neither sheet) and while
          a restore offer waits (edits would be neither saved nor backed up). */}
      <fieldset disabled={copying || Boolean(restoreOffer)} style={{ display: "contents" }}>
      <div className="form-section-heading">
        <h3>Job details</h3>
        {!editingApproved && (
          <p className="section-description">
            The job description becomes the Job name in QuickBooks.
          </p>
        )}
      </div>

      <div className="form-grid">
        <CompanySelect companies={companies} value={companyId} onChange={setCompanyId} />

        <div className="field">
          <span>Customer</span>

          {!isNewCustomer && (
            <select
              value={selectedQboCustomerId ?? ""}
              onChange={(e) => {
                const id = e.target.value;
                const customer = qboCustomers.find((c) => c.qboCustomerId === id);
                const name = storedCustomer?.qboCustomerId === id
                  ? storedCustomer.customerNameRaw
                  : customer && nsaQboCustomerLabel(customer, qboCustomers);
                if (name === undefined) return;
                setStaleCustomerNotice(null);
                setSelectedQboCustomerId(id);
                setCustomerNameRaw(name);
              }}
              required
            >
              <option value="" disabled>
                {syncingQboCustomers ? "Syncing from QuickBooks…" : "Select a customer…"}
              </option>
              {storedCustomer && (
                <option value={storedCustomer.qboCustomerId ?? ""}>{storedCustomer.customerNameRaw}</option>
              )}
              {qboCustomers.filter((customer) => customer.qboCustomerId !== storedCustomer?.qboCustomerId).map((customer) => (
                <option key={customer.qboCustomerId} value={customer.qboCustomerId}>
                  {nsaQboCustomerLabel(customer, qboCustomers)}
                </option>
              ))}
            </select>
          )}

          {isNewCustomer && (
            <input
              type="text"
              placeholder="Type the new customer's name"
              value={customerNameRaw}
              onChange={(e) => setCustomerNameRaw(e.target.value)}
              required
            />
          )}

          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={isNewCustomer}
              onChange={(e) => {
                setIsNewCustomer(e.target.checked);
                setSelectedQboCustomerId(null);
                setCustomerNameRaw("");
              }}
            />
            This customer isn&apos;t in QuickBooks yet
          </label>

          {!isNewCustomer && (
            <p className="field-hint">
              {qboCustomers.length === 0
                ? "No customers synced from QuickBooks yet."
                : `${qboCustomers.length} customer(s) from QuickBooks.`}{" "}
              Vendor number and address on a later NSA quote/invoice auto-fill from whichever
              customer is picked here.
            </p>
          )}
          {staleCustomerNotice && !isNewCustomer && (
            <div className="banner banner-error">{staleCustomerNotice}</div>
          )}
          {qboCustomersError && <div className="banner banner-error">{qboCustomersError}</div>}
        </div>

        <label className="field">
          <span>Job description</span>
          <input
            type="text"
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            placeholder="e.g. Corporate gifting — Q3 site visit"
          />
        </label>

        <label className="field">
          <span>Event date</span>
          <input
            type="date"
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
          />
        </label>
      </div>

      <JobSheetLinesGrid
        rows={rows}
        onChange={setRows}
        financials={financials}
        // A saved sheet keeps its line files until the removal is saved — and
        // an orphaned object is cheaper than a saved line pointing at nothing.
        preservePhotoFiles={Boolean(editingId)}
        descriptionSuggestions={commonExpenses.map((e) => e.label)}
        companyName={selectedCompany?.name ?? ""}
      />
      </fieldset>

      {/* The sheet's own footer carries the numbers staff read. This is the
          rest of the cascade — real, but not part of the spreadsheet face, so
          it stays folded away rather than sitting between the grid and the
          save button. */}
      <details className="job-sheet-breakdown">
        <summary>Full breakdown</summary>
        <div className="financial-grid">
          <span>Client subtotal</span>
          <strong>R {financials.clientSubtotal.toFixed(2)}</strong>

          <span>VAT (15%)</span>
          <strong>R {financials.vatAmount.toFixed(2)}</strong>

          <span>Client total (incl. VAT)</span>
          <strong>R {financials.clientTotal.toFixed(2)}</strong>

          <span>Supplier expenses</span>
          <strong>R {financials.expenseTotal.toFixed(2)}</strong>

          {financials.sibanyeRebate > 0 && (
            <>
              <span>Sibanye 2.5%</span>
              <strong>R {financials.sibanyeRebate.toFixed(2)}</strong>
            </>
          )}

          <span>Gross profit</span>
          <strong>R {financials.grossProfit.toFixed(2)}</strong>

          {selectedCompany?.name === "African Nomad" && (
            <>
              <span>NSA fee (10%)</span>
              <strong>R {financials.nsaFee.toFixed(2)}</strong>
            </>
          )}
          {selectedCompany?.name === "Tuscany SA" && (
            <>
              <span>Silent partner fee (10%)</span>
              <strong>R {financials.tuscanyFee.toFixed(2)}</strong>
            </>
          )}

          <span>Net profit</span>
          <strong>R {financials.netProfit.toFixed(2)}</strong>
        </div>
      </details>

      <JobSheetFiles jobSheetId={editingId} />

      <div className="form-actions">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setShowPrintPreview(true)}
        >
          Print job sheet
        </button>
        {quoteTypesForCompany(selectedCompany?.name ?? "").map((type) => (
          <button key={type} type="button" className="btn-secondary" onClick={() => setQuotePreview(type)}>
            {QUOTE_TYPE_LABELS[type]}
          </button>
        ))}
        <button
          type="button"
          className="btn-secondary"
          disabled={copying}
          onClick={handleCopy}
        >
          {copying ? "Copying…" : "Copy job sheet"}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={copying}
          onClick={handleSave}
        >
          {editingId ? "Save changes" : "Save draft"}
        </button>
        <p
          ref={saveErrorRef}
          className={saveError && !saving ? "field-note sheet-photo-error" : "field-note"}
          role="status"
        >
          {saving
            ? "Saving…"
            : saveError ??
              (dirty
                ? "Unsaved changes"
                : savedAt
                  ? `All changes saved ${savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}`
                  : "")}
        </p>
      </div>

      {showPrintPreview && (
        <JobSheetInternalDocument
          job={draftJobSheet}
          companyName={selectedCompany?.name ?? ""}
          onClose={() => setShowPrintPreview(false)}
        />
      )}

      {quotePreview && (
        <JobSheetDocument
          job={draftJobSheet}
          companyName={selectedCompany?.name ?? ""}
          customerAddress={selectedQboCustomer?.billAddress}
          quoteType={quotePreview}
          customer={selectedQboCustomer}
          onClose={() => setQuotePreview(null)}
        />
      )}
    </div>
  );
});
