import { rowHasClient, rowHasSupplier, sheetRowsToLines, type SheetRow } from "./jobSheetRows";

// Auto-save and local backup for the job sheet editor. Pure helpers only —
// the form wires them to state; nothing here touches Supabase.

export const AUTOSAVE_DELAY_MS = 3000;

/** Everything a person can change on the job sheet form. */
export interface JobSheetFormState {
  companyId: string;
  customerNameRaw: string;
  isNewCustomer: boolean;
  selectedQboCustomerId: string | null;
  jobDescription: string;
  eventDate: string;
  rows: SheetRow[];
}

/** What's typed on a row side that doesn't count as a line yet (a quantity,
 * vendor or photo with no description or price). Saving drops it, so it is
 * never in the database — but it is still someone's unsaved work. */
function partialRowContent(rows: SheetRow[]) {
  const partial: unknown[] = [];
  rows.forEach((row, index) => {
    const client = rowHasClient(row);
    const supplier = rowHasSupplier(row);
    if (!client && row.clientQty !== 1) partial.push({ index, clientQty: row.clientQty });
    if (!supplier && (row.supplierQty !== 1 || row.vendorName !== "")) {
      partial.push({ index, supplierQty: row.supplierQty, vendorName: row.vendorName });
    }
    if (!client && !supplier && row.photoPaths.length > 0) partial.push({ index, photoPaths: row.photoPaths });
  });
  return partial.length > 0 ? partial : undefined;
}

/** Compares as equal whenever the saved sheet would be the same. Built from
 * the stored lines, not the rows: row ids are minted afresh on every load, so
 * rows never match across sessions even when nothing changed.
 *
 * With `includePartial` (the default) it also carries half-filled row content,
 * so that counts as unsaved; without, it is exactly what a save would store. */
export function formSnapshot(state: JobSheetFormState, includePartial = true): string {
  const { clientLines, expenseLines } = sheetRowsToLines(state.rows);
  return JSON.stringify({
    companyId: state.companyId,
    customerNameRaw: state.customerNameRaw,
    isNewCustomer: state.isNewCustomer,
    qboCustomerId: state.isNewCustomer ? null : state.selectedQboCustomerId,
    jobDescription: state.jobDescription,
    eventDate: state.eventDate,
    clientLines,
    expenseLines,
    partial: includePartial ? partialRowContent(state.rows) : undefined,
  });
}

/**
 * Runs `run` one at a time. A call while a run is in flight doesn't start a
 * second one in parallel: it marks exactly one more run to follow, however many
 * calls arrive meanwhile, and returns the same promise. `run` reads the latest
 * state itself, so the follow-up saves whatever is on screen by then — and
 * sees the row id the first run created, so a new sheet is inserted once.
 */
export function createSerialSaver(run: () => Promise<void>) {
  let inFlight: Promise<void> | null = null;
  let again = false;

  async function loop() {
    try {
      do {
        again = false;
        try {
          await run();
        } catch (err) {
          // A save queued behind a failed one still gets its own attempt —
          // it may be the unmount flush, with nobody left to retry it.
          if (!again) throw err;
        }
      } while (again);
    } finally {
      inFlight = null;
    }
  }

  return {
    save(): Promise<void> {
      if (inFlight) {
        again = true;
        return inFlight;
      }
      inFlight = loop();
      return inFlight;
    },
    busy: () => inFlight !== null,
  };
}

export interface JobSheetBackup {
  /** When the backup was written (ISO). */
  at: string;
  /** The database's version when these edits started, as formSnapshot. */
  base: string;
  state: JobSheetFormState;
  /** For a sheet not inserted yet: the id it will be inserted under. */
  newId?: string;
}

/**
 * What to do with a local backup when its sheet opens.
 * - "none": nothing to offer (no backup, or it matches what's saved).
 * - "restore": the backup is newer than the saved sheet.
 * - "stale": the saved sheet changed after the backup was made (another tab
 *   or device), so restoring would overwrite those changes.
 */
export function restoreDecision(
  backup: JobSheetBackup | null,
  savedSnapshot: string,
): "none" | "restore" | "stale" {
  if (!backup || formSnapshot(backup.state) === savedSnapshot) return "none";
  return backup.base === savedSnapshot ? "restore" : "stale";
}

const backupKey = (sheetId: string | undefined) => `jobSheetBackup:${sheetId ?? "new"}`;

// Storage can be full, disabled or private — a backup is a safety net, so a
// failure to write one must never break editing.
export function readBackup(sheetId: string | undefined): JobSheetBackup | null {
  try {
    const raw = localStorage.getItem(backupKey(sheetId));
    return raw ? (JSON.parse(raw) as JobSheetBackup) : null;
  } catch {
    return null;
  }
}

export function writeBackup(sheetId: string | undefined, backup: JobSheetBackup): void {
  try {
    localStorage.setItem(backupKey(sheetId), JSON.stringify(backup));
  } catch {
    // see above
  }
}

export function clearBackup(sheetId: string | undefined): void {
  try {
    localStorage.removeItem(backupKey(sheetId));
  } catch {
    // see above
  }
}
