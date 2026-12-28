import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { AccessError } from "../../../server/access";
import { DomainError } from "../operations";

export type OperationErrorCode =
  | "AUTHENTICATION_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "UNKNOWN";

export type OperationActionFailure = {
  ok: false;
  code: OperationErrorCode;
  message: string;
  fields?: Record<string, string>;
  requestId?: string;
};

export type OperationActionResult<T> = { ok: true; data: T } | OperationActionFailure;

function safeMessage(error: unknown): OperationActionFailure {
  if (error instanceof DomainError) {
    return { ok: false, code: error.code, message: error.message };
  }
  if (error instanceof AccessError) {
    return {
      ok: false,
      code: error.code,
      message: error.status === 401 ? "Sesi login diperlukan." : error.status === 403 ? "Anda tidak memiliki akses untuk tindakan ini." : "Data tidak ditemukan.",
    };
  }
  return { ok: false, code: "UNKNOWN", message: "Terjadi kesalahan. Coba lagi dengan ID permintaan " + randomUUID() + "." };
}

export async function safeOperationAction<T>(work: () => Promise<T>, paths: string[] = []): Promise<OperationActionResult<T>> {
  try {
    const data = await work();
    for (const path of paths) revalidatePath(path);
    return { ok: true, data };
  } catch (error) {
    return safeMessage(error);
  }
}
