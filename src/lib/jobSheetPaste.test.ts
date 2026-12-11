import { describe, expect, it } from "vitest";
import { applyClipboardGrid, parseClipboardGrid } from "./jobSheetPaste";
import { emptySheetRow, sheetRowsToLines } from "./jobSheetRows";

describe("job-sheet spreadsheet paste", () => {
  it("keeps embedded delimiters, doubled quotes and empty fields in their cells", () => {
    expect(parseClipboardGrid('"Mug\t""large""\r\nblue"\t2\t\r\nBag\t1\t0\r\n'))
      .toEqual([['Mug\t"large"\nblue', "2", ""], ["Bag", "1", "0"]]);
  });

  it.each(['"Mug\nBag', '"Mug"x\t2'])("reports malformed quoting", (text) => {
    expect(() => parseClipboardGrid(text)).toThrow(/pasted row 1/);
  });

  it("maps both sides, preserves IDs and repeats in place even with duplicate descriptions", () => {
    const grid = parseClipboardGrid("Bag\t2\tR 1,234.50\tFabric\t3\t1 100\tVendor\nBag\t1\t0");
    const existing = { ...emptySheetRow(), clientLineId: "existing", photoPaths: ["photo"] };
    const once = applyClipboardGrid([existing], grid, 0, "clientDescription");
    const twice = applyClipboardGrid(once, grid, 0, "clientDescription");
    expect(twice).toEqual(once);
    const { clientLines, expenseLines } = sheetRowsToLines(twice);
    expect(clientLines).toHaveLength(2);
    expect(clientLines[0]).toMatchObject({ id: "existing", qty: 2, unitCost: 1234.5, photoPaths: ["photo"] });
    expect(expenseLines[0]).toMatchObject({ description: "Fabric", qty: 3, unitCost: 1100, vendorName: "Vendor" });
  });

  it.each(["12,50", "oops", "0x10", "%", "1R2"])("rejects %s without applying earlier rows", (bad) => {
    const rows = [emptySheetRow()];
    const before = structuredClone(rows);
    const grid = [["Bag", "1", "20"], ["Mug", "2", bad]];
    expect(() => applyClipboardGrid(rows, grid, 0, "clientDescription")).toThrow(/unit cost in pasted row 2/);
    expect(rows).toEqual(before);
  });

  it("rejects overflow at the actual starting column", () => {
    expect(() => applyClipboardGrid([], [["Vendor", "extra"]], 0, "vendorName")).toThrow(/beyond the vendor/);
  });

  it("supports accounting values and clearing a numeric cell", () => {
    const rows = applyClipboardGrid([], [["", "(R 1,200.50)"]], 0, "supplierQty");
    expect(rows[0]).toMatchObject({ supplierQty: 0, supplierUnitCost: -1200.5 });
  });
});
