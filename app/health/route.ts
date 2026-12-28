import { prisma } from "@/lib/server/db";

export async function GET() {
  try {
    await prisma.cabang.findFirst({ select: { id: true } });
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
