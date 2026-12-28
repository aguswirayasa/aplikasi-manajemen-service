import { randomUUID } from "node:crypto";

import { AccessError } from "@/server/access";
import { DomainError } from "@/lib/server/operations";

export function operationReadError(error: unknown): { status: number; body: { error: string; code: string; requestId?: string } } {
  if (error instanceof AccessError) {
    return {
      status: error.status,
      body: {
        error: error.status === 401 ? "Sesi login diperlukan." : error.status === 403 ? "Anda tidak memiliki akses untuk data ini." : "Data tidak ditemukan.",
        code: error.code,
      },
    };
  }
  if (error instanceof DomainError) return { status: error.status, body: { error: error.message, code: error.code } };
  return { status: 500, body: { error: "Terjadi kesalahan. Coba lagi.", code: "UNKNOWN", requestId: randomUUID() } };
}
