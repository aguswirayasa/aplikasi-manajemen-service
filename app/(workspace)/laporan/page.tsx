import { notFound } from "next/navigation";
import Link from "next/link";
import { Download, FileText } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/format-money";
import { listBranchOptions } from "@/lib/server/master";
import { currentBusinessDate, getReport, type Report } from "@/lib/server/reports";
import { requireActor } from "@/server/access";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined): string => Array.isArray(value) ? value[0] ?? "" : value ?? "";

function branchValue(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function monthRange(value: string): { from: string; to: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: value + "-01", to: value + "-" + String(last).padStart(2, "0") };
}

function dayLabel(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("id-ID", {
    timeZone: process.env.APP_TIMEZONE?.trim() || "Asia/Makassar",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default async function LaporanPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  if (actor.role !== "admin") notFound();
  const params = await searchParams;
  const today = currentBusinessDate();
  const tipe = one(params.tipe) === "bulanan" ? "bulanan" : "harian";
  const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(one(params.tanggal)) ? one(params.tanggal) : today;
  const bulan = /^\d{4}-\d{2}$/.test(one(params.bulan)) ? one(params.bulan) : today.slice(0, 7);
  const branchId = branchValue(one(params.cabang_id));
  const range = tipe === "bulanan" ? monthRange(bulan) : { from: tanggal, to: tanggal };
  const branches = await listBranchOptions(actor);
  let report: Report | null = null;
  let error = "";
  if (!range) {
    error = "Bulan laporan tidak valid.";
  } else {
    try {
      report = await getReport(actor, { branchId, ...range });
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Laporan tidak dapat dimuat.";
    }
  }
  const query = new URLSearchParams({ tipe, ...(tipe === "harian" ? { tanggal } : { bulan }), ...(branchId ? { cabang_id: String(branchId) } : {}) });
  const metrics = report ? [
    ["Total omzet", report.summary.totalOmzet, "Penjualan, service, dan top up"],
    ["Total modal", report.summary.totalModal, "HPP tersimpan"],
    ["Laba tersimpan", report.summary.totalLaba, "Belum dikurangi biaya operasional"],
    ["Saldo kas", report.summary.saldoKas, "Kas masuk dikurangi kas keluar"],
  ] as const : [];
  const rows = report ? [
    ...report.transactions.sales.map((row) => ({ ...row, type: "Penjualan" })),
    ...report.transactions.services.map((row) => ({ ...row, type: "Service" })),
    ...report.transactions.topUps.map((row) => ({ ...row, type: "Top up" })),
  ].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.id - b.id) : [];

  return (
    <section className="space-y-6" data-testid="report-page">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Laporan keuangan</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Ringkasan dan transaksi</h2>
          <p className="mt-1 text-sm text-muted-foreground">Semua nilai mengikuti formula aplikasi lama; valuasi stok memakai kondisi saat ini.</p>
        </div>
        {report ? <Button nativeButton={false} render={<Link href={"/laporan/export?" + query.toString()} />}><Download />Unduh CSV</Button> : null}
      </div>

      <Card>
        <CardHeader><CardTitle>Filter laporan</CardTitle><CardDescription>Pilih hari atau bulan bisnis dan cabang yang diizinkan.</CardDescription></CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-5" method="get">
            <Field><FieldLabel htmlFor="report-type">Tipe laporan</FieldLabel><NativeSelect id="report-type" name="tipe" defaultValue={tipe}><NativeSelectOption value="harian">Harian</NativeSelectOption><NativeSelectOption value="bulanan">Bulanan</NativeSelectOption></NativeSelect></Field>
            <Field><FieldLabel htmlFor="report-date">Tanggal harian</FieldLabel><Input id="report-date" name="tanggal" type="date" defaultValue={tanggal} /></Field>
            <Field><FieldLabel htmlFor="report-month">Bulan laporan</FieldLabel><Input id="report-month" name="bulan" type="month" defaultValue={bulan} /></Field>
            {actor.role === "admin" ? <Field><FieldLabel htmlFor="report-branch">Cabang</FieldLabel><NativeSelect id="report-branch" name="cabang_id" defaultValue={branchId ? String(branchId) : ""}><NativeSelectOption value="">Semua cabang</NativeSelectOption>{branches.map((branch) => <NativeSelectOption key={branch.id} value={String(branch.id)}>{branch.nama}</NativeSelectOption>)}</NativeSelect></Field> : null}
            <div className="flex items-end"><Button type="submit" variant="secondary">Tampilkan</Button></div>
          </form>
        </CardContent>
      </Card>

      {error ? <Alert variant="destructive" role="alert"><FileText /><AlertTitle>Laporan tidak tersedia</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
      {report ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([label, value, note]) => <Card key={label} size="sm"><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-xl tabular-nums">{formatMoney(value)}</CardTitle></CardHeader><CardContent><p className="text-xs text-muted-foreground">{note}</p></CardContent></Card>)}</div>
          <Card>
            <CardHeader><CardTitle>Rincian transaksi</CardTitle><CardDescription>{range?.from} sampai {range?.to} · {rows.length} transaksi</CardDescription></CardHeader>
            <CardContent>
              {rows.length ? <Table><TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Tipe</TableHead><TableHead>Nota</TableHead><TableHead>Pelanggan</TableHead><TableHead>Cabang</TableHead><TableHead className="text-right">Omzet</TableHead><TableHead className="text-right">Modal</TableHead><TableHead className="text-right">Laba</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.type + "-" + row.id}><TableCell>{dayLabel(row.date)}</TableCell><TableCell>{row.type}</TableCell><TableCell className="font-mono text-xs">{row.receipt}</TableCell><TableCell>{row.customer}</TableCell><TableCell>{row.branchName}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.revenue)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.capital)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.profit)}</TableCell></TableRow>)}</TableBody></Table> : <div className="rounded-lg border border-dashed border-border px-6 py-12 text-center"><FileText className="mx-auto text-muted-foreground" /><p className="mt-3 font-medium">Tidak ada transaksi pada periode ini</p></div>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Valuasi stok saat ini</CardTitle><CardDescription>Nilai ini bukan snapshot historis periode laporan.</CardDescription></CardHeader>
            <CardContent>{report.currentStock.length ? <Table><TableHeader><TableRow><TableHead>Kode</TableHead><TableHead>Sparepart</TableHead><TableHead>Cabang</TableHead><TableHead className="text-right">Stok</TableHead><TableHead className="text-right">Harga modal</TableHead><TableHead className="text-right">Nilai aset</TableHead></TableRow></TableHeader><TableBody>{report.currentStock.map((row) => <TableRow key={row.id}><TableCell className="font-mono text-xs">{row.code}</TableCell><TableCell>{row.name}</TableCell><TableCell>{row.branchName}</TableCell><TableCell className="text-right tabular-nums">{row.stock}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.buyPrice)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.assetValue)}</TableCell></TableRow>)}</TableBody></Table> : <p className="text-sm text-muted-foreground">Belum ada sparepart pada cabang ini.</p>}</CardContent>
          </Card>
        </>
      ) : null}
    </section>
  );
}
