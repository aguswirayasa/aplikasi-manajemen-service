import { NextResponse } from "next/server";

import { lookupSparepartByCode, masterErrorResponse } from "../../../../../lib/server/master";
import { requireActor } from "../../../../../server/access";

type Context = { params: Promise<{ cabang_id: string; code: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { cabang_id: branchId, code } = await context.params;
    const data = await lookupSparepartByCode(await requireActor(), Number(branchId), code);
    if (!data) return NextResponse.json({ success: false, error: "not found", message: `Sparepart dengan kode '${code}' tidak ditemukan` });
    return NextResponse.json({ success: true, data: { id: data.id, kode: data.kode, nama: data.nama, harga_beli: data.hargaBeli, harga_jual: data.hargaJual, stok: data.stok, cabang_id: data.cabangId } });
  } catch (error) {
    const response = masterErrorResponse(error);
    return NextResponse.json(response?.body ?? { error: "Terjadi kesalahan" }, { status: response?.status ?? 500 });
  }
}
