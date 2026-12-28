import { createHash } from "node:crypto";

import type { Prisma } from "../../generated/prisma/client";
import { prisma } from "./db";
import { isRole, type Actor, type Role } from "../../server/access";

export type { Actor };

export type DomainStatus = 403 | 404 | 409 | 422;
export type DomainCode = "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "VALIDATION";
export type Tx = Prisma.TransactionClient;

/** Safe, user-facing error for a rejected business command. */
export class DomainError extends Error {
  constructor(
    message: string,
    public readonly status: DomainStatus,
    public readonly code: DomainCode,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export function validation(message: string): never {
  throw new DomainError(message, 422, "VALIDATION");
}

export function forbidden(message = "Anda tidak memiliki akses untuk melakukan tindakan ini"): never {
  throw new DomainError(message, 403, "FORBIDDEN");
}

export function notFound(message = "Data tidak ditemukan"): never {
  throw new DomainError(message, 404, "NOT_FOUND");
}

export function conflict(message: string): never {
  throw new DomainError(message, 409, "CONFLICT");
}

export function positiveId(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    validation(`${label} tidak valid`);
  }
  return value;
}

export function positiveQuantity(value: unknown, label = "Jumlah"): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    validation(`${label} harus bilangan bulat positif`);
  }
  return value;
}

export function operationKey(value: unknown): string {
  if (typeof value !== "string") validation("Kunci operasi harus diisi");
  const key = value.trim();
  if (!key || key.length > 200) validation("Kunci operasi tidak valid");
  return key;
}

export function textValue(value: unknown, label: string, required = true): string | null {
  if (typeof value !== "string") {
    if (!required) return null;
    validation(`${label} harus diisi`);
  }
  const result = value.trim();
  if (!result && required) validation(`${label} harus diisi`);
  return result || null;
}

export function canonicalize(value: unknown): unknown {
  if (typeof value === "bigint") return `${value}n`;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}

export function stableJson(value: unknown): string {
  const result = JSON.stringify(canonicalize(value));
  if (result === undefined) validation("Payload operasi tidak valid");
  return result;
}

export function hashPayload(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

function serializeResult(value: unknown): string {
  const result = JSON.stringify(value, (_key, entry: unknown) => (typeof entry === "bigint" ? `${entry}` : entry));
  if (result === undefined) throw new Error("Mutation result is not serializable");
  return result;
}

function parseResult<T>(value: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    conflict("Hasil operasi tersimpan tidak dapat dibaca");
  }
}

function prismaCode(error: unknown): string | undefined {
  return error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}

function isUniqueError(error: unknown): boolean {
  return prismaCode(error) === "P2002" || (error instanceof Error && /unique constraint/i.test(error.message));
}

/**
 * SQLite may report a write conflict after the entire interactive transaction
 * has rolled back. Only those errors are retried, and each retry re-enters the
 * operation from its durable claim.
 */
function isRetryableSqliteError(error: unknown): boolean {
  const code = prismaCode(error);
  const message = error instanceof Error ? error.message : String(error);
  return code === "P2034" || (code === "P1008" && /timed out/i.test(message)) || /SQLITE_BUSY|SQLITE_LOCKED|database (?:is )?locked|database table is locked|write conflict/i.test(message);
}

function resultId(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const id = (value as { id?: unknown }).id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export async function assertCurrentActor(tx: Tx, actor: Actor): Promise<{ id: number; role: Role; branchId: number | null }> {
  if (!Number.isSafeInteger(actor.id) || actor.id <= 0 || !isRole(actor.role)) forbidden();
  const current = await tx.user.findUnique({
    where: { id: actor.id },
    select: { id: true, role: true, cabangId: true, aktif: true },
  });
  if (!current || !current.aktif || !isRole(current.role)) forbidden("Akun tidak aktif atau sesi sudah tidak berlaku");
  if (current.role !== actor.role || (current.role !== "admin" && current.cabangId !== actor.branchId)) {
    forbidden("Hak akses atau cabang akun sudah berubah");
  }
  return { id: current.id, role: current.role, branchId: current.cabangId };
}

export async function ensureActiveBranch(tx: Tx, branchId: number): Promise<void> {
  positiveId(branchId, "Cabang");
  const branch = await tx.cabang.findFirst({ where: { id: branchId, aktif: true }, select: { id: true } });
  if (!branch) notFound("Cabang tidak ditemukan atau tidak aktif");
}

export async function resolveWriteBranch(tx: Tx, actor: Actor, requested?: number): Promise<number> {
  const current = await assertCurrentActor(tx, actor);
  if (current.role === "admin") {
    if (requested === undefined) validation("Pilih cabang terlebih dahulu");
    const branchId = positiveId(requested, "Cabang");
    await ensureActiveBranch(tx, branchId);
    return branchId;
  }
  if (!current.branchId) forbidden("Akun non-admin wajib memiliki cabang aktif");
  if (requested !== undefined && requested !== current.branchId) forbidden();
  await ensureActiveBranch(tx, current.branchId);
  return current.branchId;
}

export async function assertScopedBranch(tx: Tx, actor: Actor, branchId: number): Promise<void> {
  const current = await assertCurrentActor(tx, actor);
  positiveId(branchId, "Cabang");
  if (current.role !== "admin" && current.branchId !== branchId) notFound();
}

/** Teknisi only records, updates, completes, and marks service as paid; every other mutation is admin-only. */
const TECHNICIAN_OPERATIONS = new Set(["repair.create", "repair.edit", "repair.complete", "repair.pay"]);

export async function runOperation<T>(
  actor: Actor,
  kind: string,
  keyInput: unknown,
  payload: unknown,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (actor.role !== "admin" && !TECHNICIAN_OPERATIONS.has(kind)) forbidden();
  const key = operationKey(keyInput);
  const payloadHash = hashPayload(payload);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        // Reads are allowed before the claim. The claim is the first write in
        // this transaction, so no business side effect can precede it.
        await assertCurrentActor(tx, actor);
        const identity = { actorId_key: { actorId: actor.id, key } };
        let request = await tx.mutationRequest.findUnique({ where: identity });
        if (request) {
          if (request.kind !== kind || request.payloadHash !== payloadHash) {
            conflict("Kunci operasi sudah digunakan untuk payload berbeda");
          }
          if (!request.resultJson) conflict("Hasil operasi tersimpan tidak tersedia");
          return parseResult<T>(request.resultJson);
        }

        try {
          request = await tx.mutationRequest.create({
            data: { actorId: actor.id, key, kind, payloadHash },
          });
        } catch (error) {
          if (!isUniqueError(error)) throw error;
          request = await tx.mutationRequest.findUnique({ where: identity });
          if (!request || request.kind !== kind || request.payloadHash !== payloadHash) {
            conflict("Kunci operasi sudah digunakan untuk payload berbeda");
          }
          if (!request.resultJson) conflict("Hasil operasi tersimpan tidak tersedia");
          return parseResult<T>(request.resultJson);
        }

        const result = await work(tx);
        await tx.mutationRequest.update({
          where: identity,
          data: { resultId: resultId(result), resultJson: serializeResult(result) },
        });
        return result;
      }, { maxWait: 5_000, timeout: 15_000 });
    } catch (error) {
      if (error instanceof DomainError || !isRetryableSqliteError(error) || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw new Error("Operation retry exhausted");
}

export function domainErrorResponse(error: unknown): { status: number; body: { error: string; code: string } } {
  if (error instanceof DomainError) return { status: error.status, body: { error: error.message, code: error.code } };
  return { status: 500, body: { error: "Terjadi kesalahan", code: "INTERNAL_ERROR" } };
}
