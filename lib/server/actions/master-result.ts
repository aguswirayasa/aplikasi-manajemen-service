import { AccessError } from "../../../server/access";
import { MasterError } from "../master";
import type { MasterItem, MasterListResult } from "../master";

export type MasterActionErrorCode =
  | "AUTHENTICATION_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VALIDATION"
  | "UNKNOWN";

export type MasterActionFailure = {
  ok: false;
  code: MasterActionErrorCode;
  message: string;
};

/** Only plain DTO data crosses a Server Action boundary. */
export type MasterActionData = { id: number } | MasterListResult<MasterItem>;

export type MasterActionResult<T extends MasterActionData = MasterActionData> =
  | { ok: true; data: T }
  | MasterActionFailure;

/** Convert domain failures to a plain, safe value before crossing a Server Action boundary. */
export function toSafeMasterActionResult(error: unknown): MasterActionResult<never> {
  if (error instanceof AccessError) {
    if (error.code === "AUTHENTICATION_REQUIRED") {
      return { ok: false, code: "AUTHENTICATION_REQUIRED", message: "Sesi berakhir. Masuk kembali untuk melanjutkan." };
    }
    if (error.code === "FORBIDDEN") {
      return { ok: false, code: "FORBIDDEN", message: "Anda tidak memiliki akses untuk perubahan ini." };
    }
    return { ok: false, code: "NOT_FOUND", message: "Data tidak ditemukan." };
  }
  if (error instanceof MasterError) {
    if (error.code === "FORBIDDEN") {
      return { ok: false, code: "FORBIDDEN", message: "Anda tidak memiliki akses untuk perubahan ini." };
    }
    if (error.code === "NOT_FOUND") {
      return { ok: false, code: "NOT_FOUND", message: "Data tidak ditemukan." };
    }
    if (error.code === "VALIDATION") {
      return { ok: false, code: "VALIDATION", message: "Periksa kembali data yang diisi." };
    }
    return { ok: false, code: "CONFLICT", message: "Data tidak dapat dihapus atau diubah karena masih digunakan." };
  }
  return { ok: false, code: "UNKNOWN", message: "Perubahan tidak dapat disimpan. Coba lagi." };
}
