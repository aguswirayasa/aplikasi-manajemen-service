import { describe, expect, it } from "vitest";

import {
  MasterConflictError,
  MasterError,
  MasterValidationError,
} from "../lib/server/master";
import { toSafeMasterActionResult } from "../lib/server/actions/master-result";
import type { MasterActionResult } from "../lib/server/actions/master-result";
import {
  AccessDeniedError,
  AuthenticationError,
  NotFoundError,
} from "../server/access";

describe("master server-action boundary", () => {
  it.each([
    [new AuthenticationError(), "AUTHENTICATION_REQUIRED", "Sesi berakhir. Masuk kembali untuk melanjutkan."],
    [new AccessDeniedError(), "FORBIDDEN", "Anda tidak memiliki akses untuk perubahan ini."],
    [new NotFoundError(), "NOT_FOUND", "Data tidak ditemukan."],
    [new MasterConflictError("Data masih dipakai transaksi."), "CONFLICT", "Data tidak dapat dihapus atau diubah karena masih digunakan."],
    [new MasterConflictError("Cabang lain.", 403), "FORBIDDEN", "Anda tidak memiliki akses untuk perubahan ini."],
    [new MasterError("Tidak ada.", 404, "NOT_FOUND"), "NOT_FOUND", "Data tidak ditemukan."],
    [new MasterValidationError("Harga jual harus lebih besar atau sama dengan harga beli"), "VALIDATION", "Periksa kembali data yang diisi."],
  ])("maps %s to a serializable safe result", (error, code, message) => {
    const result = toSafeMasterActionResult(error);

    expect(result).toEqual({ ok: false, code, message });
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(result).not.toHaveProperty("stack");
  });

  it("does not expose arbitrary runtime exception details", () => {
    const result: MasterActionResult<never> = toSafeMasterActionResult(new Error("sqlite path C:\\secret\\db.sqlite"));

    expect(result).toEqual({
      ok: false,
      code: "UNKNOWN",
      message: "Perubahan tidak dapat disimpan. Coba lagi.",
    });
    expect(JSON.stringify(result)).not.toContain("sqlite");
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});
