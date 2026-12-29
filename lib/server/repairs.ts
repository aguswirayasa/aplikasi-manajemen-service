import { MAX_INT64 } from "./money";
import { createLinkedCashIn } from "./cash";
import { allocateNota } from "./nota";
import { deductStock, restoreStock } from "./stock";
import {
  assertScopedBranch,
  conflict,
  forbidden,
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

export type RepairInput = {
  id?: number;
  branchId?: number;
  customer: string;
  phone?: string | null;
  device?: string | null;
  problem?: string | null;
  technicianId?: number | null;
  jasaIds: number[];
  parts: Array<{ sparepartId: number; quantity: number }>;
  operationKey: string;
};

type RepairLine = { sparepartId: number; quantity: number };
type RepairResult = { id: number; receipt: string };

function checked(value: bigint, label: string): bigint {
  if (value > MAX_INT64 || value < -MAX_INT64 - 1n) conflict(`${label} melebihi batas database`);
  return value;
}

function optionalText(value: unknown, label: string): string | null {
  return textValue(value, label, false);
}

function aggregateParts(value: unknown): RepairLine[] {
  if (!Array.isArray(value)) validation("Daftar sparepart service tidak valid");
  const totals = new Map<number, number>();
  for (const line of value) {
    if (!line || typeof line !== "object") validation("Baris sparepart service tidak valid");
    const sparepartId = positiveId((line as { sparepartId?: unknown }).sparepartId, "Sparepart");
    const quantity = positiveQuantity((line as { quantity?: unknown }).quantity);
    if (quantity > 2_147_483_647) validation("Jumlah sparepart terlalu besar");
    const total = (totals.get(sparepartId) ?? 0) + quantity;
    if (!Number.isSafeInteger(total) || total > 2_147_483_647) validation("Jumlah sparepart terlalu besar");
    totals.set(sparepartId, total);
  }
  return [...totals.entries()].sort(([left], [right]) => left - right).map(([sparepartId, quantity]) => ({ sparepartId, quantity }));
}

function normalize(input: RepairInput): {
  id?: number;
  branchId?: number;
  customer: string;
  phone: string | null;
  device: string | null;
  problem: string | null;
  technicianId: number | null;
  jasaIds: number[];
  parts: RepairLine[];
  operationKey: string;
} {
  const id = input.id === undefined ? undefined : positiveId(input.id, "Service");
  const branchId = input.branchId === undefined ? undefined : positiveId(input.branchId, "Cabang");
  const customer = textValue(input.customer, "Nama pelanggan") as string;
  if (!Array.isArray(input.jasaIds)) validation("Daftar jasa service tidak valid");
  const jasaIds = [...new Set(input.jasaIds.map((value) => positiveId(value, "Jasa")))].sort((left, right) => left - right);
  const technicianId = input.technicianId === undefined || input.technicianId === null ? null : positiveId(input.technicianId, "Teknisi");
  return {
    id,
    branchId,
    customer,
    phone: optionalText(input.phone, "Nomor telepon"),
    device: optionalText(input.device, "Perangkat"),
    problem: optionalText(input.problem, "Kerusakan"),
    technicianId,
    jasaIds,
    parts: aggregateParts(input.parts),
    operationKey: operationKey(input.operationKey),
  };
}

function payloadOf(input: ReturnType<typeof normalize>): Record<string, unknown> {
  return {
    id: input.id,
    branchId: input.branchId,
    customer: input.customer,
    phone: input.phone,
    device: input.device,
    problem: input.problem,
    technicianId: input.technicianId,
    jasaIds: input.jasaIds,
    parts: input.parts,
  };
}

async function validateTechnician(tx: Tx, branchId: number, technicianId: number | null): Promise<void> {
  if (technicianId === null) return;
  const technician = await tx.user.findUnique({ where: { id: technicianId }, select: { role: true, aktif: true, cabangId: true } });
  if (!technician || !technician.aktif || technician.role !== "teknisi" || technician.cabangId !== branchId) {
    validation("Teknisi harus aktif dan berada di cabang service");
  }
}

async function saveWork(actor: Actor, input: ReturnType<typeof normalize>, tx: Tx): Promise<RepairResult> {
  const current = input.id === undefined
    ? null
    : await tx.service.findUnique({ where: { id: input.id }, select: { id: true, noNota: true, cabangId: true, status: true } });
  if (input.id !== undefined && !current) notFound("Service tidak ditemukan");
  if (current && current.status !== "proses" && current.status !== "selesai" && current.status !== "dibayar") {
    conflict("Status service tidak dapat diubah");
  }
  if (current && actor.role !== "admin" && current.status !== "proses") {
    forbidden("Service selesai atau dibayar hanya dapat diubah oleh admin");
  }

  const branchId = await resolveWriteBranch(tx, actor, current ? (input.branchId ?? current.cabangId) : input.branchId);
  if (current) await assertScopedBranch(tx, actor, current.cabangId);
  await validateTechnician(tx, branchId, input.technicianId);

  const jasa = await tx.jasaService.findMany({
    where: { id: { in: input.jasaIds } },
    select: { id: true, harga: true },
  });
  if (jasa.length !== input.jasaIds.length) notFound("Jasa service tidak ditemukan");

  const parts = await tx.sparepart.findMany({
    where: { id: { in: input.parts.map((line) => line.sparepartId) }, cabangId: branchId },
    select: { id: true, hargaBeli: true, hargaJual: true },
  });
  if (parts.length !== input.parts.length) notFound("Sparepart service tidak ditemukan");
  const byId = new Map(parts.map((part) => [part.id, part]));

  let totalJasa = 0n;
  let totalSparepart = 0n;
  let labaSparepart = 0n;
  for (const row of jasa) totalJasa = checked(totalJasa + row.harga, "Total jasa");
  for (const line of input.parts) {
    const part = byId.get(line.sparepartId);
    if (!part) notFound("Sparepart service tidak ditemukan");
    const quantity = BigInt(line.quantity);
    totalSparepart = checked(totalSparepart + checked(part.hargaJual * quantity, "Subtotal sparepart"), "Total sparepart");
    labaSparepart = checked(labaSparepart + checked((part.hargaJual - part.hargaBeli) * quantity, "Laba sparepart"), "Laba sparepart");
  }
  const total = checked(totalJasa + totalSparepart, "Total service");

  let serviceId: number;
  let receipt: string;
  if (current) {
    receipt = current.cabangId === branchId ? current.noNota : await allocateNota(tx, branchId, "SV");
    const oldParts = await tx.serviceSparepart.findMany({
      where: { serviceId: current.id },
      select: { sparepartId: true, jumlah: true },
    });
    for (const line of oldParts) await restoreStock(tx, current.cabangId, line.sparepartId, line.jumlah);
    await tx.serviceJasa.deleteMany({ where: { serviceId: current.id } });
    await tx.serviceSparepart.deleteMany({ where: { serviceId: current.id } });
    await tx.service.update({
      where: { id: current.id },
      data: {
        noNota: receipt,
        pelanggan: input.customer,
        noHp: input.phone,
        merkHp: input.device,
        kerusakan: input.problem,
        teknisiId: input.technicianId,
        totalJasa,
        totalSparepart,
        labaJasa: totalJasa,
        labaSparepart,
        total,
        cabangId: branchId,
        userId: actor.id,
      },
      select: { id: true },
    });
    serviceId = current.id;
  } else {
    receipt = await allocateNota(tx, branchId, "SV");
    const created = await tx.service.create({
      data: {
        noNota: receipt,
        tanggal: new Date(),
        pelanggan: input.customer,
        noHp: input.phone,
        merkHp: input.device,
        kerusakan: input.problem,
        teknisiId: input.technicianId,
        totalJasa,
        totalSparepart,
        labaJasa: totalJasa,
        labaSparepart,
        total,
        cabangId: branchId,
        userId: actor.id,
        status: "proses",
      },
      select: { id: true },
    });
    serviceId = created.id;
  }

  for (const line of input.parts) {
    const part = byId.get(line.sparepartId);
    if (!part) notFound("Sparepart service tidak ditemukan");
    await deductStock(tx, branchId, line.sparepartId, line.quantity);
    const quantity = BigInt(line.quantity);
    await tx.serviceSparepart.create({
      data: {
        serviceId,
        sparepartId: line.sparepartId,
        jumlah: line.quantity,
        hargaBeli: part.hargaBeli,
        hargaJual: part.hargaJual,
        subtotal: checked(part.hargaJual * quantity, "Subtotal sparepart"),
        laba: checked((part.hargaJual - part.hargaBeli) * quantity, "Laba sparepart"),
      },
      select: { id: true },
    });
  }
  for (const row of jasa) {
    await tx.serviceJasa.create({
      data: { serviceId, jasaId: row.id, harga: row.harga },
      select: { id: true },
    });
  }

  if (current?.status === "dibayar") {
    const cash = await tx.kasMasuk.findUnique({
      where: { serviceId },
      select: { id: true, origin: true },
    });
    if (!cash || cash.origin !== "service") conflict("Kas service dibayar belum memiliki tautan yang aman");
    await tx.kasMasuk.update({
      where: { id: cash.id },
      data: {
        nominal: total,
        cabangId: branchId,
        userId: actor.id,
        keterangan: "Service " + receipt + " (Dibayar)",
      },
      select: { id: true },
    });
  }

  return { id: serviceId, receipt };
}
export async function saveRepair(actor: Actor, input: RepairInput): Promise<RepairResult> {
  const normalized = normalize(input);
  return runOperation(actor, normalized.id === undefined ? "repair.create" : "repair.edit", normalized.operationKey, payloadOf(normalized), (tx) => saveWork(actor, normalized, tx));
}

/** Marks a service as finished. No cash is recorded until the service is paid. */
export async function completeRepair(actor: Actor, input: { id: number; operationKey: string }): Promise<{ id: number; status: "selesai" }> {
  const id = positiveId(input.id, "Service");
  const key = operationKey(input.operationKey);
  return runOperation(actor, "repair.complete", key, { id }, async (tx) => {
    const current = await tx.service.findUnique({ where: { id }, select: { cabangId: true, status: true } });
    if (!current) notFound("Service tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    if (current.status === "selesai") return { id, status: "selesai" as const };
    if (current.status === "dibayar") conflict("Service sudah dibayar");
    if (current.status !== "proses") conflict("Status service tidak dapat diselesaikan");
    const changed = await tx.service.updateMany({ where: { id, status: "proses" }, data: { status: "selesai" } });
    if (changed.count !== 1) conflict("Service sedang diproses oleh transaksi lain");
    return { id, status: "selesai" as const };
  });
}

/** Marks a finished service as paid and records its cash-in exactly once. */
export async function payRepair(actor: Actor, input: { id: number; operationKey: string }): Promise<{ id: number; status: "dibayar" }> {
  const id = positiveId(input.id, "Service");
  const key = operationKey(input.operationKey);
  return runOperation(actor, "repair.pay", key, { id }, async (tx) => {
    const current = await tx.service.findUnique({ where: { id }, select: { noNota: true, cabangId: true, status: true, total: true } });
    if (!current) notFound("Service tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    if (current.status === "dibayar") return { id, status: "dibayar" as const };
    if (current.status === "proses") conflict("Selesaikan service sebelum menandai sudah dibayar");
    if (current.status !== "selesai") conflict("Status service tidak dapat dibayar");
    const existingCash = await tx.kasMasuk.count({
      where: { OR: [{ serviceId: id }, { serviceId: null, sumber: "service", referensiId: id }] },
    });
    if (existingCash > 0) conflict("Service sudah memiliki catatan kas masuk");
    const changed = await tx.service.updateMany({ where: { id, status: "selesai" }, data: { status: "dibayar" } });
    if (changed.count !== 1) conflict("Service sedang diproses oleh transaksi lain");
    await createLinkedCashIn(tx, {
      branchId: current.cabangId,
      userId: actor.id,
      amount: current.total,
      description: `Service ${current.noNota} (Dibayar)`,
      source: "service",
      sourceId: id,
    });
    return { id, status: "dibayar" as const };
  });
}

export async function deleteRepair(actor: Actor, input: { id: number; operationKey: string }): Promise<{ id: number }> {
  const id = positiveId(input.id, "Service");
  const key = operationKey(input.operationKey);
  return runOperation(actor, "repair.delete", key, { id }, async (tx) => {
    const current = await tx.service.findUnique({ where: { id }, select: { id: true, noNota: true, cabangId: true, status: true } });
    if (!current) notFound("Service tidak ditemukan");
    await assertScopedBranch(tx, actor, current.cabangId);
    const dependentReturns = await tx.retur.count({ where: { referensiId: id, referensiTipe: "service" } });
    if (dependentReturns > 0) conflict("Batalkan retur terkait terlebih dahulu");
    const unresolved = await tx.kasMasuk.count({
      where: { cabangId: current.cabangId, referensiId: id, sumber: "service", serviceId: null },
    });
    if (unresolved > 0) conflict("Kas service lama belum memiliki tautan yang aman");
    const parts = await tx.serviceSparepart.findMany({ where: { serviceId: id }, select: { sparepartId: true, jumlah: true } });
    for (const part of parts) await restoreStock(tx, current.cabangId, part.sparepartId, part.jumlah);
    await tx.kasMasuk.deleteMany({ where: { serviceId: id } });
    await tx.service.delete({ where: { id } });
    return { id };
  });
}
