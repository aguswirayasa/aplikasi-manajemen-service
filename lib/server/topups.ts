import { formatMoney, MAX_INT64, parseMoney } from "./money";
import { createLinkedCashIn, createLinkedCashOut } from "./cash";
import { allocateNota } from "./nota";
import { deductWallet, restoreWallet } from "./stock";
import {
  assertCurrentActor,
  assertScopedBranch,
  conflict,
  forbidden,
  notFound,
  operationKey,
  positiveId,
  runOperation,
  resolveWriteBranch,
  textValue,
  validation,
  type Actor,
  type Tx,
} from "./operations";

export type TopUpInput = {
  id?: number;
  branchId?: number;
  walletId: number;
  customer: string;
  nominal: string;
  cost: string;
  sellingPrice: string;
  operationKey: string;
};

type TopUpResult = { id: number; receipt: string };

function money(value: unknown, label: string, positive = false): bigint {
  if (typeof value !== "string") validation(`${label} harus berupa nominal rupiah yang valid`);
  try {
    const result = parseMoney(value, { field: label, allowNegative: false });
    if (result < 0n || (positive && result === 0n) || result > MAX_INT64) throw new Error();
    return result;
  } catch {
    validation(`${label} harus berupa nominal rupiah yang valid`);
  }
}

function normalize(input: TopUpInput): {
  id?: number;
  branchId?: number;
  walletId: number;
  customer: string | null;
  nominal: bigint;
  cost: bigint;
  sellingPrice: bigint;
  operationKey: string;
} {
  return {
    id: input.id === undefined ? undefined : positiveId(input.id, "Top Up"),
    branchId: input.branchId === undefined ? undefined : positiveId(input.branchId, "Cabang"),
    walletId: positiveId(input.walletId, "Wallet"),
    customer: textValue(input.customer, "Nama pelanggan", false),
    nominal: money(input.nominal, "Nominal", true),
    cost: money(input.cost, "Modal server", true),
    sellingPrice: money(input.sellingPrice, "Harga jual", true),
    operationKey: operationKey(input.operationKey),
  };
}

function payloadOf(input: ReturnType<typeof normalize>): Record<string, unknown> {
  return {
    id: input.id,
    branchId: input.branchId,
    walletId: input.walletId,
    customer: input.customer,
    nominal: formatMoney(input.nominal),
    cost: formatMoney(input.cost),
    sellingPrice: formatMoney(input.sellingPrice),
  };
}

async function createWork(actor: Actor, input: ReturnType<typeof normalize>, tx: Tx): Promise<TopUpResult> {
  const branchId = await resolveWriteBranch(tx, actor, input.branchId);
  const wallet = await tx.wallet.findUnique({ where: { id: input.walletId }, select: { id: true, cabangId: true, nama: true } });
  if (!wallet || wallet.cabangId !== branchId) notFound("Wallet tidak ditemukan");
  await deductWallet(tx, branchId, wallet.id, input.cost);
  const receipt = await allocateNota(tx, branchId, "TU");
  const margin = input.sellingPrice - input.cost;
  const topUp = await tx.topUp.create({
    data: {
      noNota: receipt,
      tanggal: new Date(),
      pelanggan: input.customer,
      walletId: wallet.id,
      nominal: input.nominal,
      biayaAdmin: margin,
      totalBayar: input.sellingPrice,
      userId: actor.id,
      cabangId: branchId,
    },
    select: { id: true },
  });
  await createLinkedCashIn(tx, {
    branchId,
    userId: actor.id,
    amount: input.sellingPrice,
    description: `Top Up ${receipt} - ${wallet.nama}${input.customer ? ` (${input.customer})` : ""}`,
    source: "topup",
    sourceId: topUp.id,
  });
  return { id: topUp.id, receipt };
}

export async function createTopUp(actor: Actor, input: TopUpInput): Promise<TopUpResult> {
  const normalized = normalize(input);
  if (normalized.id !== undefined) validation("ID Top Up tidak boleh dipakai saat membuat data");
  return runOperation(actor, "topup.create", normalized.operationKey, payloadOf(normalized), (tx) => createWork(actor, normalized, tx));
}

export async function editTopUp(actor: Actor, input: TopUpInput & { id: number }): Promise<TopUpResult> {
  const normalized = normalize(input);
  const id = normalized.id as number;
  return runOperation(actor, "topup.edit", normalized.operationKey, payloadOf(normalized), async (tx) => {
    const current = await tx.topUp.findUnique({
      where: { id },
      select: { id: true, noNota: true, cabangId: true, walletId: true, nominal: true, biayaAdmin: true, totalBayar: true },
    });
    if (!current) notFound("Top Up tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    const branchId = await resolveWriteBranch(tx, actor, normalized.branchId ?? current.cabangId);
    const wallet = await tx.wallet.findUnique({ where: { id: normalized.walletId }, select: { id: true, cabangId: true, nama: true } });
    if (!wallet || wallet.cabangId !== branchId) notFound("Wallet tidak ditemukan");
    const oldCost = current.totalBayar - current.biayaAdmin;
    await restoreWallet(tx, current.cabangId, current.walletId, oldCost);
    await deductWallet(tx, branchId, wallet.id, normalized.cost);
    const receipt = current.cabangId === branchId ? current.noNota : await allocateNota(tx, branchId, "TU");
    const updated = await tx.topUp.update({
      where: { id },
      data: {
        noNota: receipt,
        pelanggan: normalized.customer,
        walletId: wallet.id,
        nominal: normalized.nominal,
        biayaAdmin: normalized.sellingPrice - normalized.cost,
        totalBayar: normalized.sellingPrice,
        cabangId: branchId,
        userId: actor.id,
      },
      select: { id: true },
    });
    const cash = await tx.kasMasuk.findUnique({ where: { topUpId: id }, select: { id: true, origin: true } });
    if (!cash || cash.origin !== "topup") conflict("Kas Top Up belum memiliki tautan yang aman");
    await tx.kasMasuk.update({
      where: { id: cash.id },
      data: {
        nominal: normalized.sellingPrice,
        cabangId: branchId,
        userId: actor.id,
        keterangan: `Top Up ${receipt} - ${wallet.nama}${normalized.customer ? ` (${normalized.customer})` : ""}`,
      },
      select: { id: true },
    });
    return { id: updated.id, receipt };
  });
}

export async function deleteTopUp(actor: Actor, input: { id: number; operationKey: string }): Promise<{ id: number }> {
  const id = positiveId(input.id, "Top Up");
  return runOperation(actor, "topup.delete", operationKey(input.operationKey), { id }, async (tx) => {
    const current = await tx.topUp.findUnique({
      where: { id },
      select: { id: true, cabangId: true, walletId: true, biayaAdmin: true, totalBayar: true },
    });
    if (!current) notFound("Top Up tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    const unresolved = await tx.kasMasuk.count({ where: { cabangId: current.cabangId, referensiId: id, sumber: "topup", topUpId: null } });
    if (unresolved > 0) conflict("Kas Top Up lama belum memiliki tautan yang aman");
    await restoreWallet(tx, current.cabangId, current.walletId, current.totalBayar - current.biayaAdmin);
    await tx.kasMasuk.deleteMany({ where: { topUpId: id } });
    await tx.topUp.delete({ where: { id } });
    return { id };
  });
}

export async function refillWallet(actor: Actor, input: { walletId: number; amount: string; operationKey: string }): Promise<{ id: number }> {
  const walletId = positiveId(input.walletId, "Wallet");
  const amount = money(input.amount, "Nominal refill", true);
  return runOperation(actor, "wallet.refill", operationKey(input.operationKey), { walletId, amount: formatMoney(amount) }, async (tx) => {
    const wallet = await tx.wallet.findUnique({ where: { id: walletId }, select: { id: true, cabangId: true, nama: true } });
    if (!wallet) notFound("Wallet tidak ditemukan");
    await assertScopedBranch(tx, actor, wallet.cabangId);
    await restoreWallet(tx, wallet.cabangId, wallet.id, amount);
    const cash = await createLinkedCashOut(tx, {
      branchId: wallet.cabangId,
      userId: actor.id,
      amount,
      description: `Refill Wallet ${wallet.nama}`,
      source: "wallet_refill",
      walletId: wallet.id,
    });
    return { id: cash.id };
  });
}

export async function correctWallet(actor: Actor, input: {
  walletId: number;
  direction: "increase" | "decrease";
  amount: string;
  reason: string;
  operationKey: string;
}): Promise<{ id: number }> {
  const walletId = positiveId(input.walletId, "Wallet");
  const amount = money(input.amount, "Nominal koreksi", true);
  const reason = textValue(input.reason, "Alasan koreksi") as string;
  if (input.direction !== "increase" && input.direction !== "decrease") validation("Arah koreksi tidak valid");
  return runOperation(actor, "wallet.correction", operationKey(input.operationKey), {
    walletId,
    direction: input.direction,
    amount: formatMoney(amount),
    reason,
  }, async (tx) => {
    const current = await assertCurrentActor(tx, actor);
    if (current.role !== "admin") forbidden("Koreksi wallet hanya dapat dilakukan admin");
    const wallet = await tx.wallet.findUnique({ where: { id: walletId }, select: { id: true, cabangId: true, nama: true } });
    if (!wallet) notFound("Wallet tidak ditemukan");
    await assertScopedBranch(tx, actor, wallet.cabangId);
    if (input.direction === "increase") {
      await restoreWallet(tx, wallet.cabangId, wallet.id, amount);
      const cash = await createLinkedCashOut(tx, {
        branchId: wallet.cabangId,
        userId: actor.id,
        amount,
        description: `Koreksi Wallet ${wallet.nama}: ${reason}`,
        source: "wallet_adjustment",
        walletId: wallet.id,
      });
      return { id: cash.id };
    }
    await deductWallet(tx, wallet.cabangId, wallet.id, amount);
    const cash = await createLinkedCashIn(tx, {
      branchId: wallet.cabangId,
      userId: actor.id,
      amount,
      description: `Koreksi Wallet ${wallet.nama}: ${reason}`,
      source: "wallet_adjustment",
      sourceId: wallet.id,
      walletId: wallet.id,
    });
    return { id: cash.id };
  });
}
