import { NextResponse } from "next/server";

import { lookupCustomers, masterErrorResponse } from "../../../../lib/server/master";
import { requireActor } from "../../../../server/access";

type Context = { params: Promise<{ cabang_id: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { cabang_id: branchId } = await context.params;
    const data = await lookupCustomers(await requireActor(), Number(branchId));
    return NextResponse.json(data.map((item) => ({ id: item.id, nama: item.nama, no_hp: item.noHp, alamat: item.alamat })));
  } catch (error) {
    const response = masterErrorResponse(error);
    return NextResponse.json(response?.body ?? { error: "Terjadi kesalahan" }, { status: response?.status ?? 500 });
  }
}
