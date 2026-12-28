import { NextResponse } from "next/server";

import { lookupWallets, masterErrorResponse } from "../../../../lib/server/master";
import { requireActor } from "../../../../server/access";

type Context = { params: Promise<{ cabang_id: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { cabang_id: branchId } = await context.params;
    const data = await lookupWallets(await requireActor(), Number(branchId));
    return NextResponse.json(data.map((item) => ({ id: item.id, nama: item.nama, stok_saldo: item.stokSaldo, biaya_admin_default: item.biayaAdminDefault })));
  } catch (error) {
    const response = masterErrorResponse(error);
    return NextResponse.json(response?.body ?? { error: "Terjadi kesalahan" }, { status: response?.status ?? 500 });
  }
}
