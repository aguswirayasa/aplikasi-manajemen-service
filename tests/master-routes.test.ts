import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(async () => ({ id: 1, role: "admin" as const, branchId: null })),
  lookupSpareparts: vi.fn(async () => [{ id: 1, kode: "SP-1", nama: "Part", hargaJual: "150000.25", stok: 4 }]),
  lookupSparepartByCode: vi.fn(async (): Promise<{ id: number; kode: string; nama: string; hargaBeli: string; hargaJual: string; stok: number; cabangId: number } | null> => ({ id: 1, kode: "SP-1", nama: "Part", hargaBeli: "98000.25", hargaJual: "150000.25", stok: 4, cabangId: 1 })),
  lookupCustomers: vi.fn(async () => [{ id: 2, nama: "Customer", noHp: "0812", alamat: "Address" }]),
  lookupJasa: vi.fn(async () => [{ id: 3, nama: "Service", harga: "50000.00" }]),
  lookupWallets: vi.fn(async () => [{ id: 4, nama: "Wallet", stokSaldo: "100000.00", biayaAdminDefault: "2000.50" }]),
}));

vi.mock("../server/access", async () => {
  const actual = await vi.importActual<typeof import("../server/access")>("../server/access");
  return { ...actual, requireActor: mocks.requireActor };
});
vi.mock("../lib/server/master", async () => {
  const actual = await vi.importActual<typeof import("../lib/server/master")>("../lib/server/master");
  return {
    ...actual,
    lookupSpareparts: mocks.lookupSpareparts,
    lookupSparepartByCode: mocks.lookupSparepartByCode,
    lookupCustomers: mocks.lookupCustomers,
    lookupJasa: mocks.lookupJasa,
    lookupWallets: mocks.lookupWallets,
  };
});

import { GET as getSpareparts } from "../app/api/sparepart/[cabang_id]/route";
import { GET as scanSparepart } from "../app/api/scan-sparepart/[cabang_id]/[code]/route";
import { GET as getCustomers } from "../app/api/pelanggan/[cabang_id]/route";
import { GET as getJasa } from "../app/api/jasa/route";
import { GET as getWallets } from "../app/api/wallet/[cabang_id]/route";
import { NotFoundError } from "../server/access";

const context = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

describe("legacy-compatible master lookups", () => {
  it("maps sparepart lookup DTOs to the consumed snake_case keys", async () => {
    const response = await getSpareparts(new Request("http://service.test"), context({ cabang_id: "1" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: 1, kode: "SP-1", nama: "Part", harga_jual: "150000.25", stok: 4 }]);
    expect(mocks.lookupSpareparts).toHaveBeenCalledWith(expect.anything(), 1);
  });

  it("keeps scan success/error envelopes and safe money strings", async () => {
    const response = await scanSparepart(new Request("http://service.test"), context({ cabang_id: "1", code: "SP-1" }));
    expect(await response.json()).toEqual({ success: true, data: { id: 1, kode: "SP-1", nama: "Part", harga_beli: "98000.25", harga_jual: "150000.25", stok: 4, cabang_id: 1 } });
    mocks.lookupSparepartByCode.mockResolvedValueOnce(null);
    const missing = await scanSparepart(new Request("http://service.test"), context({ cabang_id: "1", code: "missing" }));
    expect(await missing.json()).toMatchObject({ success: false, error: "not found" });
  });

  it("preserves customer, jasa and wallet lookup keys", async () => {
    const customers = await getCustomers(new Request("http://service.test"), context({ cabang_id: "1" }));
    const jasa = await getJasa();
    const wallets = await getWallets(new Request("http://service.test"), context({ cabang_id: "1" }));
    expect(await customers.json()).toEqual([{ id: 2, nama: "Customer", no_hp: "0812", alamat: "Address" }]);
    expect(await jasa.json()).toEqual([{ id: 3, nama: "Service", harga: "50000.00" }]);
    expect(await wallets.json()).toEqual([{ id: 4, nama: "Wallet", stok_saldo: "100000.00", biaya_admin_default: "2000.50" }]);
  });

  it("returns 404 when the server boundary rejects a foreign branch lookup", async () => {
    mocks.lookupSpareparts.mockRejectedValueOnce(new NotFoundError());
    const response = await getSpareparts(new Request("http://service.test"), context({ cabang_id: "2" }));
    expect(response.status).toBe(404);
  });
});
