import { NextResponse } from "next/server";

import { repairLegacy } from "@/lib/server/legacy-operations";
import { operationReadError } from "@/lib/server/operation-read-response";
import { getRepair } from "@/lib/server/queries/operations";
import { requireActor } from "@/server/access";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const actor = await requireActor();
    const id = Number((await context.params).id);
    if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: "ID service tidak valid.", code: "VALIDATION" }, { status: 400 });
    const detail = await getRepair(actor, id);
    if (!detail) return NextResponse.json({ error: "Data service tidak ditemukan.", code: "NOT_FOUND" }, { status: 404 });
    const legacy = repairLegacy(detail);
    return NextResponse.json({ data: detail, ...legacy });
  } catch (error) {
    const result = operationReadError(error);
    return NextResponse.json(result.body, { status: result.status });
  }
}
