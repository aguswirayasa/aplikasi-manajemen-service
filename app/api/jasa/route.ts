import { NextResponse } from "next/server";

import { lookupJasa, masterErrorResponse } from "../../../lib/server/master";
import { requireActor } from "../../../server/access";

export async function GET(): Promise<Response> {
  try {
    return NextResponse.json(await lookupJasa(await requireActor()));
  } catch (error) {
    const response = masterErrorResponse(error);
    return NextResponse.json(response?.body ?? { error: "Terjadi kesalahan" }, { status: response?.status ?? 500 });
  }
}
