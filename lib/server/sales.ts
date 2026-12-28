import { formatMoney, MAX_INT64, parseMoney } from "./money";
import { createLinkedCashIn } from "./cash";
import { allocateNota } from "./nota";
import { deductStock, restoreStock } from "./stock";
import {
  assertScopedBranch,
  conflict,
  notFound,
  operationKey,
  positiveId,
  positiveQuantity,
  runOperation,
  resolveWriteBranch,
  textValue,
  validation,
  type Actor,
  type Tx,
} from "./operations";

export type SaleInput = {
  branchId?: number;
  customer: string;
  items: Array<{ sparepartId: number; quantity: number }>;
  discount: string;
  paymentMode: "lunas" | "kasbon";
  paid: string;
  operationKey: string;
};

type SaleLine = { sparepartId: number; quantity: number };
type SaleResult = { id: number; receipt: string };

function checked(value: bigint, label: string): bigint {
  if (value > MAX_INT64 || value < -MAX_INT64 - 1n) conflict(`${label} melebihi batas database`);
  return value;
}

function money(value: unknown, label: string): bigint {
  if (typeof value !== "string") validation(`${label} harus berupa nominal rupiah yang valid`);
  try {
    return parseMoney(value, { field: label });
  } catch {
    validation(`${label} harus berupa nominal rupiah yang valid`);
  }
}

function aggregateItems(value: unknown): SaleLine[] {
  if (!Array.isArray(value) || value.length === 0) validation("Pilih minimal satu sparepart");
  const totals = new Map<number, number>();
  for (const line of value) {
    if (!line || typeof line !== "object") validation("Baris sparepart tidak valid");
    const sparepartId = positiveId((line as { sparepartId?: unknown }).sparepartId, "Sparepart");
    const quantity = positiveQuantity((line as { quantity?: unknown }).quantity);
    if (quantity > 2_147_483_647) validation("Jumlah sparepart terlalu besar");
    const total = (totals.get(sparepartId) ?? 0) + quantity;
    if (!Number.isSafeInteger(total) || total > 2_147_483_647) validation("Jumlah sparepart terlalu besar");
    totals.set(sparepartId, total);
  }
  return [...totals.entries()].sort(([left], [right]) => left - right).map(([sparepartId, quantity]) => ({ sparepartId, quantity }));
}

function normalizeSale(input: SaleInput): {
  branchId?: number;
  customer: string;
  items: SaleLine[];
  discount: bigint;
  paymentMode: "lunas" | "kasbon";
  paid: bigint;
  operationKey: string;
} {
  const customer = textValue(input.customer, "Nama pelanggan") as string;
  const items = aggregateItems(input.items);
  if (input.paymentMode !== "lunas" && input.paymentMode !== "kasbon") validation("Metode pembayaran tidak valid");
  const discount = money(input.discount, "Diskon");
  const paid = money(input.paid, "Pembayaran");
  return { branchId: input.branchId, customer, items, discount, paymentMode: input.paymentMode, paid, operationKey: operationKey(input.operationKey) };
}

function payloadOf(input: ReturnType<typeof normalizeSale>): Record<string, unknown> {
  return {
    branchId: input.branchId,
    customer: input.customer,
    items: input.items,
    discount: formatMoney(input.discount),
    paymentMode: input.paymentMode,
    paid: formatMoney(input.paid),
  };
}

async function createSaleWork(actor: Actor, input: ReturnType<typeof normalizeSale>, tx: Tx): Promise<SaleResult> {
  const branchId = await resolveWriteBranch(tx, actor, input.branchId);
  const ids = input.items.map((line) => line.sparepartId);
  const parts = await tx.sparepart.findMany({
    where: { id: { in: ids }, cabangId: branchId },
    select: { id: true, nama: true, hargaBeli: true, hargaJual: true },
  });
  if (parts.length !== ids.length) notFound("Sparepart tidak ditemukan");
  const byId = new Map(parts.map((part) => [part.id, part]));
  let subtotal = 0n;
  let profit = 0n;
  for (const line of input.items) {
    const part = byId.get(line.sparepartId);
    if (!part) notFound("Sparepart tidak ditemukan");
    const quantity = BigInt(line.quantity);
    subtotal = checked(subtotal + checked(part.hargaJual * quantity, "Subtotal"), "Total");
    profit = checked(profit + checked((part.hargaJual - part.hargaBeli) * quantity, "Laba"), "Laba");
  }
  if (input.discount < 0n || input.discount > subtotal) validation("Diskon tidak boleh melebihi subtotal");
  const total = checked(subtotal - input.discount, "Total");
  if (input.paymentMode === "lunas" && input.paid !== total) validation("Pembayaran lunas harus sama dengan total");
  if (input.paid < 0n || input.paid > total) validation("Pembayaran melebihi total");
  const paid = input.paymentMode === "lunas" ? total : input.paid;
  const remaining = checked(total - paid, "Sisa piutang");
  const receipt = await allocateNota(tx, branchId, "PJ");
  for (const line of input.items) await deductStock(tx, branchId, line.sparepartId, line.quantity);
  const sale = await tx.penjualan.create({
    data: {
      noNota: receipt,
      tanggal: new Date(),
      pelanggan: input.customer,
      total,
      diskon: input.discount,
      laba: checked(profit - input.discount, "Laba"),
      statusPembayaran: remaining > 0n ? "kasbon" : "lunas",
      dibayar: paid,
      sisa: remaining,
      initialPayment: paid,
      cabangId: branchId,
      userId: actor.id,
      status: "selesai",
    },
    select: { id: true },
  });
  for (const line of input.items) {
    const part = byId.get(line.sparepartId);
    if (!part) notFound("Sparepart tidak ditemukan");
    const quantity = BigInt(line.quantity);
    await tx.penjualanItem.create({
      data: {
        penjualanId: sale.id,
        sparepartId: line.sparepartId,
        jumlah: line.quantity,
        hargaBeli: part.hargaBeli,
        hargaJual: part.hargaJual,
        subtotal: checked(part.hargaJual * quantity, "Subtotal"),
        laba: checked((part.hargaJual - part.hargaBeli) * quantity, "Laba"),
      },
      select: { id: true },
    });
  }
  if (paid > 0n) {
    await createLinkedCashIn(tx, {
      branchId,
      userId: actor.id,
      amount: paid,
      description: `Penjualan ${receipt}${remaining > 0n ? " (DP Kasbon)" : " (Lunas)"}`,
      source: "sale",
      sourceId: sale.id,
    });
  }
  return { id: sale.id, receipt };
}

export async function createSale(actor: Actor, input: SaleInput): Promise<SaleResult> {
  const normalized = normalizeSale(input);
  return runOperation(actor, "sale.create", normalized.operationKey, payloadOf(normalized), (tx) => createSaleWork(actor, normalized, tx));
}

export type ManualDebtInput = {
  branchId?: number;
  customer: string;
  total: string;
  initialPayment: string;
  operationKey: string;
};

export async function createManualDebt(actor: Actor, input: ManualDebtInput): Promise<SaleResult> {
  const customer = textValue(input.customer, "Nama pelanggan") as string;
  const total = money(input.total, "Total");
  const initialPayment = money(input.initialPayment, "Pembayaran awal");
  const key = operationKey(input.operationKey);
  if (total <= 0n) validation("Total piutang harus lebih dari 0");
  if (initialPayment > total) validation("Pembayaran awal melebihi total");
  const payload = { branchId: input.branchId, customer, total: formatMoney(total), initialPayment: formatMoney(initialPayment) };
  return runOperation(actor, "sale.manual-debt.create", key, payload, async (tx) => {
    const branchId = await resolveWriteBranch(tx, actor, input.branchId);
    const receipt = await allocateNota(tx, branchId, "PJ");
    const remaining = total - initialPayment;
    const sale = await tx.penjualan.create({
      data: {
        noNota: receipt,
        tanggal: new Date(),
        pelanggan: customer,
        total,
        diskon: 0n,
        laba: 0n,
        statusPembayaran: remaining > 0n ? "kasbon" : "lunas",
        dibayar: initialPayment,
        sisa: remaining,
        initialPayment,
        cabangId: branchId,
        userId: actor.id,
        status: "selesai",
      },
      select: { id: true },
    });
    if (initialPayment > 0n) {
      await createLinkedCashIn(tx, {
        branchId,
        userId: actor.id,
        amount: initialPayment,
        description: `Piutang ${receipt} (DP Kasbon)`,
        source: "sale",
        sourceId: sale.id,
      });
    }
    return { id: sale.id, receipt };
  });
}

export async function deleteSale(actor: Actor, input: { id: number; operationKey: string }): Promise<{ id: number }> {
  const id = positiveId(input.id, "Penjualan");
  const key = operationKey(input.operationKey);
  return runOperation(actor, "sale.delete", key, { id }, async (tx) => {
    const sale = await tx.penjualan.findUnique({
      where: { id },
      select: { id: true, cabangId: true, noNota: true },
    });
    if (!sale) notFound("Penjualan tidak ditemukan");
    await assertScopedBranch(tx, actor, sale.cabangId);
    const dependentReturns = await tx.retur.count({
      where: { referensiId: sale.id, referensiTipe: "penjualan" },
    });
    if (dependentReturns > 0) conflict("Batalkan retur terkait terlebih dahulu");
    const unresolved = await tx.kasMasuk.count({
      where: {
        cabangId: sale.cabangId,
        referensiId: sale.id,
        sumber: { in: ["penjualan", "piutang"] },
        saleId: null,
      },
    });
    if (unresolved > 0) conflict("Kas penjualan lama belum memiliki tautan yang aman");
    const items = await tx.penjualanItem.findMany({ where: { penjualanId: sale.id }, select: { sparepartId: true, jumlah: true } });
    for (const item of items) await restoreStock(tx, sale.cabangId, item.sparepartId, item.jumlah);
    await tx.kasMasuk.deleteMany({ where: { saleId: sale.id } });
    const payments = await tx.pembayaranPiutang.findMany({ where: { penjualanId: sale.id }, select: { id: true } });
    for (const payment of payments) await tx.kasMasuk.deleteMany({ where: { paymentId: payment.id } });
    await tx.penjualan.delete({ where: { id: sale.id } });
    return { id: sale.id };
  });
}
