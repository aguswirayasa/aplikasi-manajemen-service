"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Check,
  CircleAlert,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  LoaderCircle,
  Plus,
  Printer,
  Search,
  Trash2,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  completeRepairAction,
  deleteRepairAction,
  payRepairAction,
} from "@/lib/server/actions/repairs";
import {
  deleteManualCashAction,
  deletePaymentAction,
  deleteReturnAction,
  savePaymentAction,
} from "@/lib/server/actions/finance";
import { deleteSaleAction } from "@/lib/server/actions/sales";
import { deleteTopUpAction } from "@/lib/server/actions/topups";
import type { OperationActionResult } from "@/lib/server/actions/operation-result";
import type { Actor } from "@/server/access";
import type { BranchOption } from "@/lib/server/queries/operations";
import { formatMoney } from "@/lib/format-money";
import { SERVICE_STATUS_LABELS, serviceStatusLabel } from "@/lib/service-status";

export type OperationKind = "sales" | "repairs" | "topups" | "returns" | "receivables" | "cashIn" | "cashOut";
export type OperationRecord = { id: number; [key: string]: unknown };
export type OperationListData = { items: OperationRecord[]; total: number; page: number; pageSize: number };

const routeNames: Record<OperationKind, string> = {
  sales: "penjualan",
  repairs: "service",
  topups: "topup",
  returns: "retur",
  receivables: "piutang",
  cashIn: "kas-masuk",
  cashOut: "kas-keluar",
};

const singularNames: Record<OperationKind, string> = {
  sales: "penjualan",
  repairs: "service",
  topups: "top up",
  returns: "retur",
  receivables: "piutang",
  cashIn: "kas masuk",
  cashOut: "kas keluar",
};

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "operation-" + Date.now();
}

function readValue(row: OperationRecord, key: string): string {
  const value = row[key];
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

function moneyValue(row: OperationRecord, key: string): string { const value = row[key]; return value === null || value === undefined || value === "" ? "—" : formatMoney(String(value)); }

function dateValue(value: unknown): string {
  if (!value) return "—";
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.valueOf()) ? String(value) : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(parsed);
}

function statusLabel(value: unknown): string {
  const status = String(value ?? "").toLowerCase();
  if (status === "lunas") return "Lunas";
  if (status === "kasbon") return "Kasbon";
  if (status in SERVICE_STATUS_LABELS) return serviceStatusLabel(status);
  if (status === "pelanggan") return "Pelanggan";
  if (status === "supplier") return "Supplier";
  if (status === "manual") return "Manual";
  return value ? String(value) : "—";
}

function statusBadge(value: unknown) {
  const status = String(value ?? "").toLowerCase();
  return <Badge variant={status === "kasbon" || status === "proses" ? "secondary" : status === "dibayar" || status === "lunas" ? "default" : "outline"}>{statusLabel(value)}</Badge>;
}

function titleOf(kind: OperationKind, row: OperationRecord): string {
  if (kind === "cashIn" || kind === "cashOut") return readValue(row, "source") + " #" + row.id;
  return readValue(row, "receipt");
}

function columnsFor(kind: OperationKind): string[] {
  if (kind === "sales") return ["Nota", "Tanggal", "Pelanggan", "Total", "Dibayar", "Sisa", "Status"];
  if (kind === "repairs") return ["Nota", "Tanggal", "Pelanggan", "Perangkat", "Status", "Total"];
  if (kind === "topups") return ["Nota", "Tanggal", "Pelanggan", "Wallet", "Nominal", "Harga jual"];
  if (kind === "returns") return ["Nota", "Tanggal", "Tipe", "Sparepart", "Jumlah", "Nominal"];
  if (kind === "receivables") return ["Nota", "Tanggal", "Pelanggan", "Total", "Dibayar", "Sisa"];
  return ["Tanggal", "Sumber", "Keterangan", "Nominal", "Asal"];
}

function rowCells(kind: OperationKind, row: OperationRecord): React.ReactNode {
  if (kind === "sales") return <><TableCell className="font-mono text-xs text-primary">{readValue(row, "receipt")}</TableCell><TableCell>{dateValue(row.date)}</TableCell><TableCell className="font-medium">{readValue(row, "customer")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "total")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "paid")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "remaining")}</TableCell><TableCell>{statusBadge(row.paymentMode)}</TableCell></>;
  if (kind === "repairs") return <><TableCell className="font-mono text-xs text-primary">{readValue(row, "receipt")}</TableCell><TableCell>{dateValue(row.date)}</TableCell><TableCell className="font-medium">{readValue(row, "customer")}</TableCell><TableCell>{readValue(row, "device")}</TableCell><TableCell>{statusBadge(row.status)}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "total")}</TableCell></>;
  if (kind === "topups") return <><TableCell className="font-mono text-xs text-primary">{readValue(row, "receipt")}</TableCell><TableCell>{dateValue(row.date)}</TableCell><TableCell className="font-medium">{readValue(row, "customer")}</TableCell><TableCell>{readValue(row, "walletName")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "nominal")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "sellingPrice")}</TableCell></>;
  if (kind === "returns") return <><TableCell className="font-mono text-xs text-primary">{readValue(row, "receipt")}</TableCell><TableCell>{dateValue(row.date)}</TableCell><TableCell>{statusBadge(row.type)}</TableCell><TableCell>{readValue(row, "sparepartName")}</TableCell><TableCell className="text-right tabular-nums">{readValue(row, "quantity")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "amount")}</TableCell></>;
  if (kind === "receivables") return <><TableCell className="font-mono text-xs text-primary">{readValue(row, "receipt")}</TableCell><TableCell>{dateValue(row.date)}</TableCell><TableCell className="font-medium">{readValue(row, "customer")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "total")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "paid")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "remaining")}</TableCell></>;
  return <><TableCell>{dateValue(row.date)}</TableCell><TableCell className="font-medium">{readValue(row, "source")}</TableCell><TableCell className="max-w-[280px] truncate">{readValue(row, "description")}</TableCell><TableCell className="text-right tabular-nums">{moneyValue(row, "amount")}</TableCell><TableCell>{statusBadge(row.origin)}</TableCell></>;
}

function mobileDetails(kind: OperationKind, row: OperationRecord): React.ReactNode {
  if (kind === "sales") return <><p>{dateValue(row.date)} · {readValue(row, "customer")}</p><div className="grid grid-cols-2 gap-3"><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Total</span><span className="tabular-nums">{moneyValue(row, "total")}</span></p><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Sisa</span><span className="tabular-nums">{moneyValue(row, "remaining")}</span></p></div>{statusBadge(row.paymentMode)}</>;
  if (kind === "repairs") return <><p>{dateValue(row.date)} · {readValue(row, "customer")}</p><p>{readValue(row, "device")}</p><div className="flex items-center justify-between gap-3">{statusBadge(row.status)}<span className="tabular-nums">{moneyValue(row, "total")}</span></div></>;
  if (kind === "topups") return <><p>{dateValue(row.date)} · {readValue(row, "customer")}</p><p>{readValue(row, "walletName")}</p><div className="flex items-center justify-between gap-3"><span>Nominal</span><span className="tabular-nums">{moneyValue(row, "nominal")}</span></div></>;
  if (kind === "returns") return <><p>{dateValue(row.date)} · {statusLabel(row.type)}</p><p>{readValue(row, "sparepartName")} · {readValue(row, "quantity")} pcs</p><p className="tabular-nums">{moneyValue(row, "amount")}</p></>;
  if (kind === "receivables") return <><p>{dateValue(row.date)} · {readValue(row, "customer")}</p><div className="grid grid-cols-2 gap-3"><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Total</span><span className="tabular-nums">{moneyValue(row, "total")}</span></p><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Sisa</span><span className="tabular-nums text-destructive">{moneyValue(row, "remaining")}</span></p></div></>;
  return <><p>{dateValue(row.date)} · {readValue(row, "source")}</p><p>{readValue(row, "description")}</p><div className="flex items-center justify-between gap-3"><span>{statusLabel(row.origin)}</span><span className="tabular-nums">{moneyValue(row, "amount")}</span></div></>;
}

function queryHref(kind: OperationKind, search: string, branchId: number | undefined, status: string, type: string, referenceType: string, from: string, to: string, page: number): string {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (branchId) params.set("cabang_id", String(branchId));
  if (status) params.set("status", status);
  if (type) params.set("type", type);
  if (referenceType) params.set("reference_type", referenceType);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  params.set("page", String(page));
  const query = params.toString();
  return "/" + routeNames[kind] + (query ? "?" + query : "");
}

export function OperationList({
  kind,
  data,
  actor,
  branches,
  search,
  branchId,
  status: initialStatus = "",
  type: initialType = "",
  referenceType: initialReferenceType = "",
  from = "",
  to = "",
}: {
  kind: OperationKind;
  data: OperationListData;
  actor: Actor;
  branches: BranchOption[];
  search: string;
  branchId?: number;
  status?: string;
  type?: string;
  referenceType?: string;
  from?: string;
  to?: string;
}) {
  const router = useRouter();
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detailRow, setDetailRow] = useState<OperationRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OperationRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteKey, setDeleteKey] = useState("");
  const [deletePending, startDelete] = useTransition();
  const title = singularNames[kind];
  const pages = Math.ceil(data.total / data.pageSize);

  function openDelete(row: OperationRecord) {
    setDeleteError(null);
    setDeleteKey(newKey());
    setDeleteTarget(row);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    startDelete(async () => {
      let result: OperationActionResult<unknown>;
      if (kind === "sales") result = await deleteSaleAction({ id: deleteTarget.id, operationKey: deleteKey });
      else if (kind === "repairs") result = await deleteRepairAction({ id: deleteTarget.id, operationKey: deleteKey });
      else if (kind === "topups") result = await deleteTopUpAction({ id: deleteTarget.id, operationKey: deleteKey });
      else if (kind === "returns") result = await deleteReturnAction({ id: deleteTarget.id, operationKey: deleteKey });
      else if (kind === "cashIn" || kind === "cashOut") result = await deleteManualCashAction({ direction: kind === "cashIn" ? "in" : "out", id: deleteTarget.id, operationKey: deleteKey });
      else result = await deleteSaleAction({ id: deleteTarget.id, operationKey: deleteKey });
      if (!result.ok) {
        setDeleteError(result.message);
        return;
      }
      setDeleteTarget(null);
      setDeleteError(null);
      setDetailId(null);
      setDetailRow(null);
      router.refresh();
    });
  }

  return (
    <section className="page-in flex flex-col gap-6" data-testid={"operation-list-" + kind}>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-primary">Operasional</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-sidebar">{kind === "cashIn" ? "Kas masuk" : kind === "cashOut" ? "Kas keluar" : title[0].toUpperCase() + title.slice(1)}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Pencatatan terpusat dengan detail, riwayat, dan tindakan yang mengikuti cabang Anda.</p>
        </div>
        <Button nativeButton={false} render={<Link href={"/" + routeNames[kind] + "/tambah" + (branchId ? "?cabang_id=" + branchId : "")} />} data-testid={"add-" + kind}><Plus data-icon="inline-start" />Tambah {title}</Button>
      </div>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Daftar {title}</CardTitle>
          <CardDescription>{data.total} data · menampilkan maksimal {data.pageSize} baris</CardDescription>
          <CardAction><Badge variant="outline">{actor.role === "admin" ? "Semua cabang" : "Cabang saya"}</Badge></CardAction>
        </CardHeader>
        <CardContent className="gap-4 py-4">
          <form method="get" className="flex flex-col gap-3" role="search">
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,220px)_minmax(0,180px)_minmax(0,180px)]">
              <Field><FieldLabel htmlFor={"search-" + kind}>Cari</FieldLabel><div className="flex gap-2"><Input id={"search-" + kind} name="search" defaultValue={search} placeholder="Nota, pelanggan, atau keterangan…" /><Button type="submit" variant="secondary" aria-label="Cari"><Search data-icon="inline-start" />Cari</Button></div></Field>
              {actor.role === "admin" ? <Field><FieldLabel htmlFor={"branch-" + kind}>Cabang</FieldLabel><NativeSelect id={"branch-" + kind} className="w-full" name="cabang_id" defaultValue={branchId ? String(branchId) : ""}><NativeSelectOption value="">Semua cabang</NativeSelectOption>{branches.map((branch) => <NativeSelectOption key={branch.id} value={String(branch.id)}>{branch.nama}</NativeSelectOption>)}</NativeSelect></Field> : null}
              {kind === "sales" || kind === "repairs" ? <Field><FieldLabel htmlFor={"status-" + kind}>Status</FieldLabel><NativeSelect id={"status-" + kind} className="w-full" name="status" defaultValue={initialStatus}><NativeSelectOption value="">Semua status</NativeSelectOption>{kind === "sales" ? <><NativeSelectOption value="lunas">Lunas</NativeSelectOption><NativeSelectOption value="kasbon">Kasbon</NativeSelectOption></> : <>{Object.entries(SERVICE_STATUS_LABELS).map(([value, label]) => <NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>)}</>}</NativeSelect></Field> : null}
              {kind === "returns" ? <Field><FieldLabel htmlFor="return-type">Tipe retur</FieldLabel><NativeSelect id="return-type" className="w-full" name="type" defaultValue={initialType}><NativeSelectOption value="">Semua tipe</NativeSelectOption><NativeSelectOption value="pelanggan">Pelanggan</NativeSelectOption><NativeSelectOption value="supplier">Supplier</NativeSelectOption></NativeSelect></Field> : null}
              <div className="grid grid-cols-2 gap-2"><Field><FieldLabel htmlFor={"from-" + kind}>Dari</FieldLabel><Input id={"from-" + kind} name="from" type="date" defaultValue={from} /></Field><Field><FieldLabel htmlFor={"to-" + kind}>Sampai</FieldLabel><Input id={"to-" + kind} name="to" type="date" defaultValue={to} /></Field></div>
            </div>
            {search || branchId || initialStatus || initialType || initialReferenceType || from || to ? <Link className="inline-flex min-h-11 w-fit items-center rounded-md px-3 text-sm font-medium text-primary hover:bg-secondary" href={"/" + routeNames[kind]}>Bersihkan filter</Link> : null}
          </form>

          {data.items.length === 0 ? <div className="rounded-lg border border-dashed border-border px-6 py-12 text-center"><FileText className="mx-auto text-muted-foreground" aria-hidden="true" /><p className="mt-3 font-medium">Belum ada {title}</p><p className="mt-1 text-sm text-muted-foreground">Gunakan filter lain atau tambahkan transaksi baru.</p></div> : <>
            <div className="hidden overflow-hidden rounded-lg border border-border md:block">
              <Table><TableHeader><TableRow>{columnsFor(kind).map((column) => <TableHead key={column} className={["Total", "Dibayar", "Sisa", "Nominal", "Harga jual"].includes(column) ? "text-right" : undefined}>{column}</TableHead>)}<TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>{data.items.map((row) => <TableRow key={row.id}>{rowCells(kind, row)}<TableCell className="text-right"><OperationActions kind={kind} row={row} actor={actor} onDetail={() => { setDetailRow(row); setDetailId(row.id); }} onDelete={() => openDelete(row)} /></TableCell></TableRow>)}</TableBody></Table>
            </div>
            <div className="flex flex-col gap-3 md:hidden">{data.items.map((row) => <Card key={row.id} size="sm"><CardContent className="gap-4 pt-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-mono text-xs text-primary">{titleOf(kind, row)}</p><div className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground">{mobileDetails(kind, row)}</div></div><OperationActions kind={kind} row={row} actor={actor} onDetail={() => { setDetailRow(row); setDetailId(row.id); }} onDelete={() => openDelete(row)} compact /></div></CardContent></Card>)}</div>
          </>}
        </CardContent>
        {pages > 1 ? <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-4 sm:px-6"><p className="text-xs text-muted-foreground">Halaman {data.page} dari {pages}</p><nav aria-label="Paginasi operasional" className="flex flex-wrap gap-1">{Array.from({ length: pages }, (_, index) => index + 1).map((page) => <Link key={page} href={queryHref(kind, search, branchId, initialStatus, initialType, initialReferenceType, from, to, page)} aria-current={page === data.page ? "page" : undefined} className={"inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3 text-sm " + (page === data.page ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>{page}</Link>)}</nav></div> : null}
      </Card>

      <OperationDetailSheet kind={kind} actor={actor} id={detailId} row={detailRow} onClose={() => { setDetailId(null); setDetailRow(null); }} onDelete={(row) => openDelete(row)} onComplete={() => router.refresh()} />
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deletePending) { setDeleteTarget(null); setDeleteError(null); } }}>
        <AlertDialogContent data-testid="confirmation-dialog">
          <AlertDialogHeader><AlertDialogTitle>Hapus data operasional?</AlertDialogTitle><AlertDialogDescription>Data {deleteTarget ? titleOf(kind, deleteTarget) : ""} akan dibatalkan. Stok, kas, dan riwayat terkait akan diperiksa server sebelum perubahan dijalankan.</AlertDialogDescription></AlertDialogHeader>
          {deleteError ? <Alert variant="destructive" role="alert" aria-live="assertive"><CircleAlert aria-hidden="true" /><AlertTitle>Penghapusan gagal</AlertTitle><AlertDescription>{deleteError}</AlertDescription></Alert> : null}
          <AlertDialogFooter><AlertDialogCancel data-testid="confirmation-cancel" disabled={deletePending}>Batal</AlertDialogCancel><AlertDialogAction data-testid="confirmation-confirm" variant="destructive" onClick={confirmDelete} disabled={deletePending}>{deletePending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />} Hapus</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function OperationActions({ kind, row, actor, onDetail, onDelete, compact = false }: { kind: OperationKind; row: OperationRecord; actor: Actor; onDetail: () => void; onDelete: () => void; compact?: boolean }) {
  const canDelete = actor.role === "admin" && (kind === "cashIn" || kind === "cashOut" ? Boolean(row.deletable) : true);
  const canEdit = (kind === "repairs" && (String(row.status).toLowerCase() === "proses" || actor.role === "admin")) || kind === "topups" || kind === "receivables";
  return <div className={"flex flex-wrap items-center justify-end gap-1 " + (compact ? "max-w-24" : "")}><Button variant="ghost" size={compact ? "icon" : "sm"} onClick={onDetail} aria-label={"Lihat " + titleOf(kind, row)} data-testid="operation-detail-button"><Eye aria-hidden="true" />{compact ? null : "Lihat"}</Button>{canEdit ? <Button variant="ghost" size={compact ? "icon" : "sm"} nativeButton={false} render={<Link href={"/" + routeNames[kind] + "/tambah?id=" + row.id} />} aria-label={"Edit " + titleOf(kind, row)}><Edit3 aria-hidden="true" />{compact ? null : "Edit"}</Button> : null}{kind === "sales" || kind === "repairs" ? <Button variant="ghost" size={compact ? "icon" : "sm"} nativeButton={false} render={<Link href={"/" + routeNames[kind] + "/cetak/" + row.id} target="_blank" />} aria-label="Cetak nota"><Printer aria-hidden="true" />{compact ? null : "Cetak"}</Button> : null}{canDelete ? <Button variant="ghost" size={compact ? "icon" : "sm"} onClick={onDelete} aria-label={"Hapus " + titleOf(kind, row)}><Trash2 aria-hidden="true" />{compact ? null : "Hapus"}</Button> : null}</div>;
}

function OperationDetailSheet({ kind, id, row, actor, onClose, onDelete, onComplete }: { kind: OperationKind; actor: Actor; id: number | null; row: OperationRecord | null; onClose: () => void; onDelete: (row: OperationRecord) => void; onComplete: () => void }) {
  const [detail, setDetail] = useState<OperationRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(targetId: number) {
    try {
      if (kind === "cashIn" || kind === "cashOut") {
        setDetail(row);
        setError(null);
        return;
      }
      const response = await fetch("/" + routeNames[kind] + "/detail/" + targetId, { cache: "no-store" });
      const body = await response.json() as { data?: OperationRecord; error?: string };
      if (!response.ok || !body.data) throw new Error(body.error || "Detail tidak tersedia");
      setDetail(body.data);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Detail tidak tersedia");
    }
  }

  useEffect(() => {
    if (id === null || kind === "cashIn" || kind === "cashOut") return;
    let cancelled = false;
    async function requestDetail() {
      try {
        const response = await fetch("/" + routeNames[kind] + "/detail/" + id, { cache: "no-store" });
        const body = await response.json() as { data?: OperationRecord; error?: string };
        if (!response.ok || !body.data) throw new Error(body.error || "Detail tidak tersedia");
        if (cancelled) return;
        setDetail(body.data);
        setError(null);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "Detail tidak tersedia");
      }
    }
    void requestDetail();
    return () => { cancelled = true; };
  }, [id, kind]);

  const visibleDetail = kind === "cashIn" || kind === "cashOut" ? row : detail && id !== null && detail.id === id ? detail : null;
  const waiting = id !== null && !visibleDetail && !error;

  return <Sheet open={id !== null} onOpenChange={(open) => { if (!open) onClose(); }}><SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl" data-testid="operation-detail"><SheetHeader><SheetTitle>{visibleDetail ? titleOf(kind, visibleDetail) : "Detail " + singularNames[kind]}</SheetTitle><SheetDescription>Snapshot aman sesuai cabang akun Anda.</SheetDescription></SheetHeader><div className="flex flex-col gap-5 px-4 pb-8">{waiting ? <div className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="animate-spin" />Memuat detail…</div> : null}{error ? <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert> : null}{visibleDetail ? <DetailBody kind={kind} detail={visibleDetail} actor={actor} onDelete={() => onDelete(visibleDetail)} onComplete={onComplete} onRefresh={() => { if (id !== null) void load(id); }} /> : null}</div></SheetContent></Sheet>;
}

export function DetailBody({ kind, detail, actor, onDelete, onComplete, onRefresh }: { kind: OperationKind; detail: OperationRecord; actor: Actor; onDelete: () => void; onComplete: () => void; onRefresh: () => void }) {
  const [payment, setPayment] = useState("");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [paymentKey, setPaymentKey] = useState(newKey);
  const [paymentPending, startPayment] = useTransition();
  const [statusPending, startStatusChange] = useTransition();
  const serviceStatus = String(detail.status).toLowerCase();
  const items = Array.isArray(detail.items) ? detail.items as OperationRecord[] : Array.isArray(detail.parts) ? detail.parts as OperationRecord[] : [];
  const jasa = Array.isArray(detail.jasa) ? detail.jasa as OperationRecord[] : [];
  const payments = Array.isArray(detail.payments) ? detail.payments as OperationRecord[] : [];

  function changeStatus(action: typeof completeRepairAction | typeof payRepairAction) {
    setActionError(null);
    startStatusChange(async () => {
      const result = await action({ id: detail.id, operationKey: newKey() });
      if (!result.ok) setActionError(result.message);
      onRefresh();
      onComplete();
    });
  }

  function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPaymentError(null);
    startPayment(async () => {
      const result = await savePaymentAction({ saleId: detail.id, amount: payment, operationKey: paymentKey });
      if (!result.ok) {
        setPaymentError(result.message);
        return;
      }
      setPayment("");
      setPaymentKey(newKey());
      onRefresh();
      onComplete();
    });
  }

  return <div className="flex flex-col gap-5"><div className="grid grid-cols-2 gap-4 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-3"><Summary label="Tanggal" value={dateValue(detail.date)} /><Summary label="Cabang" value={readValue(detail, "branchName")} /><Summary label="Pelanggan" value={readValue(detail, "customer")} />{kind === "repairs" ? <><Summary label="Status" value={statusLabel(detail.status)} /><Summary label="Nomor HP" value={readValue(detail, "phone")} /><Summary label="Teknisi" value={readValue(detail, "technicianName")} /><Summary label="Keluhan" value={readValue(detail, "problem")} /></> : null}<Summary label="Total" value={kind === "topups" ? moneyValue(detail, "sellingPrice") : moneyValue(detail, "total")} /><Summary label="Sisa" value={moneyValue(detail, "remaining")} /></div><div className="flex flex-wrap gap-2">{kind === "repairs" ? <><Button variant="secondary" disabled={statusPending || serviceStatus !== "proses"} onClick={() => changeStatus(completeRepairAction)}><Check data-icon="inline-start" />Selesaikan service</Button>{actor.role === "admin" ? <Button disabled={statusPending || serviceStatus !== "selesai"} onClick={() => changeStatus(payRepairAction)}><Banknote data-icon="inline-start" />Tandai sudah dibayar</Button> : null}{(actor.role === "admin" || serviceStatus === "proses") ? <Button variant="outline" nativeButton={false} render={<Link href={"/service/tambah?id=" + detail.id} />}><Edit3 data-icon="inline-start" />Edit</Button> : null}</> : null}{kind === "topups" || kind === "receivables" ? <Button variant="outline" nativeButton={false} render={<Link href={"/" + routeNames[kind] + "/tambah?id=" + detail.id} />}><Edit3 data-icon="inline-start" />Edit</Button> : null}{kind === "sales" || kind === "repairs" ? <Button variant="outline" nativeButton={false} render={<Link href={"/" + routeNames[kind] + "/cetak/" + detail.id} target="_blank" />}><Printer data-icon="inline-start" />Cetak</Button> : null}{kind === "receivables" ? <Button variant="outline" nativeButton={false} render={<Link href={"/piutang/history/" + detail.id} target="_blank" />}><CreditCard data-icon="inline-start" />Riwayat pembayaran</Button> : null}{actor.role === "admin" && kind !== "receivables" && kind !== "cashIn" && kind !== "cashOut" ? <Button variant="destructive" onClick={onDelete}><Trash2 data-icon="inline-start" />Hapus</Button> : null}</div>{actionError ? <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true" /><AlertDescription>{actionError}</AlertDescription></Alert> : null}{kind === "receivables" && moneyValue(detail, "remaining") !== "Rp 0" ? <form onSubmit={submitPayment} className="rounded-lg border border-primary/20 bg-secondary/35 p-4" data-testid="payment-form"><div className="flex items-center gap-2 text-sm font-semibold"><CreditCard aria-hidden="true" />Tambah pembayaran</div><div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"><Field className="flex-1"><FieldLabel htmlFor="payment-amount">Nominal pembayaran</FieldLabel><Input id="payment-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={payment} onChange={(event) => setPayment(event.target.value)} required /></Field><Button type="submit" disabled={paymentPending}>{paymentPending ? <LoaderCircle className="animate-spin" /> : <Check />}Bayar</Button></div>{paymentError ? <p className="mt-2 text-sm text-destructive" role="alert">{paymentError}</p> : null}</form> : null}{items.length ? <DetailLines heading={kind === "repairs" ? "Sparepart service" : "Item transaksi"} rows={items} moneyKey="subtotal" quantity /> : null}{jasa.length ? <DetailLines heading="Jasa" rows={jasa} moneyKey="price" /> : null}{payments.length ? <PaymentLines saleId={detail.id} rows={payments} onRefresh={onRefresh} onComplete={onComplete} /> : null}{kind === "returns" ? <div className="rounded-lg border border-border p-4 text-sm"><p><strong>Referensi:</strong> {readValue(detail, "referenceType")} #{readValue(detail, "referenceId")}</p><p className="mt-2"><strong>Keterangan:</strong> {readValue(detail, "note")}</p></div> : null}{kind === "topups" ? <div className="rounded-lg border border-border p-4 text-sm"><p><strong>Wallet:</strong> {readValue(detail, "walletName")}</p><p className="mt-2"><strong>Nominal:</strong> {moneyValue(detail, "nominal")}</p><p className="mt-2"><strong>Modal server / biaya wallet:</strong> {moneyValue(detail, "cost")}</p><p className="mt-2"><strong>Biaya admin:</strong> {moneyValue(detail, "adminFee")}</p></div> : null}</div>;
}

function PaymentLines({ saleId, rows, onRefresh, onComplete }: { saleId: number; rows: OperationRecord[]; onRefresh: () => void; onComplete: () => void }) {
  return <div><h3 className="mb-2 text-sm font-semibold">Riwayat pembayaran</h3><div className="divide-y rounded-lg border border-border">{rows.map((row) => <PaymentLine key={row.id} saleId={saleId} row={row} onRefresh={onRefresh} onComplete={onComplete} />)}</div></div>;
}

function PaymentLine({ saleId, row, onRefresh, onComplete }: { saleId: number; row: OperationRecord; onRefresh: () => void; onComplete: () => void }) {
  const [amount, setAmount] = useState(String(row.amount ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editKey, setEditKey] = useState(newKey);
  const [deleteKey] = useState(newKey);
  const [pending, startPaymentChange] = useTransition();

  function finish(): void {
    onRefresh();
    onComplete();
  }

  function save(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    startPaymentChange(async () => {
      const result = await savePaymentAction({ id: row.id, saleId, amount, operationKey: editKey });
      if (!result.ok) { setError(result.message); return; }
      setEditKey(newKey());
      finish();
    });
  }

  function confirmRemove(): void {
    setDeleteError(null);
    startPaymentChange(async () => {
      try {
        const result = await deletePaymentAction({ id: row.id, operationKey: deleteKey });
        if (!result.ok) { setDeleteError(result.message); return; }
        setDeleteOpen(false);
        finish();
      } catch (cause) {
        setDeleteError(cause instanceof Error ? cause.message : "Penghapusan pembayaran gagal. Coba lagi.");
        setDeleteOpen(true);
      }
    });
  }

  return <><form onSubmit={save} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"><Field><FieldLabel htmlFor={`payment-amount-${row.id}`}>Pembayaran {dateValue(row.date)}</FieldLabel><Input id={`payment-amount-${row.id}`} type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field><Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={`Simpan pembayaran ${row.id}`}>{pending ? <LoaderCircle className="animate-spin" /> : <Check />}Simpan</Button><Button type="button" variant="destructive" size="sm" disabled={pending} onClick={() => { setDeleteError(null); setDeleteOpen(true); }} aria-label={`Hapus pembayaran ${row.id}`}><Trash2 aria-hidden="true" />Hapus</Button>{error ? <p className="text-sm text-destructive sm:col-span-3" role="alert">{error}</p> : null}</form><AlertDialog open={deleteOpen} onOpenChange={(open) => { if (!pending) { setDeleteOpen(open); if (!open) setDeleteError(null); } }}><AlertDialogContent data-testid="confirmation-dialog"><AlertDialogHeader><AlertDialogTitle>Hapus pembayaran?</AlertDialogTitle><AlertDialogDescription>Pembayaran ini akan dihapus dan sisa piutang akan dikembalikan.</AlertDialogDescription></AlertDialogHeader>{deleteError ? <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true" /><AlertDescription>{deleteError}</AlertDescription></Alert> : null}<AlertDialogFooter><AlertDialogCancel data-testid="confirmation-cancel" disabled={pending}>Batal</AlertDialogCancel><AlertDialogAction data-testid="confirmation-confirm" variant="destructive" onClick={(event) => { event.preventDefault(); confirmRemove(); }} disabled={pending}>{pending ? <LoaderCircle className="animate-spin" /> : <Trash2 />} Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>;
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className="mt-1 text-sm font-medium">{value}</p></div>;
}

function DetailLines({ heading, rows, moneyKey, quantity = false }: { heading: string; rows: OperationRecord[]; moneyKey: string; quantity?: boolean }) {
  return <div><h3 className="mb-2 text-sm font-semibold">{heading}</h3><div className="divide-y rounded-lg border border-border">{rows.map((row, index) => <div key={row.id ?? index} className="flex items-start justify-between gap-3 p-3 text-sm"><div className="min-w-0"><p className="font-medium">{readValue(row, "name") || readValue(row, "code") || readValue(row, "date")}</p>{quantity ? <p className="text-xs text-muted-foreground">{readValue(row, "quantity")} pcs · {readValue(row, "code")}</p> : null}</div><span className="shrink-0 tabular-nums">{moneyValue(row, moneyKey)}</span></div>)}</div></div>;
}
