import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json(
    { error: "Gunakan POST /api/auth/signout untuk keluar." },
    { status: 405 },
  );
}
