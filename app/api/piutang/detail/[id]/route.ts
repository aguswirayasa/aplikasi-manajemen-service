import { NextResponse } from "next/server";

import { saleLegacy } from "@/lib/server/legacy-operations";
import { operationReadError } from "@/lib/server/operation-read-response";
import { getReceivable } from "@/lib/server/queries/operations";
import { requireActor } from "@/server/access";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const actor = await requireActor();
    const id = Number((await context.params).id);
    if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: "ID piutang tidak valid.", code: "VALIDATION" }, { status: 400 });
    const detail = await getReceivable(actor, id);
    if (!detail || detail.remaining === "0.00") return NextResponse.json({ error: "Piutang tidak ditemukan.", code: "NOT_FOUND" }, { status: 404 });
    const legacy = saleLegacy(detail);
    return NextResponse.json({ data: detail, ...legacy });
  } catch (error) {
    const result = operationReadError(error);
    return NextResponse.json(result.body, { status: result.status });
  }
}
