import { emptySheetRow, type SheetRow } from "./jobSheetRows";

// Derived prices and markup consume no clipboard columns.
export const pasteColumns = [
  "clientDescription", "clientQty", "clientExcl", "supplierDescription",
  "supplierQty", "supplierExcl", "vendorName",
] as const;

/** Excel plain-text clipboard format: tab-separated cells with doubled quotes
 * inside quoted fields. A final record separator terminates the last row. */
export function parseClipboardGrid(text: string): string[][] {
  const input = text.replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (input[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "\t" || char === "\n") {
      row.push(cell);
      cell = "";
      closed = false;
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (closed) {
      throw new Error(`Unexpected text after a closing quote in pasted row ${rows.length + 1}.`);
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error(`Missing closing quote in pasted row ${rows.length + 1}.`);
  if (!input.endsWith("\n") || !rows.length) rows.push([...row, cell]);
  return rows;
}

function pastedNumber(raw: string, row: number, label: string): number {
  if (raw === "") return 0;
  const accounting = raw.startsWith("(") && raw.endsWith(")");
  const body = accounting ? raw.slice(1, -1).trim() : raw;
  // A comma separates thousands. Reject ambiguous decimals such as "12,50".
  const match = /^(?:R\s*)?([+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:\.\d*)?|\.\d+))$/.exec(body);
  const digits = match?.[1] ?? "";
  const number = digits ? Number(digits.replace(/[,\s]/g, "")) : NaN;
  if (!Number.isFinite(number) || (accounting && /^[+-]/.test(digits))) {
    throw new Error(`Invalid ${label} in pasted row ${row}. Use a number such as 1234.50.`);
  }
  return accounting ? -number : number;
}

export function applyClipboardGrid(
  rows: SheetRow[], grid: string[][], startRow: number, startColumn: typeof pasteColumns[number],
): SheetRow[] {
  const offset = pasteColumns.indexOf(startColumn);
  const next = [...rows];
  grid.forEach((cells, i) => {
    if (cells.length > pasteColumns.length - offset) {
      throw new Error(`Pasted row ${i + 1} extends beyond the vendor column.`);
    }
    const index = startRow + i;
    const row = { ...(next[index] ?? emptySheetRow()) };
    cells.forEach((cell, c) => {
      const value = cell.trim();
      const col = pasteColumns[offset + c];
      switch (col) {
        case "clientQty":
        case "supplierQty":
          row[col] = pastedNumber(value, i + 1, "quantity");
          break;
        case "clientExcl":
        case "supplierExcl":
          row[col === "clientExcl" ? "clientUnitCost" : "supplierUnitCost"] =
            pastedNumber(value, i + 1, "unit cost");
          break;
        default:
          row[col] = value;
      }
    });
    next[index] = row;
  });
  return next;
}
