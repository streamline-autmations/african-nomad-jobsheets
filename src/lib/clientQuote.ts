import { getCompanyDetails } from "./anCompany";
import { round2 } from "./feeCalculations";
import { NSA_COMPANY } from "./nsaCompany";
import type { JobSheet } from "../types";

// Pure building blocks for the client quotes printed from a job sheet. The
// snapshot is the whole printed document minus its number and date: those two
// are assigned by the issue_client_quote RPC, which reuses a number when the
// same job sheet and quote type is printed again with an identical snapshot.

export type QuoteType = "african_nomad" | "nsa" | "tuscany";

export const QUOTE_TYPE_LABELS: Record<QuoteType, string> = {
  african_nomad: "African Nomad quote",
  nsa: "NSA quote",
  tuscany: "Tuscany quote",
};

/** Which quotes a job sheet of this company may print. */
export function quoteTypesForCompany(companyName: string): QuoteType[] {
  if (companyName === "African Nomad") return ["african_nomad", "nsa"];
  if (companyName === "Tuscany SA") return ["tuscany"];
  return [];
}

export interface QuoteLetterhead {
  name: string;
  addressLines: string[];
  secondAddressLines?: string[];
  regNo?: string;
  vatRegistrationNo: string;
  email?: string;
  phone?: string;
  website?: string;
}

export interface QuoteLine {
  description: string;
  qty: number;
  rate: number;
  total: number;
}

export interface QuoteSnapshot {
  quoteType: QuoteType;
  letterhead: QuoteLetterhead;
  /** Typed customer/rep fields; `customerName` is always present. */
  fields: Record<string, string>;
  lines: QuoteLine[];
  totals: { subtotal: number; vat: number; total: number };
}

export interface QuoteField {
  key: string;
  label: string;
  multiline?: boolean;
}

export const QUOTE_FIELDS: Record<QuoteType, QuoteField[]> = {
  african_nomad: [
    { key: "customerName", label: "Customer / company" },
    { key: "contact", label: "Contact person" },
    { key: "address", label: "Address", multiline: true },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "vatNo", label: "Customer VAT no." },
    { key: "orderNo", label: "Order / PO no." },
  ],
  nsa: [
    { key: "customerName", label: "Customer name" },
    { key: "billTo", label: "Bill to", multiline: true },
    { key: "shipTo", label: "Ship to", multiline: true },
    { key: "vendorNumber", label: "Vendor Number" },
  ],
  tuscany: [
    { key: "customerName", label: "Company" },
    { key: "address", label: "Company address", multiline: true },
    { key: "rep", label: "Your Tuscany Rep" },
    { key: "repPhone", label: "Rep Contact No" },
    { key: "repEmail", label: "Rep Contact email" },
    { key: "vendorNo", label: "Vendor No." },
    { key: "custVatNo", label: "Cust VAT No." },
  ],
};

/** Details of the linked QuickBooks customer, used to prefill the fields. */
export interface QuoteCustomerDefaults {
  billAddress?: string;
  vendorNumber?: string;
}

export function letterheadFor(quoteType: QuoteType): QuoteLetterhead {
  if (quoteType === "nsa") {
    const { name, addressLines, vatRegistrationNo, email, phone } = NSA_COMPANY;
    return { name, addressLines, vatRegistrationNo, email, phone };
  }
  const c = getCompanyDetails(quoteType === "tuscany" ? "Tuscany SA" : "African Nomad");
  // Only what the quote prints: no logo URL (bundler-hashed) and no banking.
  const letterhead: QuoteLetterhead = {
    name: c.name,
    addressLines: c.addressLines,
    vatRegistrationNo: c.vatRegistrationNo,
  };
  if (c.secondAddressLines) letterhead.secondAddressLines = c.secondAddressLines;
  if (c.regNo) letterhead.regNo = c.regNo;
  if (c.email) letterhead.email = c.email;
  if (c.phone) letterhead.phone = c.phone;
  if (c.website) letterhead.website = c.website;
  return letterhead;
}

export function defaultQuoteFields(
  quoteType: QuoteType,
  job: JobSheet,
  customer: QuoteCustomerDefaults = {},
): Record<string, string> {
  const name = job.customerNameRaw;
  const address = customer.billAddress ?? "";
  const vendor = customer.vendorNumber ?? "";
  if (quoteType === "nsa") {
    return {
      customerName: name,
      billTo: address,
      shipTo: [name, address.split("\n")[0] ?? ""].filter(Boolean).join("\n"),
      vendorNumber: vendor,
    };
  }
  if (quoteType === "tuscany") {
    const rep = getCompanyDetails("Tuscany SA").rep;
    return {
      customerName: name,
      address,
      rep: rep?.name ?? "",
      repPhone: rep?.phone ?? "",
      repEmail: rep?.email ?? "",
      vendorNo: vendor,
      custVatNo: "",
    };
  }
  return {
    customerName: name,
    contact: "",
    address,
    email: "",
    phone: "",
    vatNo: "",
    orderNo: "",
    // Printed on the AN quote but not typed.
    jobRef: job.id === "draft" ? "" : job.id.slice(0, 8),
    jobDescription: job.jobDescription,
    eventDate: job.eventDate ?? "",
  };
}

/**
 * The printed quote for a job sheet. Lines and totals come straight from the
 * job sheet's own calculations (never recomputed here); the Sibanye rebate is
 * a cost and is deliberately not carried over.
 */
export function buildQuoteSnapshot(
  quoteType: QuoteType,
  job: JobSheet,
  fields: Record<string, string>,
): QuoteSnapshot {
  return {
    quoteType,
    letterhead: letterheadFor(quoteType),
    fields,
    lines: job.clientLines.map((line) => ({
      description: line.description,
      qty: line.qty,
      rate: round2(line.unitCost),
      total: round2(line.lineTotal),
    })),
    totals: {
      subtotal: round2(job.clientSubtotal),
      vat: round2(job.vatAmount),
      total: round2(job.clientTotal),
    },
  };
}

/** Deep equality that ignores object key order (jsonb returns keys reordered). */
export function snapshotsEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => snapshotsEqual(item, b[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = Object.keys(ao);
  return (
    keys.length === Object.keys(bo).length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(bo, key) && snapshotsEqual(ao[key], bo[key]))
  );
}

/** Today's date in South Africa as YYYY-MM-DD (the RPC dates quotes the same way). */
export function todayInJohannesburg(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function dateParts(isoDate: string): [string, string, string] {
  const [y = "", m = "", d = ""] = isoDate.slice(0, 10).split("-");
  return [y, m, d];
}

/** "2026-12-09" → "09/12/2026" (Tuscany). Parsed as text so no timezone shift. */
export function formatDateDmy(isoDate: string): string {
  const [y, m, d] = dateParts(isoDate);
  return `${d}/${m}/${y}`;
}

/** "2026-12-09" → "2026/12/09" (NSA, African Nomad). */
export function formatDateYmd(isoDate: string): string {
  const [y, m, d] = dateParts(isoDate);
  return `${y}/${m}/${d}`;
}
