import { formatMoney, MAX_INT64, parseMoney } from "./money";
import { createLinkedCashOut } from "./cash";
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

export type ReturnInput = {
  branchId?: number;
  type: "pelanggan" | "supplier";
  referenceType?: "penjualan" | "service";
  referenceId?: number;
  sparepartId: number;
  quantity: number;
  amount: string;
  note?: string | null;
  operationKey: string;
};

type ReturnResult = { id: number; receipt: string };

function money(value: unknown): bigint {
  if (typeof value !== "string") validation("Nominal retur harus berupa nominal rupiah yang valid");
  try {
    const amount = parseMoney(value, { field: "Nominal retur" });
    if (amount < 0n || amount > MAX_INT64) throw new Error();
    return amount;
  } catch {
    validation("Nominal retur harus berupa nominal rupiah yang valid");
  }
}

function normalize(input: ReturnInput): {
  branchId?: number;
  type: "pelanggan" | "supplier";
  referenceType?: "penjualan" | "service";
  referenceId?: number;
  sparepartId: number;
  quantity: number;
  amount: bigint;
  note: string | null;
  operationKey: string;
} {
  if (input.type !== "pelanggan" && input.type !== "supplier") validation("Tipe retur tidak valid");
  if (input.referenceType !== undefined && input.referenceType !== "penjualan" && input.referenceType !== "service") validation("Tipe referensi retur tidak valid");
  if ((input.referenceType === undefined) !== (input.referenceId === undefined)) validation("Referensi retur harus lengkap");
  return {
    branchId: input.branchId === undefined ? undefined : positiveId(input.branchId, "Cabang"),
    type: input.type,
    referenceType: input.referenceType,
    referenceId: input.referenceId === undefined ? undefined : positiveId(input.referenceId, "Referensi"),
    sparepartId: positiveId(input.sparepartId, "Sparepart"),
    quantity: positiveQuantity(input.quantity),
    amount: money(input.amount),
    note: textValue(input.note, "Keterangan", false),
    operationKey: operationKey(input.operationKey),
  };
}

function payloadOf(input: ReturnType<typeof normalize>): Record<string, unknown> {
  return {
    branchId: input.branchId,
    type: input.type,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    sparepartId: input.sparepartId,
    quantity: input.quantity,
    amount: formatMoney(input.amount),
    note: input.note,
  };
}

async function referencedQuantity(tx: Tx, branchId: number, input: ReturnType<typeof normalize>): Promise<number | null> {
  if (!input.referenceId || !input.referenceType) return null;
  if (input.referenceType === "penjualan") {
    const sale = await tx.penjualan.findUnique({ where: { id: input.referenceId }, select: { cabangId: true } });
    if (!sale || sale.cabangId !== branchId) notFound("Referensi penjualan tidak ditemukan");
    const rows = await tx.penjualanItem.findMany({ where: { penjualanId: input.referenceId, sparepartId: input.sparepartId }, select: { jumlah: true } });
    if (rows.length === 0) notFound("Sparepart tidak ada pada referensi penjualan");
    return rows.reduce((sum, row) => sum + row.jumlah, 0);
  }
  const service = await tx.service.findUnique({ where: { id: input.referenceId }, select: { cabangId: true } });
  if (!service || service.cabangId !== branchId) notFound("Referensi service tidak ditemukan");
  const rows = await tx.serviceSparepart.findMany({ where: { serviceId: input.referenceId, sparepartId: input.sparepartId }, select: { jumlah: true } });
  if (rows.length === 0) notFound("Sparepart tidak ada pada referensi service");
  return rows.reduce((sum, row) => sum + row.jumlah, 0);
}

async function validateReference(tx: Tx, branchId: number, input: ReturnType<typeof normalize>): Promise<void> {
  const available = await referencedQuantity(tx, branchId, input);
  if (available === null) return;
  const used = await tx.retur.aggregate({
    where: { referensiId: input.referenceId, referensiTipe: input.referenceType, sparepartId: input.sparepartId },
    _sum: { jumlah: true },
  });
  const alreadyReturned = used._sum.jumlah ?? 0;
  if (alreadyReturned > available - input.quantity) conflict("Jumlah retur melebihi jumlah pada referensi");
}

export async function createReturn(actor: Actor, input: ReturnInput): Promise<ReturnResult> {
  const normalized = normalize(input);
  return runOperation(actor, "return.create", normalized.operationKey, payloadOf(normalized), async (tx) => {
    const branchId = await resolveWriteBranch(tx, actor, normalized.branchId);
    const part = await tx.sparepart.findUnique({ where: { id: normalized.sparepartId }, select: { id: true, cabangId: true, nama: true } });
    if (!part || part.cabangId !== branchId) notFound("Sparepart tidak ditemukan");
    await validateReference(tx, branchId, normalized);
    if (normalized.type === "pelanggan") await restoreStock(tx, branchId, part.id, normalized.quantity);
    else await deductStock(tx, branchId, part.id, normalized.quantity);
    const receipt = await allocateNota(tx, branchId, "RT");
    const created = await tx.retur.create({
      data: {
        noRetur: receipt,
        tanggal: new Date(),
        tipe: normalized.type,
        referensiId: normalized.referenceId,
        referensiTipe: normalized.referenceType,
        sparepartId: part.id,
        jumlah: normalized.quantity,
        nominal: normalized.amount,
        keterangan: normalized.note,
        cabangId: branchId,
        userId: actor.id,
      },
      select: { id: true },
    });
    if (normalized.type === "pelanggan" && normalized.amount > 0n) {
      await createLinkedCashOut(tx, {
        branchId,
        userId: actor.id,
        amount: normalized.amount,
        description: `Retur ${receipt} - ${part.nama}${normalized.note ? ` (${normalized.note})` : ""}`,
        source: "return",
        sourceId: created.id,
      });
    }
    return { id: created.id, receipt };
  });
}

export async function deleteReturn(actor: Actor, input: { id: number; operationKey: string }): Promise<{ id: number }> {
  const id = positiveId(input.id, "Retur");
  return runOperation(actor, "return.delete", operationKey(input.operationKey), { id }, async (tx) => {
    const current = await tx.retur.findUnique({
      where: { id },
      select: { id: true, noRetur: true, cabangId: true, tipe: true, sparepartId: true, jumlah: true, nominal: true },
    });
    if (!current) notFound("Retur tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    if (!current.sparepartId) conflict("Retur tidak memiliki sparepart yang dapat dipulihkan");
    if (current.tipe === "pelanggan") {
      const cash = await tx.kasKeluar.findUnique({ where: { returnId: id }, select: { id: true, origin: true } });
      if (current.nominal > 0n && (!cash || cash.origin !== "return")) conflict("Kas refund retur belum memiliki tautan yang aman");
      await deductStock(tx, current.cabangId, current.sparepartId, current.jumlah);
      if (cash) await tx.kasKeluar.delete({ where: { id: cash.id } });
    } else if (current.tipe === "supplier") {
      await restoreStock(tx, current.cabangId, current.sparepartId, current.jumlah);
    } else {
      conflict("Tipe retur tidak valid");
    }
    await tx.retur.delete({ where: { id } });
    return { id };
  });
}
