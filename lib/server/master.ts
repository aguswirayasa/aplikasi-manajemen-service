import { randomUUID } from "node:crypto";

import { formatMoney, parseMoney } from "./money";
import { prisma } from "./db";
import {
  AccessError,
  AccessDeniedError,
  NotFoundError,
  readScope,
  writeBranch,
  type Actor,
} from "../../server/access";
import { hashPassword } from "../../server/passwords";
import type { Prisma } from "../../generated/prisma/client";

export const MASTER_KINDS = ["cabang", "users", "pelanggan", "sparepart", "jasa", "wallet"] as const;
export type MasterKind = (typeof MASTER_KINDS)[number];
export type MasterListOptions = { search?: string; page?: number; branchId?: number };

export type MasterListResult<T = MasterItem> = {
  items: T[];
  total: number;
  page: number;
  pageSize: 10;
};

export type BranchDto = {
  id: number;
  nama: string;
  alamat: string | null;
  telepon: string | null;
  aktif: boolean;
  createdAt: string | null;
};

export type UserDto = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  cabangId: number | null;
  aktif: boolean;
  authVersion: number;
  createdAt: string | null;
};

export type CustomerDto = {
  id: number;
  nama: string;
  noHp: string | null;
  alamat: string | null;
  cabangId: number;
  createdAt: string | null;
};

export type SparepartDto = {
  id: number;
  kode: string;
  nama: string;
  hargaBeli: string;
  hargaJual: string;
  stok: number;
  cabangId: number;
  createdAt: string | null;
};

export type JasaDto = {
  id: number;
  nama: string;
  harga: string;
  createdAt: string | null;
};

export type WalletDto = {
  id: number;
  nama: string;
  stokSaldo: string | null;
  biayaAdminDefault: string | null;
  cabangId: number;
};

export type MasterItem = BranchDto | UserDto | CustomerDto | SparepartDto | JasaDto | WalletDto;

export type SaveBranchInput = {
  id?: number;
  nama: string;
  alamat?: string | null;
  telepon?: string | null;
  aktif?: boolean;
};

export type SaveUserInput = {
  id?: number;
  username?: string;
  password?: string;
  namaLengkap: string;
  role: "admin" | "teknisi";
  cabangId?: number | null;
  aktif?: boolean;
};

export type SaveCustomerInput = {
  id?: number;
  branchId?: number;
  name: string;
  phone?: string | null;
  address?: string | null;
};

export type SaveSparepartInput = {
  id?: number;
  branchId?: number;
  code: string;
  name: string;
  buyPrice: string;
  sellPrice: string;
  stock: number;
};

export type SaveJasaInput = {
  id?: number;
  name: string;
  price?: string;
  harga?: string;
};

export type SaveWalletInput = {
  id?: number;
  branchId?: number;
  name: string;
  defaultFee?: string;
  openingBalance?: string;
};

export class MasterError extends Error {
  constructor(
    message: string,
    public readonly status: 403 | 404 | 409 | 422,
    public readonly code: "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "VALIDATION",
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class MasterConflictError extends MasterError {
  constructor(message: string, status: 403 | 409 = 409) {
    super(message, status, status === 403 ? "FORBIDDEN" : "CONFLICT");
  }
}

export class MasterValidationError extends MasterError {
  constructor(message: string) {
    super(message, 422, "VALIDATION");
  }
}

type Tx = Prisma.TransactionClient;

const PAGE_SIZE = 10 as const;
let branchWriteQueue: Promise<unknown> = Promise.resolve();

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function text(value: string | null | undefined, label: string, required = true): string | null {
  if (typeof value !== "string") {
    if (!required) return null;
    throw new MasterValidationError(`${label} harus diisi`);
  }
  const result = value.trim();
  if (!result && required) throw new MasterValidationError(`${label} harus diisi`);
  return result || null;
}

function positiveId(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new MasterValidationError(`${label} tidak valid`);
  }
  return value;
}

function optionalBranch(value: number | null | undefined): number | null | undefined {
  if (value === undefined || value === null) return value;
  return positiveId(value, "Cabang");
}

function money(value: string | undefined, label: string, fallback?: string): bigint {
  const candidate = value ?? fallback;
  if (candidate === undefined) throw new MasterValidationError(`${label} harus diisi`);
  try {
    return parseMoney(candidate);
  } catch {
    throw new MasterValidationError(`${label} harus berupa nominal rupiah yang valid`);
  }
}

function stock(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new MasterValidationError("Stok harus bilangan bulat tidak negatif");
  return value;
}

function dateValue(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function prismaErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function isForeignOrUnique(error: unknown): boolean {
  return prismaErrorCode(error) === "P2002" || prismaErrorCode(error) === "P2003" ||
    (error instanceof Error && /foreign key|unique constraint|maximum three branches/i.test(error.message));
}

function conflictForDatabase(error: unknown, message: string): never {
  if (isForeignOrUnique(error)) throw new MasterConflictError(message);
  throw error;
}

function forbidden(message = "Anda tidak memiliki akses untuk mengubah data ini"): never {
  throw new MasterConflictError(message, 403);
}

/** Teknisi may only add and edit pelanggan; every other master write, and any delete, is admin-only. */
function canWrite(actor: Actor, kind: MasterKind): void {
  if (kind !== "pelanggan" && actor.role !== "admin") forbidden();
}

function ensureActiveBranch(tx: Tx, branchId: number): Promise<{ id: number }> {
  return tx.cabang.findFirst({ where: { id: branchId, aktif: true }, select: { id: true } }).then((branch) => {
    if (!branch) throw new MasterValidationError("Cabang tidak ditemukan atau tidak aktif");
    return branch;
  });
}

function queueBranchWrite<T>(operation: () => Promise<T>): Promise<T> {
  const run = branchWriteQueue.then(operation, operation);
  branchWriteQueue = run.then(() => undefined, () => undefined);
  return run;
}

export async function saveBranch(actor: Actor, input: SaveBranchInput): Promise<{ id: number }> {
  canWrite(actor, "cabang");
  const nama = text(input.nama, "Nama cabang") as string;
  const alamat = text(input.alamat, "Alamat", false);
  const telepon = text(input.telepon, "Telepon", false);
  const id = input.id === undefined ? undefined : positiveId(input.id, "Cabang");

  return queueBranchWrite(async () => {
    try {
      return await prisma.$transaction(async (tx) => {
        if (id !== undefined) {
          const current = await tx.cabang.findUnique({ where: { id }, select: { id: true, aktif: true } });
          if (!current) throw new NotFoundError();
          const updated = await tx.cabang.update({
            where: { id },
            data: { nama, namaNormalized: normalize(nama), alamat, telepon, aktif: input.aktif ?? current.aktif },
            select: { id: true },
          });
          return { id: updated.id };
        }
        const count = await tx.cabang.count();
        if (count >= 3) throw new MasterConflictError("Maksimal tiga cabang sudah tercapai");
        const created = await tx.cabang.create({
          data: { nama, namaNormalized: normalize(nama), alamat, telepon, aktif: input.aktif ?? true, createdAt: new Date() },
          select: { id: true },
        });
        return { id: created.id };
      });
    } catch (error) {
      conflictForDatabase(error, "Cabang sudah ada atau tidak dapat diubah");
    }
  });
}

export async function saveUser(actor: Actor, input: SaveUserInput): Promise<{ id: number }> {
  canWrite(actor, "users");
  const namaLengkap = text(input.namaLengkap, "Nama lengkap") as string;
  const role = input.role;
  if (role !== "admin" && role !== "teknisi") throw new MasterValidationError("Role tidak valid");
  const id = input.id === undefined ? undefined : positiveId(input.id, "User");
  const username = input.username === undefined ? undefined : text(input.username, "Username");
  const password = input.password;
  if (password !== undefined && typeof password !== "string") {
    throw new MasterValidationError("Password harus diisi");
  }
  if (id === undefined && (!username || !password || password.trim().length === 0)) throw new MasterValidationError("Username dan password harus diisi");

  const branchInput = optionalBranch(input.cabangId);
  let passwordHash: string | undefined;
  if (password && password.trim()) {
    try {
      passwordHash = await hashPassword(password);
    } catch {
      throw new MasterValidationError("Password tidak valid atau terlalu panjang");
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      if (id === undefined) {
        const cabangId = role === "admin" ? branchInput ?? null : branchInput;
        if (role !== "admin" && (cabangId === undefined || cabangId === null)) throw new MasterValidationError("User non-admin wajib memiliki cabang");
        if (cabangId !== null && cabangId !== undefined) await ensureActiveBranch(tx, cabangId);
        const created = await tx.user.create({
          data: {
            username: username as string,
            password: passwordHash as string,
            namaLengkap,
            role,
            cabangId: cabangId ?? null,
            aktif: input.aktif ?? true,
          },
          select: { id: true },
        });
        return { id: created.id };
      }

      const current = await tx.user.findUnique({
        where: { id },
        select: { id: true, username: true, password: true, role: true, cabangId: true, aktif: true, authVersion: true },
      });
      if (!current) throw new NotFoundError();
      const cabangId = branchInput === undefined ? current.cabangId : branchInput;
      if (role !== "admin" && cabangId === null) throw new MasterValidationError("User non-admin wajib memiliki cabang");
      if (branchInput !== undefined && cabangId !== null) await ensureActiveBranch(tx, cabangId);
      const aktif = input.aktif ?? current.aktif;
      const securityChanged = current.role !== role || current.cabangId !== cabangId || current.aktif !== aktif || passwordHash !== undefined;
      if (current.role === "admin" && current.aktif && (!aktif || role !== "admin")) {
        const activeAdmins = await tx.user.count({ where: { role: "admin", aktif: true } });
        if (activeAdmins <= 1) throw new MasterConflictError("Administrator aktif terakhir tidak boleh dinonaktifkan atau diturunkan");
      }
      const updated = await tx.user.update({
        where: { id },
        data: {
          username: username ?? current.username,
          ...(passwordHash ? { password: passwordHash } : {}),
          namaLengkap,
          role,
          cabangId,
          aktif,
          ...(securityChanged ? { authVersion: { increment: 1 } } : {}),
        },
        select: { id: true },
      });
      return { id: updated.id };
    });
  } catch (error) {
    conflictForDatabase(error, "User sudah ada atau tidak dapat diubah");
  }
}

export async function saveCustomer(actor: Actor, input: SaveCustomerInput): Promise<{ id: number }> {
  const name = text(input.name, "Nama pelanggan") as string;
  const phone = text(input.phone, "Nomor telepon", false);
  const address = text(input.address, "Alamat", false);
  const id = input.id === undefined ? undefined : positiveId(input.id, "Pelanggan");
  try {
    return await prisma.$transaction(async (tx) => {
      if (id === undefined) {
        const cabangId = writeBranch(actor, input.branchId);
        await ensureActiveBranch(tx, cabangId);
        const created = await tx.pelanggan.create({
          data: { nama: name, noHp: phone, alamat: address, cabangId, createdAt: new Date() },
          select: { id: true },
        });
        return { id: created.id };
      }
      const current = await tx.pelanggan.findUnique({ where: { id }, select: { id: true, cabangId: true } });
      if (!current) throw new NotFoundError();
      if (actor.role !== "admin" && current.cabangId !== actor.branchId) throw new NotFoundError();
      const cabangId = input.branchId === undefined ? current.cabangId : writeBranch(actor, input.branchId);
      if (input.branchId !== undefined) await ensureActiveBranch(tx, cabangId);
      const updated = await tx.pelanggan.update({
        where: { id },
        data: { nama: name, noHp: phone, alamat: address, cabangId },
        select: { id: true },
      });
      return { id: updated.id };
    });
  } catch (error) {
    conflictForDatabase(error, "Pelanggan tidak dapat diubah");
  }
}

export async function saveSparepart(actor: Actor, input: SaveSparepartInput): Promise<{ id: number }> {
  canWrite(actor, "sparepart");
  const code = text(input.code, "Kode sparepart") as string;
  const name = text(input.name, "Nama sparepart") as string;
  const buyPrice = money(input.buyPrice, "Harga beli");
  const sellPrice = money(input.sellPrice, "Harga jual");
  if (sellPrice < buyPrice) throw new MasterValidationError("Harga jual tidak boleh lebih kecil dari harga beli");
  const quantity = stock(input.stock);
  const id = input.id === undefined ? undefined : positiveId(input.id, "Sparepart");

  try {
    return await prisma.$transaction(async (tx) => {
      if (id === undefined) {
        const cabangId = writeBranch(actor, input.branchId);
        await ensureActiveBranch(tx, cabangId);
        const created = await tx.sparepart.create({
          data: { kode: code, kodeNormalized: normalize(code), nama: name, hargaBeli: buyPrice, hargaJual: sellPrice, stok: quantity, cabangId, createdAt: new Date() },
          select: { id: true },
        });
        return { id: created.id };
      }
      const current = await tx.sparepart.findUnique({ where: { id }, select: { id: true, cabangId: true } });
      if (!current) throw new NotFoundError();
      if (actor.role !== "admin" && current.cabangId !== actor.branchId) throw new NotFoundError();
      const cabangId = input.branchId === undefined ? current.cabangId : writeBranch(actor, input.branchId);
      if (cabangId !== current.cabangId) throw new MasterConflictError("Sparepart tidak dapat dipindahkan antar cabang");
      const updated = await tx.sparepart.update({
        where: { id },
        data: { kode: code, kodeNormalized: normalize(code), nama: name, hargaBeli: buyPrice, hargaJual: sellPrice, stok: quantity, cabangId },
        select: { id: true },
      });
      return { id: updated.id };
    });
  } catch (error) {
    conflictForDatabase(error, "Kode sparepart sudah dipakai atau sparepart tidak dapat diubah");
  }
}

export async function saveJasa(actor: Actor, input: SaveJasaInput): Promise<{ id: number }> {
  canWrite(actor, "jasa");
  const name = text(input.name, "Nama jasa") as string;
  const price = money(input.price ?? input.harga, "Harga jasa", "0");
  const id = input.id === undefined ? undefined : positiveId(input.id, "Jasa");
  try {
    return await prisma.$transaction(async (tx) => {
      if (id === undefined) {
        const created = await tx.jasaService.create({ data: { nama: name, harga: price, createdAt: new Date() }, select: { id: true } });
        return { id: created.id };
      }
      const current = await tx.jasaService.findUnique({ where: { id }, select: { id: true } });
      if (!current) throw new NotFoundError();
      const updated = await tx.jasaService.update({ where: { id }, data: { nama: name, harga: price }, select: { id: true } });
      return { id: updated.id };
    });
  } catch (error) {
    conflictForDatabase(error, "Jasa tidak dapat diubah");
  }
}

export async function saveWallet(actor: Actor, input: SaveWalletInput): Promise<{ id: number }> {
  canWrite(actor, "wallet");
  const name = text(input.name, "Nama wallet") as string;
  const defaultFee = money(input.defaultFee, "Biaya admin", "0");
  const id = input.id === undefined ? undefined : positiveId(input.id, "Wallet");
  try {
    return await prisma.$transaction(async (tx) => {
      if (id === undefined) {
        const cabangId = writeBranch(actor, input.branchId);
        await ensureActiveBranch(tx, cabangId);
        const openingBalance = input.openingBalance === undefined ? 0n : money(input.openingBalance, "Saldo awal");
        const created = await tx.wallet.create({
          data: { nama: name, namaNormalized: normalize(name), stokSaldo: openingBalance, biayaAdminDefault: defaultFee, cabangId },
          select: { id: true },
        });
        return { id: created.id };
      }
      const current = await tx.wallet.findUnique({ where: { id }, select: { id: true, cabangId: true } });
      if (!current) throw new NotFoundError();
      if (actor.role !== "admin" && current.cabangId !== actor.branchId) throw new NotFoundError();
      const cabangId = input.branchId === undefined ? current.cabangId : writeBranch(actor, input.branchId);
      if (cabangId !== current.cabangId) throw new MasterConflictError("Wallet tidak dapat dipindahkan antar cabang");
      // openingBalance is intentionally ignored on edits; balance changes belong to T06 refill/correction commands.
      const updated = await tx.wallet.update({
        where: { id },
        data: { nama: name, namaNormalized: normalize(name), biayaAdminDefault: defaultFee, cabangId },
        select: { id: true },
      });
      return { id: updated.id };
    });
  } catch (error) {
    conflictForDatabase(error, "Nama wallet sudah dipakai atau wallet tidak dapat diubah");
  }
}

function listPage(page: number | undefined): number {
  if (page === undefined) return 1;
  if (!Number.isSafeInteger(page) || page < 1) throw new MasterValidationError("Halaman tidak valid");
  return page;
}

export async function listMaster(actor: Actor, kind: MasterKind, options: MasterListOptions = {}): Promise<MasterListResult> {
  const search = options.search?.trim() ?? "";
  const page = listPage(options.page);
  const branchId = options.branchId === undefined ? undefined : positiveId(options.branchId, "Cabang");
  if (!MASTER_KINDS.includes(kind)) throw new MasterValidationError("Jenis master tidak valid");

  if (kind === "cabang" || kind === "users" || kind === "wallet") {
    if (actor.role !== "admin") forbidden("Hanya admin yang dapat melihat data ini");
    if (kind === "wallet") readScope(actor, branchId);
  } else {
    readScope(actor, branchId);
  }

  const branchWhere = kind === "cabang" || kind === "users" || actor.role === "admin" ? branchId : actor.branchId ?? undefined;
  if (kind === "cabang") {
    const where: Prisma.CabangWhereInput = search ? { nama: { contains: search } } : {};
    return paginate(page, () => prisma.cabang.count({ where }), (skip, take) => prisma.cabang.findMany({ where, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, nama: true, alamat: true, telepon: true, aktif: true, createdAt: true } }).then((rows) => rows.map((row) => ({ ...row, createdAt: dateValue(row.createdAt) }))));
  }
  if (kind === "users") {
    const where: Prisma.UserWhereInput = {
      ...(branchWhere === undefined ? {} : { cabangId: branchWhere }),
      ...(search ? { OR: [{ username: { contains: search } }, { namaLengkap: { contains: search } }] } : {}),
    };
    return paginate(page, () => prisma.user.count({ where }), (skip, take) => prisma.user.findMany({ where, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, username: true, namaLengkap: true, role: true, cabangId: true, aktif: true, authVersion: true, createdAt: true } }).then((rows) => rows.map((row) => ({ ...row, createdAt: dateValue(row.createdAt) }))));
  }
  if (kind === "pelanggan") {
    const where: Prisma.PelangganWhereInput = { ...(branchWhere === undefined ? {} : { cabangId: branchWhere }), ...(search ? { OR: [{ nama: { contains: search } }, { noHp: { contains: search } }] } : {}) };
    return paginate(page, () => prisma.pelanggan.count({ where }), (skip, take) => prisma.pelanggan.findMany({ where, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, nama: true, noHp: true, alamat: true, cabangId: true, createdAt: true } }).then((rows) => rows.map((row) => ({ ...row, createdAt: dateValue(row.createdAt) }))));
  }
  if (kind === "sparepart") {
    const where: Prisma.SparepartWhereInput = { ...(branchWhere === undefined ? {} : { cabangId: branchWhere }), ...(search ? { OR: [{ kode: { contains: search } }, { nama: { contains: search } }] } : {}) };
    return paginate(page, () => prisma.sparepart.count({ where }), (skip, take) => prisma.sparepart.findMany({ where, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, kode: true, nama: true, hargaBeli: true, hargaJual: true, stok: true, cabangId: true, createdAt: true } }).then((rows) => rows.map((row) => ({ ...row, hargaBeli: formatMoney(row.hargaBeli), hargaJual: formatMoney(row.hargaJual), createdAt: dateValue(row.createdAt) }))));
  }
  if (kind === "jasa") {
    const where: Prisma.JasaServiceWhereInput = search ? { nama: { contains: search } } : {};
    return paginate(page, () => prisma.jasaService.count({ where }), (skip, take) => prisma.jasaService.findMany({ where, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, nama: true, harga: true, createdAt: true } }).then((rows) => rows.map((row) => ({ ...row, harga: formatMoney(row.harga), createdAt: dateValue(row.createdAt) }))));
  }
  const where: Prisma.WalletWhereInput = { ...(branchWhere === undefined ? {} : { cabangId: branchWhere }), ...(search ? { nama: { contains: search } } : {}) };
  return paginate(page, () => prisma.wallet.count({ where }), (skip, take) => prisma.wallet.findMany({ where, skip, take, orderBy: [{ id: "desc" }], select: { id: true, nama: true, stokSaldo: true, biayaAdminDefault: true, cabangId: true } }).then((rows) => rows.map((row) => ({ ...row, stokSaldo: row.stokSaldo === null ? null : formatMoney(row.stokSaldo), biayaAdminDefault: row.biayaAdminDefault === null ? null : formatMoney(row.biayaAdminDefault) }))));
}

async function paginate<T>(page: number, count: () => Promise<number>, rows: (skip: number, take: number) => Promise<T[]>): Promise<MasterListResult<T>> {
  const total = await count();
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const effectivePage = Math.min(page, lastPage);
  return { items: await rows((effectivePage - 1) * PAGE_SIZE, PAGE_SIZE), total, page: effectivePage, pageSize: PAGE_SIZE };
}

export async function deleteMaster(actor: Actor, kind: MasterKind, id: number): Promise<{ id: number }> {
  if (!MASTER_KINDS.includes(kind)) throw new MasterValidationError("Jenis master tidak valid");
  if (actor.role !== "admin") forbidden();
  const targetId = positiveId(id, "Data");
  try {
    return await prisma.$transaction(async (tx) => {
      if (kind === "cabang") {
        const current = await tx.cabang.findUnique({ where: { id: targetId }, select: { id: true } });
        if (!current) throw new NotFoundError();
        await tx.cabang.delete({ where: { id: targetId } });
      } else if (kind === "users") {
        const current = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, aktif: true } });
        if (!current) throw new NotFoundError();
        if (current.role === "admin" && current.aktif && await tx.user.count({ where: { role: "admin", aktif: true } }) <= 1) {
          throw new MasterConflictError("Administrator aktif terakhir tidak boleh dihapus");
        }
        if (current.id === actor.id) throw new MasterConflictError("Akun yang sedang digunakan tidak boleh dihapus", 403);
        await tx.user.delete({ where: { id: targetId } });
      } else if (kind === "pelanggan") {
        const current = await tx.pelanggan.findUnique({ where: { id: targetId }, select: { id: true, cabangId: true } });
        if (!current || (actor.role !== "admin" && current.cabangId !== actor.branchId)) throw new NotFoundError();
        await tx.pelanggan.delete({ where: { id: targetId } });
      } else if (kind === "sparepart") {
        const current = await tx.sparepart.findUnique({ where: { id: targetId }, select: { id: true, cabangId: true } });
        if (!current || (actor.role !== "admin" && current.cabangId !== actor.branchId)) throw new NotFoundError();
        await tx.sparepart.delete({ where: { id: targetId } });
      } else if (kind === "jasa") {
        const current = await tx.jasaService.findUnique({ where: { id: targetId }, select: { id: true } });
        if (!current) throw new NotFoundError();
        await tx.jasaService.delete({ where: { id: targetId } });
      } else {
        const current = await tx.wallet.findUnique({ where: { id: targetId }, select: { id: true, cabangId: true } });
        if (!current || (actor.role !== "admin" && current.cabangId !== actor.branchId)) throw new NotFoundError();
        await tx.wallet.delete({ where: { id: targetId } });
      }
      return { id: targetId };
    });
  } catch (error) {
    conflictForDatabase(error, "Data tidak dapat dihapus karena masih digunakan");
  }
}

export async function lookupSpareparts(actor: Actor, branchId: number): Promise<Array<Pick<SparepartDto, "id" | "kode" | "nama" | "hargaJual" | "stok">>> {
  const requestedBranch = lookupBranch(actor, branchId);
  const rows = await prisma.sparepart.findMany({ where: { cabangId: requestedBranch }, orderBy: { nama: "asc" }, select: { id: true, kode: true, nama: true, hargaJual: true, stok: true } });
  return rows.map((row) => ({ id: row.id, kode: row.kode, nama: row.nama, hargaJual: formatMoney(row.hargaJual), stok: row.stok }));
}

export async function lookupSparepartByCode(actor: Actor, branchId: number, code: string): Promise<Pick<SparepartDto, "id" | "kode" | "nama" | "hargaBeli" | "hargaJual" | "stok" | "cabangId"> | null> {
  const requestedBranch = lookupBranch(actor, branchId);
  const normalizedCode = text(code, "Kode sparepart") as string;
  const row = await prisma.sparepart.findFirst({ where: { cabangId: requestedBranch, kodeNormalized: normalize(normalizedCode) }, select: { id: true, kode: true, nama: true, hargaBeli: true, hargaJual: true, stok: true, cabangId: true } });
  return row ? { ...row, hargaBeli: formatMoney(row.hargaBeli), hargaJual: formatMoney(row.hargaJual) } : null;
}

export async function lookupCustomers(actor: Actor, branchId: number): Promise<Array<Pick<CustomerDto, "id" | "nama" | "noHp" | "alamat">>> {
  const requestedBranch = lookupBranch(actor, branchId);
  return prisma.pelanggan.findMany({ where: { cabangId: requestedBranch }, orderBy: { nama: "asc" }, select: { id: true, nama: true, noHp: true, alamat: true } });
}

export async function lookupJasa(actor: Actor): Promise<Array<Pick<JasaDto, "id" | "nama" | "harga">>> {
  readScope(actor);
  const rows = await prisma.jasaService.findMany({ orderBy: { nama: "asc" }, select: { id: true, nama: true, harga: true } });
  return rows.map((row) => ({ id: row.id, nama: row.nama, harga: formatMoney(row.harga) }));
}

export async function lookupWallets(actor: Actor, branchId: number): Promise<Array<Pick<WalletDto, "id" | "nama" | "stokSaldo" | "biayaAdminDefault">>> {
  if (actor.role !== "admin") forbidden("Hanya admin yang dapat melihat data ini");
  const requestedBranch = lookupBranch(actor, branchId);
  const rows = await prisma.wallet.findMany({ where: { cabangId: requestedBranch }, orderBy: { nama: "asc" }, select: { id: true, nama: true, stokSaldo: true, biayaAdminDefault: true } });
  return rows.map((row) => ({ id: row.id, nama: row.nama, stokSaldo: row.stokSaldo === null ? null : formatMoney(row.stokSaldo), biayaAdminDefault: row.biayaAdminDefault === null ? null : formatMoney(row.biayaAdminDefault) }));
}

export async function listBranchOptions(actor: Actor): Promise<Array<Pick<BranchDto, "id" | "nama">>> {
  if (actor.role === "admin") {
    const rows = await prisma.cabang.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, nama: true } });
    return rows;
  }
  readScope(actor);
  if (!actor.branchId) return [];
  const row = await prisma.cabang.findUnique({ where: { id: actor.branchId }, select: { id: true, nama: true } });
  return row ? [row] : [];
}

function lookupBranch(actor: Actor, branchId: number): number {
  const requestedBranch = positiveId(branchId, "Cabang");
  try {
    readScope(actor, requestedBranch);
  } catch (error) {
    if (error instanceof AccessDeniedError && actor.role !== "admin" && actor.branchId !== requestedBranch) {
      throw new NotFoundError();
    }
    throw error;
  }
  return requestedBranch;
}

export function masterErrorResponse(error: unknown): { status: number; body: { error: string; code: string; requestId?: string } } {
  if (error instanceof MasterError) return { status: error.status, body: { error: error.message, code: error.code } };
  if (error instanceof AccessError) {
    return {
      status: error.status,
      body: {
        error: error.status === 401 ? "Authentication required" : error.status === 403 ? "Akses ditolak" : "Data tidak ditemukan",
        code: error.code,
      },
    };
  }
  return { status: 500, body: { error: "Terjadi kesalahan", code: "INTERNAL_ERROR", requestId: randomUUID() } };
}
