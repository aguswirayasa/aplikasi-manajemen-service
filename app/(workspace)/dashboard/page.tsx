import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, RefreshCw } from "lucide-react";

import { DashboardRefresh } from "@/components/dashboard-refresh";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { formatMoney } from "@/lib/format-money";
import { listBranchOptions } from "@/lib/server/master";
import { getDashboard } from "@/lib/server/reports";
import { requireActor } from "@/server/access";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function positive(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  if (actor.role !== "admin") redirect("/service");
  const params = await searchParams;
  const branchId = positive(one(params.cabang_id));
  const [metrics, branches] = await Promise.all([getDashboard(actor, { branchId }), listBranchOptions(actor)]);
  const refreshed = new Date(metrics.refreshTimestamp).toLocaleString("id-ID", {
    timeZone: process.env.APP_TIMEZONE?.trim() || "Asia/Makassar",
    dateStyle: "medium",
    timeStyle: "short",
  });
  const counts = [
    ["Penjualan sparepart", metrics.penjualanHari, "transaksi hari ini"],
    ["Service HP", metrics.serviceHari, "tiket masuk hari ini"],
    ["Top up & pulsa", metrics.topupHari, "transaksi hari ini"],
  ] as const;

  return (
    <section className="space-y-6" data-testid="dashboard">
      <DashboardRefresh />
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Ringkasan operasional</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Dashboard hari ini</h2>
          <p className="mt-1 text-sm text-muted-foreground">Pantau transaksi, laba tersimpan, kas, dan piutang.</p>
        </div>
        {actor.role === "admin" ? (
          <form className="flex items-end gap-2" method="get">
            <Field>
              <FieldLabel htmlFor="dashboard-branch">Cabang</FieldLabel>
              <NativeSelect id="dashboard-branch" name="cabang_id" defaultValue={branchId ? String(branchId) : ""}>
                <NativeSelectOption value="">Semua cabang</NativeSelectOption>
                {branches.map((branch) => <NativeSelectOption key={branch.id} value={String(branch.id)}>{branch.nama}</NativeSelectOption>)}
              </NativeSelect>
            </Field>
            <Button type="submit" variant="secondary">Terapkan</Button>
          </form>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {counts.map(([label, value, detail]) => (
          <Card key={label} size="sm">
            <CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-2xl tabular-nums">{value}</CardTitle></CardHeader>
            <CardContent><p className="text-xs text-muted-foreground">{detail}</p></CardContent>
          </Card>
        ))}
        <Card size="sm" className="bg-primary text-primary-foreground">
          <CardHeader><CardDescription className="text-primary-foreground/75">Laba tersimpan</CardDescription><CardTitle className="text-2xl tabular-nums">{formatMoney(metrics.totalLaba)}</CardTitle></CardHeader>
          <CardContent><p className="text-xs text-primary-foreground/75">Bukan laba setelah biaya operasional.</p></CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="bg-sidebar text-sidebar-foreground">
          <CardHeader><CardDescription className="text-sidebar-foreground/70">Saldo kas hari ini</CardDescription><CardTitle className="text-2xl tabular-nums">{formatMoney(metrics.saldoKas)}</CardTitle></CardHeader>
          <CardContent><p className="text-xs text-sidebar-foreground/70">Kas masuk dikurangi kas keluar pada hari bisnis ini.</p></CardContent>
        </Card>
        <Card>
          <CardHeader><CardDescription>Total piutang aktif</CardDescription><CardTitle className="text-2xl tabular-nums">{formatMoney(metrics.totalPiutang)}</CardTitle></CardHeader>
          <CardContent><Button variant="link" className="w-fit px-0" nativeButton={false} render={<Link href="/piutang" />}>Lihat buku piutang <ArrowRight /></Button></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Arus kas hari ini</CardTitle><CardDescription>Pergerakan kas yang tercatat.</CardDescription></CardHeader>
          <CardContent>
            <Link className="flex min-h-11 items-center justify-between rounded-md px-2 hover:bg-muted" href="/kas-masuk"><span className="flex items-center gap-2"><ArrowDownToLine className="text-emerald-600" />Kas masuk</span><strong className="tabular-nums">{formatMoney(metrics.kasMasuk)}</strong></Link>
            <Link className="flex min-h-11 items-center justify-between rounded-md px-2 hover:bg-muted" href="/kas-keluar"><span className="flex items-center gap-2"><ArrowUpFromLine className="text-rose-600" />Kas keluar</span><strong className="tabular-nums">{formatMoney(metrics.kasKeluar)}</strong></Link>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-2"><RefreshCw className="size-3.5" />Diperbarui otomatis setiap 30 detik · <time dateTime={metrics.refreshTimestamp} data-testid="dashboard-refresh-timestamp" data-refresh-timestamp={metrics.refreshTimestamp}>{refreshed}</time></span>
        <Button variant="link" nativeButton={false} render={<Link href={"/laporan" + (branchId ? "?cabang_id=" + branchId : "")} />}>Buka laporan <ArrowRight /></Button>
      </div>
    </section>
  );
}
