import { describe, expect, it } from "vitest";
import {
  buildQuoteSnapshot,
  defaultQuoteFields,
  formatDateDmy,
  formatDateYmd,
  letterheadFor,
  quoteTypesForCompany,
  snapshotsEqual,
  todayInJohannesburg,
} from "./clientQuote";
import { calculateJobSheetFinancials, withLineTotal } from "./feeCalculations";
import type { JobSheet, LineItemInput } from "../types";

function job(companyName: string, customerNameRaw: string, lines: Array<[string, number, number]>): JobSheet {
  const clientLines = lines.map(([description, qty, unitCost], i) =>
    withLineTotal({ id: `c${i}`, description, qty, unitCost } as LineItemInput),
  );
  const financials = calculateJobSheetFinancials({
    companyName,
    customerName: customerNameRaw,
    clientLines,
    expenseLines: [withLineTotal({ id: "e0", description: "Supplier", qty: 1, unitCost: 100 })],
  });
  return {
    ...financials,
    id: "11111111-2222-3333-4444-555555555555",
    companyId: "co",
    customerId: null,
    customerNameRaw,
    qboCustomerId: null,
    jobDescription: "Potjie pots",
    eventDate: "2026-12-20",
    status: "draft",
    clientLines,
    expenseLines: [],
    qbdEstimateTxnId: null,
    qbdInvoiceTxnId: null,
    nsaQuoteId: null,
    createdAt: "2026-12-01T08:00:00Z",
    approvedAt: null,
    syncedAt: null,
  };
}

describe("quoteTypesForCompany", () => {
  it("offers AN and NSA quotes on African Nomad sheets, Tuscany on Tuscany sheets", () => {
    expect(quoteTypesForCompany("African Nomad")).toEqual(["african_nomad", "nsa"]);
    expect(quoteTypesForCompany("Tuscany SA")).toEqual(["tuscany"]);
    expect(quoteTypesForCompany("")).toEqual([]);
  });
});

describe("buildQuoteSnapshot", () => {
  it("takes lines and totals from the job sheet calculation", () => {
    const sheet = job("Tuscany SA", "Acme", [["Potjie Pot size 2", 297, 499]]);
    const fields = defaultQuoteFields("tuscany", sheet, { billAddress: "Hex River\nRustenburg", vendorNumber: "TRT0112" });
    const snap = buildQuoteSnapshot("tuscany", sheet, fields);
    expect(snap.lines).toEqual([{ description: "Potjie Pot size 2", qty: 297, rate: 499, total: 148203 }]);
    expect(snap.totals).toEqual({ subtotal: 148203, vat: 22230.45, total: 170433.45 });
    expect(snap.fields).toMatchObject({
      customerName: "Acme",
      address: "Hex River\nRustenburg",
      rep: "Saroj Africa",
      repPhone: "0827780246",
      repEmail: "admin@tuscany-sa.co.za",
      vendorNo: "TRT0112",
      custVatNo: "",
    });
    expect(snap.letterhead.name).toBe("Tuscany Distributors (Pty) Ltd");
    expect(snap.letterhead.regNo).toBe("2022/302976/07");
  });

  it("never carries Sibanye's 2.5% onto the client's quote", () => {
    const sheet = job("African Nomad", "Sibanye Stillwater", [["Jackets", 10, 1000]]);
    expect(sheet.sibanyeRebate).toBeGreaterThan(0);
    const snap = buildQuoteSnapshot("nsa", sheet, defaultQuoteFields("nsa", sheet));
    expect(snap.totals).toEqual({ subtotal: 10000, vat: 1500, total: 11500 });
    expect(sheet.sibanyeRebate).toBe(287.5);
    expect(JSON.stringify(snap)).not.toMatch(/rebate|discount|287\.5/i);
  });

  it("puts no African Nomad details on the NSA quote", () => {
    const sheet = job("African Nomad", "Mine", [["Frames", 2, 1150]]);
    const snap = buildQuoteSnapshot("nsa", sheet, defaultQuoteFields("nsa", sheet, { billAddress: "P.O BOX 2\nRANDFONTEIN" }));
    expect(JSON.stringify(snap)).not.toMatch(/nomad|africannomad/i);
    expect(snap.fields).toMatchObject({ billTo: "P.O BOX 2\nRANDFONTEIN", shipTo: "Mine\nP.O BOX 2" });
    expect(snap.letterhead).toEqual(letterheadFor("nsa"));
  });

  it("does not number against an unsaved sheet's placeholder id", () => {
    const sheet = { ...job("African Nomad", "Mine", []), id: "draft" };
    expect(defaultQuoteFields("african_nomad", sheet).jobRef).toBe("");
  });
});

describe("snapshotsEqual", () => {
  const sheet = job("African Nomad", "Mine", [["Frames", 2, 1150]]);
  const snap = buildQuoteSnapshot("african_nomad", sheet, defaultQuoteFields("african_nomad", sheet));

  it("ignores key order, as jsonb returns it reordered", () => {
    const reordered = JSON.parse(JSON.stringify({ totals: snap.totals, lines: snap.lines, fields: snap.fields, letterhead: snap.letterhead, quoteType: snap.quoteType }));
    expect(snapshotsEqual(snap, reordered)).toBe(true);
  });

  it("sees a typed field, a line or a missing key as a different quote", () => {
    expect(snapshotsEqual(snap, { ...snap, fields: { ...snap.fields, orderNo: "PO1" } })).toBe(false);
    expect(snapshotsEqual(snap, { ...snap, lines: [...snap.lines, snap.lines[0]] })).toBe(false);
    const { orderNo: _orderNo, ...fewer } = snap.fields;
    expect(snapshotsEqual(snap, { ...snap, fields: fewer })).toBe(false);
    expect(snapshotsEqual(snap, null)).toBe(false);
  });
});

describe("quote dates", () => {
  it("formats as dd/mm/yyyy and yyyy/mm/dd without timezone shifts", () => {
    expect(formatDateDmy("2026-12-09")).toBe("09/12/2026");
    expect(formatDateYmd("2026-12-07")).toBe("2026/12/07");
    expect(formatDateYmd("2026-12-07T23:30:00Z")).toBe("2026/12/07");
  });

  it("dates by South African time", () => {
    // 23:30 UTC on the 9th is already 01:30 on the 10th in Johannesburg.
    expect(todayInJohannesburg(new Date("2026-12-09T23:30:00Z"))).toBe("2026-12-10");
    expect(todayInJohannesburg(new Date("2026-12-09T12:00:00Z"))).toBe("2026-12-09");
  });
});
