import { listBranchOptions } from "@/lib/server/master";
import { currentBusinessDate, getReport, renderReportCsv } from "@/lib/server/reports";
import { AccessError, AuthenticationError, requireActor } from "@/server/access";

function positive(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function range(params: URLSearchParams): { from: string; to: string; label: string; type: string } {
  const today = currentBusinessDate();
  if (params.get("tipe") === "bulanan") {
    const value = params.get("bulan") || today.slice(0, 7);
    const match = /^(\d{4})-(\d{2})$/.exec(value);
    if (!match) throw new Error("Bulan laporan tidak valid");
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) throw new Error("Bulan laporan tidak valid");
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { from: value + "-01", to: value + "-" + String(last).padStart(2, "0"), label: value, type: "bulanan" };
  }
  const value = params.get("tanggal") || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Tanggal laporan tidak valid");
  return { from: value, to: value, label: value, type: "harian" };
}

export async function GET(request: Request) {
  try {
    const actor = await requireActor();
    const url = new URL(request.url);
    const branchId = positive(url.searchParams.get("cabang_id"));
    const period = range(url.searchParams);
    const [report, branches] = await Promise.all([
      getReport(actor, { branchId, from: period.from, to: period.to }),
      listBranchOptions(actor),
    ]);
    const branchName = branchId
      ? branches.find((branch) => branch.id === branchId)?.nama ?? "Cabang tidak dikenal"
      : actor.role === "admin" ? "Semua Cabang" : branches[0]?.nama ?? "Cabang";
    const csv = renderReportCsv(report, { branchName, from: period.from, to: period.to });
    return new Response(csv, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": "attachment; filename=\"Laporan_Keuangan_" + period.type + "_" + period.label + ".csv\"",
        "Content-Type": "text/csv; charset=utf-8",
      },
    });
  } catch (error) {
    if (error instanceof AuthenticationError) return Response.json({ error: "Authentication required" }, { status: 401 });
    if (error instanceof AccessError) return Response.json({ error: "Access denied" }, { status: error.status });
    if (error instanceof Error && /tanggal|bulan|periode/i.test(error.message)) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    return Response.json({ error: "Laporan tidak dapat dibuat" }, { status: 500 });
  }
}
