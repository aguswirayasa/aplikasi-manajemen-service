import { NextResponse } from "next/server";

import { masterErrorResponse, lookupSpareparts } from "../../../../lib/server/master";
import { requireActor } from "../../../../server/access";

type Context = { params: Promise<{ cabang_id: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { cabang_id: branchId } = await context.params;
    const data = await lookupSpareparts(await requireActor(), Number(branchId));
    return NextResponse.json(data.map((item) => ({ id: item.id, kode: item.kode, nama: item.nama, harga_jual: item.hargaJual, stok: item.stok })));
  } catch (error) {
    const response = masterErrorResponse(error);
    return NextResponse.json(response?.body ?? { error: "Terjadi kesalahan" }, { status: response?.status ?? 500 });
  }
}
