import { MAX_INT64, parseMoney } from "./money";
import { conflict, notFound, positiveId, positiveQuantity, type Tx } from "./operations";

const MAX_INT32 = 2_147_483_647;

export async function deductStock(tx: Tx, branchId: number, sparepartId: number, quantity: number): Promise<void> {
  positiveId(branchId, "Cabang");
  positiveId(sparepartId, "Sparepart");
  positiveQuantity(quantity);
  const part = await tx.sparepart.findUnique({ where: { id: sparepartId }, select: { id: true, cabangId: true, nama: true } });
  if (!part || part.cabangId !== branchId) notFound("Sparepart tidak ditemukan");
  const changed = await tx.sparepart.updateMany({
    where: { id: sparepartId, cabangId: branchId, stok: { gte: quantity } },
    data: { stok: { decrement: quantity } },
  });
  if (changed.count !== 1) conflict(`Stok tidak mencukupi untuk ${part.nama}`);
}

export async function restoreStock(tx: Tx, branchId: number, sparepartId: number, quantity: number): Promise<void> {
  positiveId(branchId, "Cabang");
  positiveId(sparepartId, "Sparepart");
  positiveQuantity(quantity);
  const part = await tx.sparepart.findUnique({ where: { id: sparepartId }, select: { id: true, cabangId: true, stok: true } });
  if (!part || part.cabangId !== branchId) notFound("Sparepart tidak ditemukan");
  if (part.stok > MAX_INT32 - quantity) conflict("Stok melebihi batas database");
  const changed = await tx.sparepart.updateMany({
    where: { id: sparepartId, cabangId: branchId, stok: { lte: MAX_INT32 - quantity } },
    data: { stok: { increment: quantity } },
  });
  if (changed.count !== 1) conflict("Stok tidak dapat dipulihkan");
}

export async function deductWallet(tx: Tx, branchId: number, walletId: number, amount: bigint): Promise<void> {
  positiveId(branchId, "Cabang");
  positiveId(walletId, "Wallet");
  if (amount <= 0n || amount > MAX_INT64) conflict("Nominal wallet tidak valid");
  const wallet = await tx.wallet.findUnique({ where: { id: walletId }, select: { id: true, cabangId: true, nama: true } });
  if (!wallet || wallet.cabangId !== branchId) notFound("Wallet tidak ditemukan");
  const changed = await tx.wallet.updateMany({
    where: { id: walletId, cabangId: branchId, stokSaldo: { gte: amount } },
    data: { stokSaldo: { decrement: amount } },
  });
  if (changed.count !== 1) conflict(`Saldo wallet ${wallet.nama} tidak mencukupi`);
}

export async function restoreWallet(tx: Tx, branchId: number, walletId: number, amount: bigint): Promise<void> {
  positiveId(branchId, "Cabang");
  positiveId(walletId, "Wallet");
  if (amount <= 0n || amount > MAX_INT64) conflict("Nominal wallet tidak valid");
  const wallet = await tx.wallet.findUnique({ where: { id: walletId }, select: { id: true, cabangId: true, stokSaldo: true } });
  if (!wallet || wallet.cabangId !== branchId) notFound("Wallet tidak ditemukan");
  if (wallet.stokSaldo === null || wallet.stokSaldo > MAX_INT64 - amount) conflict("Saldo wallet melebihi batas database");
  const changed = await tx.wallet.updateMany({
    where: { id: walletId, cabangId: branchId, stokSaldo: { lte: MAX_INT64 - amount } },
    data: { stokSaldo: { increment: amount } },
  });
  if (changed.count !== 1) conflict("Saldo wallet tidak dapat dipulihkan");
}

export function positiveMoney(value: string, label: string, allowZero = false): bigint {
  try {
    const amount = parseMoney(value, { field: label });
    if (amount < 0n || (!allowZero && amount === 0n)) throw new Error();
    return amount;
  } catch {
    conflict(`${label} harus berupa nominal positif`);
  }
}
