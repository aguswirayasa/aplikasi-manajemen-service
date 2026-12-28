import { describe, expect, it, vi } from "vitest";

import { runOperation } from "../lib/server/operations";
import { getCashJournal } from "../lib/server/cash-journal";
import { listCashIn, listCashOut, listReceivables, listReturns, listSales, listTopUps } from "../lib/server/queries/operations";
import { getDashboard, getReport } from "../lib/server/reports";
import { AccessDeniedError, type Actor } from "../server/access";

// Ruang lingkup 1.5: teknisi only records, updates, completes, and prints service in their branch.
const technician: Actor = { id: 3, role: "teknisi", branchId: 1 };

describe("teknisi scope", () => {
  it.each([
    "sale.create", "sale.delete", "sale.manual-debt.create",
    "topup.create", "topup.edit", "topup.delete", "wallet.refill", "wallet.correction",
    "return.create", "return.delete", "payment.delete", "debt.edit",
    "cash.manual.create", "cash.manual.delete",
    "repair.delete",
  ])("rejects %s before touching the database", async (kind) => {
    const work = vi.fn();
    await expect(runOperation(technician, kind, "key-" + kind, {}, work)).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(work).not.toHaveBeenCalled();
  });

  it.each([
    ["sales", () => listSales(technician)],
    ["top-ups", () => listTopUps(technician)],
    ["returns", () => listReturns(technician)],
    ["receivables", () => listReceivables(technician)],
    ["cash in", () => listCashIn(technician)],
    ["cash out", () => listCashOut(technician)],
    ["cash journal", () => getCashJournal(technician, { from: "2026-12-01", to: "2026-12-01" })],
    ["report", () => getReport(technician, { from: "2026-12-01", to: "2026-12-01" })],
    ["dashboard", () => getDashboard(technician)],
  ])("hides %s", async (_label, read) => {
    await expect(read()).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
