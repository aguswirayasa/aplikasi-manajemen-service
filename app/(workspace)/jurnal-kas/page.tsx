import { notFound } from "next/navigation";
import Link from "next/link";
import { FileText, Plus } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/format-money";
import { getCashJournal, type CashJournal } from "@/lib/server/cash-journal";
import { listBranchOptions } from "@/lib/server/master";
import { currentBusinessDate } from "@/lib/server/reports";
import { requireActor } from "@/server/access";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined): string => Array.isArray(value) ? value[0] ?? "" : value ?? "";

function dateLabel(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("id-ID", {
    timeZone: process.env.APP_TIMEZONE?.trim() || "Asia/Makassar",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default async function JurnalKasPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActor();
  if (actor.role !== "admin") notFound();
  const params = await searchParams;
  const today = currentBusinessDate();
  const from = one(params.from) || today.slice(0, 8) + "01";
  const to = one(params.to) || today;
  const requestedBranch = Number(one(params.cabang_id));
  const branchId = Number.isSafeInteger(requestedBranch) && requestedBranch > 0 ? requestedBranch : undefined;
  const branches = await listBranchOptions(actor);
  let journal: CashJournal | null = null;
  let error = "";
  try {
    journal = await getCashJournal(actor, { branchId, from, to });
  } catch (cause) {
    error = cause instanceof Error ? cause.message : "Jurnal kas tidak dapat dimuat.";
  }
  const branchQuery = branchId ? "?cabang_id=" + branchId : "";

  return (
    <section className="page-in flex flex-col gap-6" data-testid="cash-journal">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-primary">Operasional</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-sidebar">Jurnal kas</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Kas masuk dicatat sebagai debit dan kas keluar sebagai kredit, lengkap dengan saldo berjalan.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button nativeButton={false} render={<Link href={"/kas-masuk/tambah" + branchQuery} />}><Plus data-icon="inline-start" />Kas masuk</Button>
          <Button variant="outline" nativeButton={false} render={<Link href={"/kas-keluar/tambah" + branchQuery} />}><Plus data-icon="inline-start" />Kas keluar</Button>
        </div>
      </div>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Daftar jurnal kas</CardTitle>
          <CardDescription>{journal ? journal.rows.length + " transaksi, diurutkan dari yang paling lama" : "Pilih periode jurnal"}</CardDescription>
        </CardHeader>
        <CardContent className="gap-4 py-4">
          <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,220px)_minmax(0,180px)_minmax(0,180px)_auto] lg:justify-start">
            <Field><FieldLabel htmlFor="journal-branch">Cabang</FieldLabel><NativeSelect id="journal-branch" className="w-full" name="cabang_id" defaultValue={branchId ? String(branchId) : ""}><NativeSelectOption value="">Semua cabang</NativeSelectOption>{branches.map((branch) => <NativeSelectOption key={branch.id} value={String(branch.id)}>{branch.nama}</NativeSelectOption>)}</NativeSelect></Field>
            <Field><FieldLabel htmlFor="journal-from">Dari</FieldLabel><Input id="journal-from" name="from" type="date" defaultValue={from} /></Field>
            <Field><FieldLabel htmlFor="journal-to">Sampai</FieldLabel><Input id="journal-to" name="to" type="date" defaultValue={to} /></Field>
            <div className="flex items-end"><Button type="submit" variant="secondary">Tampilkan</Button></div>
          </form>

          {error ? <Alert variant="destructive" role="alert"><FileText aria-hidden="true" /><AlertTitle>Jurnal kas tidak tersedia</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
          {journal ? (
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Item</TableHead>{branchId ? null : <TableHead>Cabang</TableHead>}<TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Kredit</TableHead><TableHead className="text-right">Saldo</TableHead></TableRow></TableHeader>
                <TableBody>
                  <TableRow className="bg-muted/30"><TableCell colSpan={branchId ? 4 : 5} className="font-medium">Saldo awal</TableCell><TableCell className="text-right font-medium tabular-nums">{formatMoney(journal.openingBalance)}</TableCell></TableRow>
                  {journal.rows.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell>{dateLabel(row.date)}</TableCell>
                      <TableCell className="min-w-48 whitespace-normal"><p className="font-medium">{row.item}</p>{row.item === row.source ? null : <p className="text-xs text-muted-foreground">{row.source}</p>}</TableCell>
                      {branchId ? null : <TableCell>{row.branchName}</TableCell>}
                      <TableCell className="text-right tabular-nums">{formatMoney(row.debit)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(row.credit)}</TableCell>
                      <TableCell className={"text-right font-medium tabular-nums" + (row.balance.startsWith("-") ? " text-destructive" : "")}>{formatMoney(row.balance)}</TableCell>
                    </TableRow>
                  ))}
                  {journal.rows.length === 0 ? <TableRow><TableCell colSpan={branchId ? 5 : 6} className="py-10 text-center text-muted-foreground">Belum ada transaksi kas pada periode ini</TableCell></TableRow> : null}
                </TableBody>
                <TableFooter><TableRow><TableCell colSpan={branchId ? 2 : 3}>Total dan saldo akhir</TableCell><TableCell className="text-right tabular-nums">{formatMoney(journal.totalDebit)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(journal.totalCredit)}</TableCell><TableCell className={"text-right tabular-nums" + (journal.closingBalance.startsWith("-") ? " text-destructive" : "")}>{formatMoney(journal.closingBalance)}</TableCell></TableRow></TableFooter>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
