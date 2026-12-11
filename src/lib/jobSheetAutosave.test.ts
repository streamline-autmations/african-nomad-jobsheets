import { describe, expect, it } from "vitest";
import { createSerialSaver, formSnapshot, restoreDecision, type JobSheetFormState } from "./jobSheetAutosave";
import { linesToSheetRows } from "./jobSheetRows";
import type { LineItem } from "../types";

const line: LineItem = { id: "l1", description: "Mugs", qty: 10, unitCost: 25, lineTotal: 250, row: 0 };

function state(overrides: Partial<JobSheetFormState> = {}): JobSheetFormState {
  return {
    companyId: "c1",
    customerNameRaw: "Acme",
    isNewCustomer: false,
    selectedQboCustomerId: "q1",
    jobDescription: "Gifts",
    eventDate: "",
    rows: linesToSheetRows([line], []),
    ...overrides,
  };
}

describe("formSnapshot (dirty detection)", () => {
  it("matches the same sheet loaded twice, though row ids differ", () => {
    const a = state();
    const b = state();
    expect(a.rows[0].id).not.toBe(b.rows[0].id);
    expect(formSnapshot(a)).toBe(formSnapshot(b));
  });

  it("changes when a field or a line changes", () => {
    const base = formSnapshot(state());
    expect(formSnapshot(state({ jobDescription: "Other" }))).not.toBe(base);
    const rows = state().rows;
    rows[0] = { ...rows[0], clientQty: 11 };
    expect(formSnapshot(state({ rows }))).not.toBe(base);
  });

  it("counts half-filled row content as unsaved, but not as something a save stores", () => {
    const rows = state().rows;
    rows[1] = { ...rows[1], clientQty: 5 }; // a quantity with no description or price
    const partial = state({ rows });
    expect(formSnapshot(partial)).not.toBe(formSnapshot(state()));
    expect(formSnapshot(partial, false)).toBe(formSnapshot(state()));
  });

  it("ignores a stale customer id once the customer is marked new", () => {
    expect(formSnapshot(state({ isNewCustomer: true, selectedQboCustomerId: "q1" })))
      .toBe(formSnapshot(state({ isNewCustomer: true, selectedQboCustomerId: null })));
  });
});

describe("createSerialSaver", () => {
  function controlledRun() {
    const pending: (() => void)[] = [];
    let running = 0;
    let maxRunning = 0;
    let calls = 0;
    const run = () => {
      calls += 1;
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      return new Promise<void>((resolve) => pending.push(() => { running -= 1; resolve(); }));
    };
    return { run, pending, stats: () => ({ calls, maxRunning }) };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("never runs two saves at once, and queues exactly one more", async () => {
    const c = controlledRun();
    const saver = createSerialSaver(c.run);
    const first = saver.save();
    saver.save();
    saver.save();
    saver.save();
    expect(c.stats().calls).toBe(1);
    c.pending.shift()!();
    await tick();
    expect(c.stats().calls).toBe(2);
    c.pending.shift()!();
    await first;
    expect(c.stats()).toEqual({ calls: 2, maxRunning: 1 });
    expect(saver.busy()).toBe(false);
  });

  it("lets the follow-up see what the first run did (one insert for a new sheet)", async () => {
    let rowId: string | undefined;
    let inserts = 0;
    const saver = createSerialSaver(async () => {
      await tick();
      if (!rowId) {
        inserts += 1;
        rowId = "new-id";
      }
    });
    await Promise.all([saver.save(), saver.save()]); // auto-save + Save click
    expect(inserts).toBe(1);
  });

  it("still runs a save queued behind a failed one", async () => {
    const results = ["offline", "ok"];
    let calls = 0;
    const saver = createSerialSaver(async () => {
      calls += 1;
      await tick();
      if (results.shift() === "offline") throw new Error("offline");
    });
    const first = saver.save();
    saver.save(); // e.g. the unmount flush
    await expect(first).resolves.toBeUndefined();
    expect(calls).toBe(2);
  });

  it("releases after a failed run so the next save can go", async () => {
    let fail = true;
    const saver = createSerialSaver(async () => {
      if (fail) throw new Error("offline");
    });
    await expect(saver.save()).rejects.toThrow("offline");
    expect(saver.busy()).toBe(false);
    fail = false;
    await expect(saver.save()).resolves.toBeUndefined();
  });
});

describe("restoreDecision", () => {
  const saved = formSnapshot(state());
  const edited = state({ jobDescription: "Edited" });

  it("offers nothing without a backup or when it matches the saved sheet", () => {
    expect(restoreDecision(null, saved)).toBe("none");
    expect(restoreDecision({ at: "", base: saved, state: state() }, saved)).toBe("none");
  });

  it("offers a restore when the backup started from what is saved", () => {
    expect(restoreDecision({ at: "", base: saved, state: edited }, saved)).toBe("restore");
  });

  it("offers a backup holding only half-filled row content", () => {
    const rows = state().rows;
    rows[1] = { ...rows[1], vendorName: "Supplier X" };
    expect(restoreDecision({ at: "", base: saved, state: state({ rows }) }, saved)).toBe("restore");
  });

  it("flags a backup the saved sheet has moved on from", () => {
    const older = formSnapshot(state({ jobDescription: "Older" }));
    expect(restoreDecision({ at: "", base: older, state: edited }, saved)).toBe("stale");
  });
});
