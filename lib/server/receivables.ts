import { formatMoney, MAX_INT64, parseMoney } from "./money";
import { createLinkedCashIn } from "./cash";
import {
  assertScopedBranch,
  conflict,
  notFound,
  operationKey,
  positiveId,
  runOperation,
  textValue,
  validation,
  type Actor,
  type Tx,
} from "./operations";

export type PaymentInput = { id?: number; saleId: number; amount: string; operationKey: string };
type PaymentResult = { id: number };

function money(value: unknown, label: string, allowZero = false): bigint {
  if (typeof value !== "string") validation(label + " harus berupa nominal rupiah yang valid");
  try {
    const amount = parseMoney(value, { field: label });
    if (amount < 0n || (!allowZero && amount === 0n) || amount > MAX_INT64) throw new Error();
    return amount;
  } catch {
    validation(label + " harus berupa nominal positif");
  }
}
async function paymentRows(tx: Tx, saleId: number): Promise<bigint> {
  const rows = await tx.pembayaranPiutang.findMany({ where: { penjualanId: saleId }, select: { nominal: true } });
  return rows.reduce((sum, row) => sum + row.nominal, 0n);
}

async function updateDebtState(tx: Tx, saleId: number, total?: bigint, initialPayment?: bigint): Promise<{ total: bigint; initialPayment: bigint; paid: bigint; remaining: bigint }> {
  const sale = await tx.penjualan.findUnique({ where: { id: saleId }, select: { total: true, initialPayment: true } });
  if (!sale) notFound("Piutang tidak ditemukan");
  const effectiveTotal = total ?? sale.total;
  const effectiveInitial = initialPayment ?? sale.initialPayment;
  const history = await paymentRows(tx, saleId);
  const paid = effectiveInitial + history;
  if (effectiveTotal < 0n || effectiveInitial < 0n || paid < 0n || paid > MAX_INT64 || paid > effectiveTotal) conflict("Total pembayaran melebihi total piutang");
  const remaining = effectiveTotal - paid;
  await tx.penjualan.update({
    where: { id: saleId },
    data: {
      total: effectiveTotal,
      initialPayment: effectiveInitial,
      dibayar: paid,
      sisa: remaining,
      statusPembayaran: remaining > 0n ? "kasbon" : "lunas",
    },
    select: { id: true },
  });
  return { total: effectiveTotal, initialPayment: effectiveInitial, paid, remaining };
}

async function linkedSaleCash(tx: Tx, saleId: number): Promise<{ id: number; origin: string; nominal: bigint } | null> {
  return tx.kasMasuk.findUnique({ where: { saleId }, select: { id: true, origin: true, nominal: true } });
}

export async function savePayment(actor: Actor, input: PaymentInput): Promise<PaymentResult> {
  const saleId = positiveId(input.saleId, "Penjualan");
  const id = input.id === undefined ? undefined : positiveId(input.id, "Pembayaran");
  const amount = money(input.amount, "Nominal pembayaran");
  const key = operationKey(input.operationKey);
  return runOperation(actor, id === undefined ? "payment.create" : "payment.edit", key, {
    id,
    saleId,
    amount: formatMoney(amount),
  }, async (tx) => {
    const sale = await tx.penjualan.findUnique({
      where: { id: id === undefined ? saleId : saleId },
      select: { id: true, cabangId: true, total: true, initialPayment: true, sisa: true, status: true },
    });
    if (!sale) notFound("Piutang tidak ditemukan");
    await assertScopedBranch(tx, actor, sale.cabangId);
    if (sale.status !== "selesai") conflict("Piutang tidak dapat menerima pembayaran");
    if (id === undefined) {
      const history = await paymentRows(tx, sale.id);
      const remaining = sale.total - sale.initialPayment - history;
      if (remaining <= 0n || amount > remaining) conflict("Nominal pembayaran melebihi sisa piutang");
      const guarded = await tx.penjualan.updateMany({
        where: { id: sale.id, sisa: remaining, status: "selesai" },
        data: { dibayar: { increment: amount }, sisa: { decrement: amount } },
      });
      if (guarded.count !== 1) conflict("Piutang berubah oleh transaksi lain");
      const payment = await tx.pembayaranPiutang.create({
        data: { penjualanId: sale.id, tanggal: new Date(), nominal: amount, userId: actor.id },
        select: { id: true },
      });
      await createLinkedCashIn(tx, {
        branchId: sale.cabangId,
        userId: actor.id,
        amount,
        description: `Pembayaran Piutang ${sale.id}`,
        source: "payment",
        sourceId: payment.id,
      });
      await updateDebtState(tx, sale.id);
      return { id: payment.id };
    }
    const payment = await tx.pembayaranPiutang.findUnique({
      where: { id },
      select: { id: true, penjualanId: true, nominal: true },
    });
    if (!payment || payment.penjualanId !== sale.id) notFound("Pembayaran piutang tidak ditemukan");
    const old = payment.nominal;
    const history = await paymentRows(tx, sale.id);
    const currentRemaining = sale.total - sale.initialPayment - history;
    const otherPaid = sale.total - currentRemaining - old;
    if (otherPaid + amount > sale.total) conflict("Nominal pembayaran melebihi total piutang");
    const delta = amount - old;
    if (delta > 0n) {
      const guarded = await tx.penjualan.updateMany({
        where: { id: sale.id, sisa: currentRemaining, status: "selesai" },
        data: { dibayar: { increment: delta }, sisa: { decrement: delta } },
      });
      if (guarded.count !== 1) conflict("Piutang berubah oleh transaksi lain");
    } else if (delta < 0n) {
      const guarded = await tx.penjualan.updateMany({
        where: { id: sale.id, sisa: currentRemaining, status: "selesai" },
        data: { dibayar: { decrement: -delta }, sisa: { increment: -delta } },
      });
      if (guarded.count !== 1) conflict("Piutang berubah oleh transaksi lain");
    }
    await tx.pembayaranPiutang.update({ where: { id }, data: { nominal: amount, userId: actor.id }, select: { id: true } });
    const cash = await tx.kasMasuk.findUnique({ where: { paymentId: id }, select: { id: true, origin: true } });
    if (!cash || cash.origin !== "payment") conflict("Kas pembayaran belum memiliki tautan yang aman");
    await tx.kasMasuk.update({ where: { id: cash.id }, data: { nominal: amount, userId: actor.id, keterangan: `Pembayaran Piutang ${sale.id}` }, select: { id: true } });
    await updateDebtState(tx, sale.id);
    return { id };
  });
}

export async function deletePayment(actor: Actor, input: { id: number; operationKey: string }): Promise<PaymentResult> {
  const id = positiveId(input.id, "Pembayaran");
  return runOperation(actor, "payment.delete", operationKey(input.operationKey), { id }, async (tx) => {
    const payment = await tx.pembayaranPiutang.findUnique({
      where: { id },
      select: { id: true, penjualanId: true, nominal: true, penjualan: { select: { cabangId: true, status: true } } },
    });
    if (!payment) notFound("Pembayaran piutang tidak ditemukan");
    await assertScopedBranch(tx, actor, payment.penjualan.cabangId);
    if (payment.penjualan.status !== "selesai") conflict("Pembayaran tidak dapat dihapus");
    const sale = await tx.penjualan.findUnique({ where: { id: payment.penjualanId }, select: { sisa: true } });
    if (!sale) notFound("Piutang tidak ditemukan");
    const guarded = await tx.penjualan.updateMany({
      where: { id: payment.penjualanId, sisa: sale.sisa, status: "selesai" },
      data: { dibayar: { decrement: payment.nominal }, sisa: { increment: payment.nominal } },
    });
    if (guarded.count !== 1) conflict("Piutang berubah oleh transaksi lain");
    const cash = await tx.kasMasuk.findUnique({ where: { paymentId: id }, select: { id: true, origin: true } });
    if (!cash || cash.origin !== "payment") conflict("Kas pembayaran belum memiliki tautan yang aman");
    await tx.kasMasuk.delete({ where: { id: cash.id } });
    await tx.pembayaranPiutang.delete({ where: { id } });
    await updateDebtState(tx, payment.penjualanId);
    return { id };
  });
}

export type DebtEditInput = {
  id: number;
  customer: string;
  total: string;
  initialPayment: string;
  operationKey: string;
};

export async function editDebt(actor: Actor, input: DebtEditInput): Promise<{ id: number }> {
  const id = positiveId(input.id, "Piutang");
  const customer = textValue(input.customer, "Nama pelanggan") as string;
  const total = money(input.total, "Total piutang");
  const initialPayment = money(input.initialPayment, "Pembayaran awal", true);
  const key = operationKey(input.operationKey);
  return runOperation(actor, "debt.edit", key, {
    id,
    customer,
    total: formatMoney(total),
    initialPayment: formatMoney(initialPayment),
  }, async (tx) => {
    const sale = await tx.penjualan.findUnique({
      where: { id },
      select: { id: true, cabangId: true, total: true, initialPayment: true, status: true },
    });
    if (!sale) notFound("Piutang tidak ditemukan");
    await assertScopedBranch(tx, actor, sale.cabangId);
    if (sale.status !== "selesai") conflict("Piutang tidak dapat diubah");
    const itemCount = await tx.penjualanItem.count({ where: { penjualanId: id } });
    if (itemCount > 0 && total !== sale.total) conflict("Total penjualan berisi item tidak dapat diubah");
    const history = await paymentRows(tx, id);
    if (initialPayment + history > total) conflict("Pembayaran awal melebihi sisa piutang");
    if (initialPayment !== sale.initialPayment) {
      const unresolved = await tx.kasMasuk.count({
        where: {
          cabangId: sale.cabangId,
          referensiId: id,
          sumber: { in: ["penjualan", "piutang"] },
          origin: "legacy_unresolved",
          saleId: null,
        },
      });
      if (unresolved > 0) conflict("Kas pembayaran awal lama belum memiliki tautan yang aman");
    }
    await tx.penjualan.update({
      where: { id },
      data: { pelanggan: customer },
      select: { id: true },
    });
    const cash = await linkedSaleCash(tx, id);
    if (initialPayment > 0n) {
      if (cash && cash.origin === "sale") {
        await tx.kasMasuk.update({ where: { id: cash.id }, data: { nominal: initialPayment, userId: actor.id, keterangan: `Piutang ${id} (DP Kasbon)` }, select: { id: true } });
      } else if (!cash) {
        await createLinkedCashIn(tx, { branchId: sale.cabangId, userId: actor.id, amount: initialPayment, description: `Piutang ${id} (DP Kasbon)`, source: "sale", sourceId: id });
      } else {
        conflict("Kas pembayaran awal belum memiliki tautan yang aman");
      }
    } else if (cash) {
      if (cash.origin !== "sale") conflict("Kas pembayaran awal belum memiliki tautan yang aman");
      await tx.kasMasuk.delete({ where: { id: cash.id } });
    }
    await updateDebtState(tx, id, total, initialPayment);
    return { id };
  });
}
