import { supabase, supabaseConfigured } from "./supabase";
import type { QuoteSnapshot, QuoteType } from "./clientQuote";

// Every Supabase call for the quote register (client_quotes,
// client_quote_events, issue_client_quote) goes through this file.

function requireSupabase() {
  if (!supabase || !supabaseConfigured) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
  return supabase;
}

export type QuoteEventKind = "print" | "download";

export interface IssuedQuote {
  id: string;
  quoteType: QuoteType;
  quoteNumber: number;
  /** YYYY-MM-DD, South African date of issue. */
  quoteDate: string;
  jobSheetId: string | null;
  customerName: string;
  subtotal: number;
  vatAmount: number;
  total: number;
  snapshot: QuoteSnapshot;
  createdAt: string;
}

export interface RegisterQuote extends IssuedQuote {
  printCount: number;
  downloadCount: number;
  lastPrintedAt: string | null;
}

type ClientQuoteRow = {
  id: string;
  quote_type: QuoteType;
  quote_number: number;
  quote_date: string;
  job_sheet_id: string | null;
  customer_name: string;
  subtotal: number | string;
  vat_amount: number | string;
  total: number | string;
  snapshot: QuoteSnapshot;
  created_at: string;
};

function toIssuedQuote(row: ClientQuoteRow): IssuedQuote {
  return {
    id: row.id,
    quoteType: row.quote_type,
    quoteNumber: row.quote_number,
    quoteDate: row.quote_date,
    jobSheetId: row.job_sheet_id,
    customerName: row.customer_name,
    subtotal: Number(row.subtotal),
    vatAmount: Number(row.vat_amount),
    total: Number(row.total),
    snapshot: row.snapshot,
    createdAt: row.created_at,
  };
}

/**
 * Numbers a quote (or reuses the number of an identical one already issued for
 * this job sheet and quote type) and logs the print/download, atomically.
 */
export async function issueClientQuote(
  jobSheetId: string,
  snapshot: QuoteSnapshot,
  kind: QuoteEventKind,
): Promise<IssuedQuote> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("issue_client_quote", {
    p_job_sheet_id: jobSheetId,
    p_quote_type: snapshot.quoteType,
    p_snapshot: snapshot,
    p_kind: kind,
  });
  if (error) throw error;
  return toIssuedQuote(data as ClientQuoteRow);
}

/** Logs a reprint/download of an already-issued quote from the register. */
export async function logClientQuoteEvent(quoteId: string, kind: QuoteEventKind): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from("client_quote_events").insert({ client_quote_id: quoteId, kind });
  if (error) throw error;
}

const REGISTER_PAGE_SIZE = 1000;

type RegisterRow = ClientQuoteRow & { client_quote_events: Array<{ kind: QuoteEventKind; created_at: string }> };

/** Every issued quote, newest first, with its print/download history. */
export async function fetchRegisterQuotes(): Promise<RegisterQuote[]> {
  const client = requireSupabase();
  // shortcut: loads the whole register and filters in the browser; move filters server-side once it reaches tens of thousands.
  // Paged, because the API caps one response (1,000 rows by default) and older quotes would silently vanish.
  const rows: RegisterRow[] = [];
  for (let from = 0; ; from += REGISTER_PAGE_SIZE) {
    const { data, error } = await client
      .from("client_quotes")
      .select("*, client_quote_events(kind, created_at)")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + REGISTER_PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data as RegisterRow[]));
    if (data.length < REGISTER_PAGE_SIZE) break;
  }
  return rows.map((row) => {
    const events = row.client_quote_events ?? [];
    return {
      ...toIssuedQuote(row),
      printCount: events.filter((e) => e.kind === "print").length,
      downloadCount: events.filter((e) => e.kind === "download").length,
      lastPrintedAt: events.reduce<string | null>((latest, e) => (!latest || e.created_at > latest ? e.created_at : latest), null),
    };
  });
}
