"use client";

import { useState, useTransition, type FormEvent, type InputHTMLAttributes } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Building2,
  Check,
  Edit3,
  LoaderCircle,
  MapPin,
  Package,
  Plus,
  ScanLine,
  Search,
  Trash2,
  UserRound,
  UsersRound,
  WalletCards,
  Wrench,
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  deleteMasterAction,
  saveMasterAction,
} from "@/lib/server/actions/master";
import type {
  BranchDto,
  CustomerDto,
  JasaDto,
  MasterItem,
  MasterKind,
  MasterListResult,
  SparepartDto,
  UserDto,
  WalletDto,
} from "@/lib/server/master";
import type { Actor } from "@/server/access";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { formatMoney } from "@/lib/format-money";

type BranchOption = Pick<BranchDto, "id" | "nama">;
type MasterPageProps = {
  actor: Actor;
  kind: MasterKind;
  data: MasterListResult<MasterItem>;
  branches: BranchOption[];
  search: string;
  branchId?: number;
};
type FormState = Record<string, string | boolean>;

const metadata: Record<MasterKind, { title: string; eyebrow: string; description: string; icon: typeof Archive; singular: string }> = {
  cabang: { title: "Manajemen cabang", eyebrow: "Struktur operasional", description: "Tetapkan unit kerja dan status operasional. Maksimal tiga cabang, termasuk yang nonaktif.", icon: Building2, singular: "cabang" },
  users: { title: "Manajemen user", eyebrow: "Akses dan identitas", description: "Kelola akun staf, peran, penempatan cabang, dan status akses.", icon: UsersRound, singular: "user" },
  pelanggan: { title: "Master pelanggan", eyebrow: "Relasi pelanggan", description: "Simpan kontak pelanggan agar pencarian saat menerima service tetap cepat.", icon: UserRound, singular: "pelanggan" },
  sparepart: { title: "Master sparepart", eyebrow: "Katalog persediaan", description: "Pantau kode, harga, dan stok sparepart per cabang.", icon: Package, singular: "sparepart" },
  jasa: { title: "Data jasa service", eyebrow: "Katalog layanan", description: "Jasa global yang dipakai lintas cabang dengan harga yang konsisten.", icon: Wrench, singular: "jasa" },
  wallet: { title: "Master wallet", eyebrow: "Saldo digital", description: "Kelola definisi wallet dan biaya admin tanpa mengubah saldo berjalan.", icon: WalletCards, singular: "wallet" },
};

function activeBadge(active: boolean) {
  return active ? <Badge><Check aria-hidden="true" />Aktif</Badge> : <Badge variant="destructive">Nonaktif</Badge>;
}

function stockBadge(stock: number) {
  if (stock <= 0) return <Badge variant="destructive">Habis · 0</Badge>;
  if (stock <= 5) return <Badge variant="secondary">Rendah · {stock}</Badge>;
  return <Badge variant="outline">Tersedia · {stock}</Badge>;
}

function canCreate(actor: Actor, kind: MasterKind): boolean {
  return actor.role === "admin" || kind === "pelanggan";
}

function formDefaults(kind: MasterKind, branches: BranchOption[], actor: Actor): FormState {
  const branch = actor.role === "admin" ? branches[0]?.id : actor.branchId ?? "";
  if (kind === "cabang") return { nama: "", alamat: "", telepon: "", aktif: true };
  if (kind === "users") return { username: "", password: "", namaLengkap: "", role: "teknisi", cabangId: branch === "" ? "" : String(branch), aktif: true };
  if (kind === "pelanggan") return { name: "", phone: "", address: "", branchId: branch === "" ? "" : String(branch) };
  if (kind === "sparepart") return { code: "", name: "", buyPrice: "", sellPrice: "", stock: "0", branchId: branch === "" ? "" : String(branch) };
  if (kind === "jasa") return { name: "", price: "" };
  return { name: "", defaultFee: "0", openingBalance: "", branchId: branch === "" ? "" : String(branch) };
}

function itemName(kind: MasterKind, item: MasterItem): string {
  if (kind === "cabang") return (item as BranchDto).nama;
  if (kind === "users") return (item as UserDto).namaLengkap;
  if (kind === "pelanggan") return (item as CustomerDto).nama;
  if (kind === "sparepart") return (item as SparepartDto).nama;
  if (kind === "jasa") return (item as JasaDto).nama;
  return (item as WalletDto).nama;
}

function branchLabel(id: number | null | undefined, branches: BranchOption[]): string {
  return branches.find((branch) => branch.id === id)?.nama ?? (id ? `Cabang #${id}` : "Semua cabang");
}

function Pagination({ data, search, branchId }: { data: MasterListResult<MasterItem>; search: string; branchId?: number }) {
  const pages = Math.ceil(data.total / data.pageSize);
  if (pages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-4 sm:px-6">
      <p className="text-xs text-muted-foreground">Halaman {data.page} dari {pages}</p>
      <nav aria-label="Paginasi data" className="flex items-center gap-1">
        {Array.from({ length: pages }, (_, index) => index + 1).map((page) => {
          const params = new URLSearchParams();
          if (search) params.set("search", search);
          if (branchId) params.set("cabang_id", String(branchId));
          params.set("page", String(page));
          return <a key={page} href={`?${params.toString()}`} aria-current={page === data.page ? "page" : undefined} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3 text-sm ${page === data.page ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted"}`}>{page}</a>;
        })}
      </nav>
    </div>
  );
}

function FieldText({ label, id, value, onChange, type = "text", required = false, placeholder, description, step, min, max, inputMode, describedBy }: { label: string; id: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; placeholder?: string; description?: string; step?: string; min?: string; max?: string; inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"]; describedBy?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}{required ? " *" : ""}</FieldLabel>
      <Input id={id} name={id} type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} placeholder={placeholder} aria-required={required || undefined} aria-describedby={describedBy} step={step} min={min} max={max} inputMode={inputMode} />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  );
}

function FieldSelect({ label, id, value, onChange, options, required = false, description }: { label: string; id: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; required?: boolean; description?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}{required ? " *" : ""}</FieldLabel>
      <NativeSelect id={id} name={id} className="w-full" value={value} onChange={(event) => onChange(event.target.value)} required={required} aria-required={required || undefined}>{options.map((option) => <NativeSelectOption key={`${id}-${option.value}`} value={option.value}>{option.label}</NativeSelectOption>)}</NativeSelect>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  );
}

function FieldLongText({ label, id, value, onChange, required = false }: { label: string; id: string; value: string; onChange: (value: string) => void; required?: boolean }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}{required ? " *" : ""}</FieldLabel>
      <Textarea id={id} name={id} value={value} onChange={(event) => onChange(event.target.value)} required={required} aria-required={required || undefined} rows={3} />
    </Field>
  );
}

function rowCells(kind: MasterKind, item: MasterItem, branches: BranchOption[]): React.ReactNode {
  if (kind === "cabang") {
    const row = item as BranchDto;
    return <><TableCell className="font-medium">{row.nama}</TableCell><TableCell className="max-w-[260px] truncate text-muted-foreground">{row.alamat || "—"}</TableCell><TableCell className="text-muted-foreground">{row.telepon || "—"}</TableCell><TableCell>{activeBadge(row.aktif)}</TableCell></>;
  }
  if (kind === "users") {
    const row = item as UserDto;
    return <><TableCell className="font-mono text-xs">{row.username}</TableCell><TableCell className="font-medium">{row.namaLengkap}</TableCell><TableCell><Badge variant="secondary">{row.role}</Badge></TableCell><TableCell className="text-muted-foreground">{branchLabel(row.cabangId, branches)}</TableCell><TableCell>{activeBadge(row.aktif)}</TableCell></>;
  }
  if (kind === "pelanggan") {
    const row = item as CustomerDto;
    return <><TableCell className="font-medium">{row.nama}</TableCell><TableCell className="text-muted-foreground">{row.noHp || "—"}</TableCell><TableCell className="max-w-[280px] truncate text-muted-foreground">{row.alamat || "—"}</TableCell><TableCell className="text-muted-foreground">{branchLabel(row.cabangId, branches)}</TableCell></>;
  }
  if (kind === "sparepart") {
    const row = item as SparepartDto;
    return <><TableCell className="font-mono text-xs text-primary">{row.kode}</TableCell><TableCell className="font-medium">{row.nama}</TableCell><TableCell className="text-right tabular-nums text-muted-foreground">{formatMoney(row.hargaBeli)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.hargaJual)}</TableCell><TableCell>{stockBadge(row.stok)}</TableCell><TableCell className="text-muted-foreground">{branchLabel(row.cabangId, branches)}</TableCell></>;
  }
  if (kind === "jasa") {
    const row = item as JasaDto;
    return <><TableCell className="font-medium">{row.nama}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.harga)}</TableCell></>;
  }
  const row = item as WalletDto;
  return <><TableCell className="font-medium">{row.nama}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(row.stokSaldo)}</TableCell><TableCell className="text-right tabular-nums text-muted-foreground">{formatMoney(row.biayaAdminDefault)}</TableCell><TableCell className="text-muted-foreground">{branchLabel(row.cabangId, branches)}</TableCell></>;
}

function tableHeaders(kind: MasterKind): string[] {
  if (kind === "cabang") return ["Nama cabang", "Alamat", "Telepon", "Status"];
  if (kind === "users") return ["Username", "Nama lengkap", "Role", "Cabang", "Status"];
  if (kind === "pelanggan") return ["Nama pelanggan", "No. HP", "Alamat", "Cabang"];
  if (kind === "sparepart") return ["Kode", "Nama barang", "Harga beli", "Harga jual", "Stok", "Cabang"];
  if (kind === "jasa") return ["Nama jasa", "Harga"];
  return ["Wallet", "Saldo berjalan", "Biaya admin", "Cabang"];
}

function MobileCard({ kind, item, branches, onEdit, onDelete, canEdit, canDelete }: { kind: MasterKind; item: MasterItem; branches: BranchOption[]; onEdit: () => void; onDelete: () => void; canEdit: boolean; canDelete: boolean }) {
  const title = itemName(kind, item);
  let details: React.ReactNode = null;
  if (kind === "cabang") { const row = item as BranchDto; details = <><p>{row.alamat || "Alamat belum diisi"}</p><p>{row.telepon || "Telepon belum diisi"}</p><div>{activeBadge(row.aktif)}</div></>; }
  if (kind === "users") { const row = item as UserDto; details = <><p className="font-mono text-xs">@{row.username}</p><div className="flex flex-wrap gap-2"><Badge variant="secondary">{row.role}</Badge>{activeBadge(row.aktif)}</div><p>{branchLabel(row.cabangId, branches)}</p></>; }
  if (kind === "pelanggan") { const row = item as CustomerDto; details = <><p>{row.noHp || "Nomor HP belum diisi"}</p><p>{row.alamat || "Alamat belum diisi"}</p><p>{branchLabel(row.cabangId, branches)}</p></>; }
  if (kind === "sparepart") { const row = item as SparepartDto; details = <><p className="font-mono text-xs text-primary">{row.kode}</p><div className="grid grid-cols-2 gap-3"><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Jual</span><span className="tabular-nums">{formatMoney(row.hargaJual)}</span></p><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Beli</span><span className="tabular-nums">{formatMoney(row.hargaBeli)}</span></p></div><div>{stockBadge(row.stok)}</div><p>{branchLabel(row.cabangId, branches)}</p></>; }
  if (kind === "jasa") { const row = item as JasaDto; details = <p className="tabular-nums">{formatMoney(row.harga)}</p>; }
  if (kind === "wallet") { const row = item as WalletDto; details = <><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Saldo berjalan</span><span className="tabular-nums text-lg font-semibold">{formatMoney(row.stokSaldo)}</span></p><p>Biaya admin: <span className="tabular-nums">{formatMoney(row.biayaAdminDefault)}</span></p><p>{branchLabel(row.cabangId, branches)}</p><Badge variant="outline">Isi ulang tersedia di bawah daftar</Badge></>; }
  return <Card size="sm"><CardContent className="gap-4 pt-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{title}</p><div className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground">{details}</div></div>{canEdit || canDelete ? <div className="flex shrink-0 gap-1">{canEdit ? <Button variant="ghost" size="icon" aria-label={`Edit ${title}`} onClick={onEdit}><Edit3 aria-hidden="true" /></Button> : null}{canDelete ? <Button variant="ghost" size="icon" aria-label={`Hapus ${title}`} onClick={onDelete}><Trash2 aria-hidden="true" /></Button> : null}</div> : null}</div></CardContent></Card>;
}

export function MasterPage({ actor, kind, data, branches, search, branchId }: MasterPageProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editing, setEditing] = useState<MasterItem | null>(null);
  const [form, setForm] = useState<FormState>(() => formDefaults(kind, branches, actor));
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MasterItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [deletePending, startDelete] = useTransition();
  const details = metadata[kind];
  const Icon = details.icon;
  const writable = canCreate(actor, kind);
  const canManage = actor.role === "admin";

  function setField(key: string, value: string | boolean) { setForm((current) => ({ ...current, [key]: value })); }

  function openCreate() {
    setEditing(null);
    setForm(formDefaults(kind, branches, actor));
    setError(null);
    setDeleteError(null);
    setFormOpen(true);
  }

  function openEdit(item: MasterItem) {
    setEditing(item);
    setError(null);
    setDeleteError(null);
    if (kind === "cabang") { const row = item as BranchDto; setForm({ id: String(row.id), nama: row.nama, alamat: row.alamat ?? "", telepon: row.telepon ?? "", aktif: row.aktif }); }
    if (kind === "users") { const row = item as UserDto; setForm({ id: String(row.id), username: row.username, password: "", namaLengkap: row.namaLengkap, role: row.role, cabangId: row.cabangId ? String(row.cabangId) : "", aktif: row.aktif }); }
    if (kind === "pelanggan") { const row = item as CustomerDto; setForm({ id: String(row.id), name: row.nama, phone: row.noHp ?? "", address: row.alamat ?? "", branchId: String(row.cabangId) }); }
    if (kind === "sparepart") { const row = item as SparepartDto; setForm({ id: String(row.id), code: row.kode, name: row.nama, buyPrice: row.hargaBeli, sellPrice: row.hargaJual, stock: String(row.stok), branchId: String(row.cabangId) }); }
    if (kind === "jasa") { const row = item as JasaDto; setForm({ id: String(row.id), name: row.nama, price: row.harga }); }
    if (kind === "wallet") { const row = item as WalletDto; setForm({ id: String(row.id), name: row.nama, defaultFee: row.biayaAdminDefault ?? "0", branchId: String(row.cabangId) }); }
    setFormOpen(true);
  }

  function closeForm() {
    if (isPending) return;
    setFormOpen(false);
    setScannerOpen(false);
    setError(null);
  }

  function input(key: string): string { return String(form[key] ?? ""); }

  function buildInput() {
    const id = editing ? Number(input("id")) : undefined;
    if (kind === "cabang") return { id, nama: input("nama"), alamat: input("alamat") || null, telepon: input("telepon") || null, aktif: Boolean(form.aktif) };
    if (kind === "users") return { id, username: input("username") || undefined, password: input("password") || undefined, namaLengkap: input("namaLengkap"), role: input("role") as "admin" | "teknisi", cabangId: input("cabangId") ? Number(input("cabangId")) : null, aktif: Boolean(form.aktif) };
    if (kind === "pelanggan") return { id, branchId: Number(input("branchId")), name: input("name"), phone: input("phone") || null, address: input("address") || null };
    if (kind === "sparepart") return { id, branchId: Number(input("branchId")), code: input("code"), name: input("name"), buyPrice: input("buyPrice"), sellPrice: input("sellPrice"), stock: Number(input("stock")) };
    if (kind === "jasa") return { id, name: input("name"), price: input("price") };
    return { id, branchId: Number(input("branchId")), name: input("name"), defaultFee: input("defaultFee"), ...(editing ? {} : { openingBalance: input("openingBalance") || "0" }) };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!event.currentTarget.checkValidity()) return;
    let payload: ReturnType<typeof buildInput>;
    try {
      payload = buildInput();
    } catch {
      setError("Periksa kembali data yang diisi.");
      return;
    }
    startTransition(async () => {
      try {
        const result = await saveMasterAction(kind, payload);
        if (!result.ok) {
          setError(result.message);
          return;
        }
        setFormOpen(false);
        router.refresh();
      } catch {
        setError("Perubahan tidak dapat disimpan. Coba lagi.");
      }
    });
  }

  function openDelete(item: MasterItem) {
    setDeleteError(null);
    setDeleteTarget(item);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    const id = Number((deleteTarget as { id: number }).id);
    startDelete(async () => {
      try {
        const result = await deleteMasterAction(kind, id);
        if (!result.ok) {
          setDeleteError(result.message);
          return;
        }
        setDeleteTarget(null);
        setDeleteError(null);
        router.refresh();
      } catch {
        setDeleteError("Data tidak dapat dihapus. Coba lagi.");
      }
    });
  }

  const title = deleteTarget ? itemName(kind, deleteTarget) : "";
  const headers = tableHeaders(kind);

  return (
    <section className="page-in flex flex-col gap-6" data-testid={`master-page-${kind}`}>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex items-start gap-3">
          <div className="hidden size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground sm:flex"><Icon aria-hidden="true" /></div>
          <div><p className="text-[11px] font-semibold uppercase tracking-[.18em] text-primary">{details.eyebrow}</p><h2 className="mt-1 text-2xl font-semibold tracking-tight text-sidebar">{details.title}</h2><p className="mt-2 max-w-2xl text-sm text-muted-foreground">{details.description}</p></div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><MapPin aria-hidden="true" />{actor.role === "admin" ? "Akses seluruh cabang" : branchLabel(actor.branchId, branches)}</div>
      </div>
      {error ? <Alert variant="destructive" role="alert" aria-live="assertive"><Archive aria-hidden="true" /><AlertTitle>Perubahan gagal</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Daftar {details.singular}</CardTitle>
          <CardDescription>{data.total} data · menampilkan maksimal {data.pageSize} baris</CardDescription>
          <CardAction>{writable ? <Button onClick={openCreate} data-testid={`add-${kind}`}><Plus data-icon="inline-start" />Tambah {details.singular}</Button> : null}</CardAction>
        </CardHeader>
        <CardContent className="gap-4 py-4">
          <form method="get" className="flex flex-col gap-3 md:flex-row md:items-end" role="search">
            <Field className="md:max-w-md"><FieldLabel htmlFor={`search-${kind}`}>Cari {details.singular}</FieldLabel><div className="flex gap-2"><Input id={`search-${kind}`} name="search" defaultValue={search} placeholder={kind === "sparepart" ? "Nama atau kode…" : "Ketik kata kunci…"} /><Button type="submit" variant="secondary" aria-label="Cari"><Search data-icon="inline-start" />Cari</Button></div></Field>
            {(actor.role === "admin" && ["users", "pelanggan", "sparepart", "wallet"].includes(kind)) ? <Field className="md:w-56"><FieldLabel htmlFor={`branch-${kind}`}>Cabang</FieldLabel><NativeSelect id={`branch-${kind}`} name="cabang_id" className="w-full" defaultValue={branchId ? String(branchId) : ""}><NativeSelectOption value="">Semua cabang</NativeSelectOption>{branches.map((branch) => <NativeSelectOption key={branch.id} value={String(branch.id)}>{branch.nama}</NativeSelectOption>)}</NativeSelect></Field> : null}
            {search || branchId ? <a className="inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm font-medium text-primary hover:bg-secondary" href={`/${kind}`}>Bersihkan</a> : null}
          </form>
          <Separator />
          {data.items.length === 0 ? <EmptyState kind={kind} writable={writable} onCreate={openCreate} /> : <>
            <div className="hidden overflow-hidden rounded-lg border border-border md:block">
              <Table><TableHeader><TableRow>{headers.map((header) => <TableHead key={header} className={header.includes("Harga") || header.includes("Saldo") || header.includes("Biaya") ? "text-right" : undefined}>{header}</TableHead>)}{canManage ? <TableHead className="text-right">Aksi</TableHead> : null}</TableRow></TableHeader><TableBody>{data.items.map((item) => <TableRow key={String((item as { id: number }).id)}>{rowCells(kind, item, branches)}{canManage ? <TableCell className="text-right"><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" aria-label={`Edit ${itemName(kind, item)}`} onClick={() => openEdit(item)}><Edit3 aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label={`Hapus ${itemName(kind, item)}`} onClick={() => openDelete(item)}><Trash2 aria-hidden="true" /></Button></div></TableCell> : null}</TableRow>)}</TableBody></Table>
            </div>
            <div className="flex flex-col gap-3 md:hidden">{data.items.map((item) => <MobileCard key={String((item as { id: number }).id)} kind={kind} item={item} branches={branches} onEdit={() => openEdit(item)} onDelete={() => openDelete(item)} canEdit={canManage} canDelete={canManage} />)}</div>
          </>}
        </CardContent>
        <Pagination data={data} search={search} branchId={branchId} />
      </Card>

      <Sheet open={formOpen} onOpenChange={(open) => { if (open) setFormOpen(true); else closeForm(); }}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader><SheetTitle>{editing ? `Edit ${details.singular}` : `Tambah ${details.singular}`}</SheetTitle><SheetDescription>Isi data dengan nilai yang benar. Nilai tetap dipertahankan jika server menolak perubahan.</SheetDescription></SheetHeader>
          <form className="flex flex-col gap-6 px-4 pb-6" onSubmit={submit} aria-describedby={error ? "master-form-error" : undefined}>
            <FieldGroup className="gap-4">
              {kind === "cabang" ? <><FieldText label="Nama cabang" id="nama" value={input("nama")} onChange={(value) => setField("nama", value)} required placeholder="Contoh: Cabang Makassar" /><FieldLongText label="Alamat" id="alamat" value={input("alamat")} onChange={(value) => setField("alamat", value)} /><FieldText label="Telepon" id="telepon" value={input("telepon")} onChange={(value) => setField("telepon", value)} inputMode="tel" /><Field orientation="horizontal" className="min-h-11"><input id="aktif" className="size-5 accent-primary" type="checkbox" checked={Boolean(form.aktif)} onChange={(event) => setField("aktif", event.target.checked)} /><FieldLabel htmlFor="aktif">Cabang aktif</FieldLabel></Field></> : null}
              {kind === "users" ? <><FieldText label="Username" id="username" value={input("username")} onChange={(value) => setField("username", value)} required={!editing} description={editing ? "Username boleh dipertahankan atau diganti." : undefined} /><FieldText label={editing ? "Password baru" : "Password"} id="password" type="password" value={input("password")} onChange={(value) => setField("password", value)} required={!editing} description={editing ? "Kosongkan jika tidak ada perubahan." : "Gunakan password yang tidak mudah ditebak."} /><FieldText label="Nama lengkap" id="namaLengkap" value={input("namaLengkap")} onChange={(value) => setField("namaLengkap", value)} required /><FieldSelect label="Role" id="role" value={input("role")} onChange={(value) => setField("role", value)} required options={[{ value: "teknisi", label: "Teknisi" }, { value: "admin", label: "Admin" }]} /><FieldSelect label="Cabang" id="cabangId" value={input("cabangId")} onChange={(value) => setField("cabangId", value)} options={[{ value: "", label: "Semua cabang (admin)" }, ...branches.map((branch) => ({ value: String(branch.id), label: branch.nama }))]} description="Kasir dan teknisi wajib memiliki cabang." /><Field orientation="horizontal" className="min-h-11"><input id="aktif" className="size-5 accent-primary" type="checkbox" checked={Boolean(form.aktif)} onChange={(event) => setField("aktif", event.target.checked)} /><FieldLabel htmlFor="aktif">Akun aktif</FieldLabel></Field></> : null}
              {kind === "pelanggan" ? <><FieldText label="Nama pelanggan" id="name" value={input("name")} onChange={(value) => setField("name", value)} required /><FieldText label="Nomor telepon" id="phone" value={input("phone")} onChange={(value) => setField("phone", value)} /><FieldLongText label="Alamat" id="address" value={input("address")} onChange={(value) => setField("address", value)} />{actor.role === "admin" ? <FieldSelect label="Cabang" id="branchId" value={input("branchId")} onChange={(value) => setField("branchId", value)} required options={branches.map((branch) => ({ value: String(branch.id), label: branch.nama }))} /> : null}</> : null}
              {kind === "sparepart" ? <><Field><FieldLabel htmlFor="code">Kode / barcode *</FieldLabel><div className="flex gap-2"><Input id="code" name="code" value={input("code")} onChange={(event) => setField("code", event.target.value)} required placeholder="Ketik atau pindai kode" /><Button type="button" variant="outline" size="icon" aria-label="Buka pemindai barcode" data-testid="open-barcode-scanner" onClick={() => setScannerOpen(true)}><ScanLine aria-hidden="true" /></Button></div><FieldDescription>Jika kamera tidak tersedia, masukkan kode secara manual.</FieldDescription></Field><FieldText label="Nama sparepart" id="name" value={input("name")} onChange={(value) => setField("name", value)} required /><div className="grid gap-4 sm:grid-cols-2"><FieldText label="Harga beli" id="buyPrice" type="number" step="0.01" min="0" max="9999999999999999.99" inputMode="decimal" value={input("buyPrice")} onChange={(value) => setField("buyPrice", value)} required /><FieldText label="Harga jual" id="sellPrice" type="number" step="0.01" min="0" max="9999999999999999.99" inputMode="decimal" value={input("sellPrice")} onChange={(value) => setField("sellPrice", value)} required /></div><FieldText label="Stok" id="stock" type="number" step="1" min="0" max="2147483647" inputMode="numeric" value={input("stock")} onChange={(value) => setField("stock", value)} required />{actor.role === "admin" ? <FieldSelect label="Cabang" id="branchId" value={input("branchId")} onChange={(value) => setField("branchId", value)} required options={branches.map((branch) => ({ value: String(branch.id), label: branch.nama }))} /> : null}</> : null}
              {kind === "jasa" ? <><FieldText label="Nama jasa" id="name" value={input("name")} onChange={(value) => setField("name", value)} required placeholder="Contoh: Ganti LCD" /><FieldText label="Harga" id="price" type="number" step="0.01" min="0" max="9999999999999999.99" inputMode="decimal" value={input("price")} onChange={(value) => setField("price", value)} required /></> : null}
              {kind === "wallet" ? <><FieldText label="Nama wallet" id="name" value={input("name")} onChange={(value) => setField("name", value)} required placeholder="Contoh: DANA" /><FieldText label="Biaya admin default" id="defaultFee" type="number" step="0.01" min="0" max="9999999999999999.99" inputMode="decimal" value={input("defaultFee")} onChange={(value) => setField("defaultFee", value)} required />{!editing ? <FieldText label="Saldo awal" id="openingBalance" type="number" step="0.01" min="0" max="9999999999999999.99" inputMode="decimal" value={input("openingBalance")} onChange={(value) => setField("openingBalance", value)} description="Hanya tersedia saat membuat wallet." /> : null}{actor.role === "admin" ? <FieldSelect label="Cabang" id="branchId" value={input("branchId")} onChange={(value) => setField("branchId", value)} required options={branches.map((branch) => ({ value: String(branch.id), label: branch.nama }))} /> : null}</> : null}
            </FieldGroup>
            {error ? <FieldError id="master-form-error" data-testid="master-form-error" aria-live="assertive">{error}</FieldError> : null}
            <SheetFooter className="-mx-4 border-t border-border px-4 pt-4 sm:flex-row"><Button type="button" variant="outline" onClick={closeForm} disabled={isPending}>Batal</Button><Button type="submit" disabled={isPending}>{isPending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Check data-icon="inline-start" />} {editing ? "Simpan perubahan" : "Simpan"}</Button></SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {kind === "sparepart" ? <BarcodeScanner open={scannerOpen} onOpenChange={setScannerOpen} onDetected={(code) => setField("code", code)} /> : null}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deletePending) { setDeleteTarget(null); setDeleteError(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Hapus {details.singular}?</AlertDialogTitle><AlertDialogDescription>Data “{title}” akan dihapus. Jika masih dipakai transaksi, server akan menolak perubahan dan tidak ada data yang dihapus.</AlertDialogDescription></AlertDialogHeader>
          {deleteError ? <Alert variant="destructive" role="alert" aria-live="assertive"><Trash2 aria-hidden="true" /><AlertTitle>Penghapusan gagal</AlertTitle><AlertDescription>{deleteError}</AlertDescription></Alert> : null}
          <AlertDialogFooter><AlertDialogCancel disabled={deletePending}>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={confirmDelete} disabled={deletePending}>{deletePending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Trash2 data-icon="inline-start" />} Hapus</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function EmptyState({ kind, writable, onCreate }: { kind: MasterKind; writable: boolean; onCreate: () => void }) {
  const Icon = metadata[kind].icon;
  return <div className="rounded-lg border border-dashed border-border"><div className="flex flex-col items-center gap-3 px-6 py-12 text-center"><Icon aria-hidden="true" className="text-muted-foreground" /><p className="font-medium">Belum ada {metadata[kind].singular}</p><p className="max-w-sm text-sm text-muted-foreground">Gunakan pencarian lain atau tambahkan data pertama untuk cabang ini.</p>{writable ? <Button onClick={onCreate}><Plus data-icon="inline-start" />Tambah {metadata[kind].singular}</Button> : null}</div></div>;
}
