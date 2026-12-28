import { parseMoney, formatMoney, MAX_INT64 } from "./money";
import {
  assertScopedBranch,
  conflict,
  notFound,
  positiveId,
  runOperation,
  resolveWriteBranch,
  textValue,
  validation,
  type Actor,
  type Tx,
} from "./operations";

export type CashDirection = "in" | "out";
export type ManualCashInput = {
  direction: CashDirection;
  branchId?: number;
  amount: string;
  description: string;
  operationKey: string;
};

type LinkedCashIn = {
  branchId: number;
  userId: number;
  amount: bigint;
  description: string;
  source: "sale" | "service" | "topup" | "payment" | "wallet_adjustment";
  sourceId: number;
  walletId?: number;
};

type LinkedCashOut = {
  branchId: number;
  userId: number;
  amount: bigint;
  description: string;
  source: "return" | "wallet_refill" | "wallet_adjustment";
  sourceId?: number;
  walletId?: number;
};

function amount(value: unknown, label = "Nominal", allowZero = false): bigint {
  if (typeof value !== "string") validation(`${label} harus berupa nominal rupiah yang valid`);
  try {
    const result = parseMoney(value, { field: label });
    if (result < 0n || (!allowZero && result === 0n) || result > MAX_INT64) throw new Error();
    return result;
  } catch {
    validation(`${label} harus berupa nominal rupiah yang valid`);
  }
}

function sourceFields(source: LinkedCashIn["source"], sourceId: number, walletId?: number): Record<string, number> {
  if (source === "sale") return { saleId: sourceId };
  if (source === "service") return { serviceId: sourceId };
  if (source === "topup") return { topUpId: sourceId };
  if (source === "payment") return { paymentId: sourceId };
  if (walletId === undefined) validation("Wallet koreksi tidak valid");
  return { walletId };
}

export async function createLinkedCashIn(tx: Tx, input: LinkedCashIn): Promise<{ id: number }> {
  positiveId(input.branchId, "Cabang");
  positiveId(input.userId, "User");
  positiveId(input.sourceId, "Referensi");
  const description = textValue(input.description, "Keterangan") as string;
  const created = await tx.kasMasuk.create({
    data: {
      tanggal: new Date(),
      sumber: input.source === "sale" ? "penjualan" : input.source === "service" ? "service" : input.source === "topup" ? "topup" : input.source === "payment" ? "piutang" : "wallet_adjustment",
      nominal: input.amount,
      keterangan: description,
      cabangId: input.branchId,
      userId: input.userId,
      origin: input.source,
      ...sourceFields(input.source, input.sourceId, input.walletId),
    },
    select: { id: true },
  });
  return created;
}

export async function createLinkedCashOut(tx: Tx, input: LinkedCashOut): Promise<{ id: number }> {
  positiveId(input.branchId, "Cabang");
  positiveId(input.userId, "User");
  const description = textValue(input.description, "Keterangan") as string;
  if (input.source === "return") positiveId(input.sourceId, "Retur");
  if (input.source !== "return") positiveId(input.walletId, "Wallet");
  const created = await tx.kasKeluar.create({
    data: {
      tanggal: new Date(),
      keperluan: input.source === "return" ? "Retur Penjualan" : input.source === "wallet_refill" ? "Refill Wallet" : "Koreksi Wallet",
      nominal: input.amount,
      keterangan: description,
      cabangId: input.branchId,
      userId: input.userId,
      origin: input.source,
      returnId: input.source === "return" ? input.sourceId : undefined,
      walletId: input.source === "return" ? undefined : input.walletId,
    },
    select: { id: true },
  });
  return created;
}

export async function createManualCash(actor: Actor, input: ManualCashInput): Promise<{ id: number }> {
  if (input.direction !== "in" && input.direction !== "out") validation("Arah kas tidak valid");
  const description = textValue(input.description, "Keterangan") as string;
  const parsedAmount = amount(input.amount);
  const payload = { direction: input.direction, branchId: input.branchId, amount: formatMoney(parsedAmount), description };
  return runOperation(actor, "cash.manual.create", input.operationKey, payload, async (tx) => {
    const branchId = await resolveWriteBranch(tx, actor, input.branchId);
    const created = input.direction === "in"
      ? await tx.kasMasuk.create({
        data: { tanggal: new Date(), sumber: "manual", nominal: parsedAmount, keterangan: description, cabangId: branchId, userId: actor.id, origin: "manual" },
        select: { id: true },
      })
      : await tx.kasKeluar.create({
        data: { tanggal: new Date(), keperluan: "manual", nominal: parsedAmount, keterangan: description, cabangId: branchId, userId: actor.id, origin: "manual" },
        select: { id: true },
      });
    return { id: created.id };
  });
}

export async function deleteManualCash(actor: Actor, input: { direction: CashDirection; id: number; operationKey: string }): Promise<{ id: number }> {
  if (input.direction !== "in" && input.direction !== "out") validation("Arah kas tidak valid");
  const id = positiveId(input.id, "Kas");
  return runOperation(actor, "cash.manual.delete", input.operationKey, { direction: input.direction, id }, async (tx) => {
    if (input.direction === "in") {
      const current = await tx.kasMasuk.findUnique({
        where: { id },
        select: { id: true, cabangId: true, origin: true, saleId: true, serviceId: true, topUpId: true, paymentId: true, walletId: true },
      });
      if (!current) notFound("Kas tidak ditemukan");
      await assertScopedBranch(tx, actor, current.cabangId);
      if (current.origin !== "manual" || current.saleId !== null || current.serviceId !== null || current.topUpId !== null || current.paymentId !== null || current.walletId !== null) {
        conflict("Kas otomatis tidak dapat dihapus secara terpisah");
      }
      await tx.kasMasuk.delete({ where: { id } });
      return { id };
    }

    const current = await tx.kasKeluar.findUnique({
      where: { id },
      select: { id: true, cabangId: true, origin: true, returnId: true, walletId: true },
    });
    if (!current) notFound("Kas tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    if (current.origin !== "manual" || current.returnId !== null || current.walletId !== null) {
      conflict("Kas otomatis tidak dapat dihapus secara terpisah");
    }
    await tx.kasKeluar.delete({ where: { id } });
    return { id };
  });
}