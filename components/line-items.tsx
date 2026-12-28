"use client";

import { useState } from "react";
import { Barcode, Plus, Trash2 } from "lucide-react";

import { BarcodeScanner } from "@/components/barcode-scanner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { formatMoney } from "@/lib/format-money";
import type { SparepartOption } from "@/lib/server/queries/operations";

export type LineItemValue = { sparepartId: number; quantity: number };

type LineItemsProps = {
  items: LineItemValue[];
  options: SparepartOption[];
  branchId?: number;
  onChange: (items: LineItemValue[]) => void;
  label?: string;
  required?: boolean;
};

export function LineItems({ items, options, branchId, onChange, label = "Sparepart", required = false }: LineItemsProps) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  function addItem(): void {
    const first = options.find((option) => !items.some((item) => item.sparepartId === option.id)) ?? options[0];
    if (!first) return;
    if (items.some((item) => item.sparepartId === first.id)) {
      onChange(items.map((item) => item.sparepartId === first.id ? { ...item, quantity: item.quantity + 1 } : item));
      return;
    }
    onChange([...items, { sparepartId: first.id, quantity: 1 }]);
  }

  function updateItem(index: number, value: Partial<LineItemValue>): void {
    const next = items.map((item, itemIndex) => itemIndex === index ? { ...item, ...value } : item);
    onChange(next);
  }

  function selectItem(index: number, sparepartId: number): void {
    const duplicate = items.findIndex((item, itemIndex) => itemIndex !== index && item.sparepartId === sparepartId);
    if (duplicate >= 0) {
      onChange(items.filter((_item, itemIndex) => itemIndex !== index).map((item, itemIndex) => itemIndex === duplicate - (index < duplicate ? 1 : 0) ? { ...item, quantity: item.quantity + (items[index]?.quantity ?? 1) } : item));
      return;
    }
    updateItem(index, { sparepartId });
  }

  function removeItem(index: number): void { onChange(items.filter((_item, itemIndex) => itemIndex !== index)); }

  async function detect(code: string): Promise<void> {
    setScanError(null);
    if (!branchId) { setScanError("Pilih cabang sebelum memindai sparepart."); return; }
    try {
      const response = await fetch(`/api/scan-sparepart/${branchId}/${encodeURIComponent(code)}`);
      const payload = await response.json() as { success?: boolean; data?: { id: number }; message?: string };
      if (!response.ok || !payload.success || !payload.data) { setScanError(payload.message ?? "Sparepart dengan kode tersebut tidak ditemukan."); return; }
      const existing = items.find((item) => item.sparepartId === payload.data?.id);
      if (existing) onChange(items.map((item) => item.sparepartId === payload.data?.id ? { ...item, quantity: item.quantity + 1 } : item));
      else onChange([...items, { sparepartId: payload.data.id, quantity: 1 }]);
      setScannerOpen(false);
    } catch { setScanError("Pencarian barcode gagal. Masukkan kode atau pilih sparepart secara manual."); }
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="line-items-title" data-testid="line-items">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h3 id="line-items-title" className="text-sm font-semibold">{label}{required ? " *" : ""}</h3><p className="text-xs text-muted-foreground">Pilih barang dan jumlah. Harga final dibaca ulang oleh server.</p></div>
        <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => { setScanError(null); setScannerOpen(true); }} disabled={!branchId} data-testid="line-item-scan"><Barcode data-icon="inline-start" />Pindai</Button><Button type="button" variant="secondary" onClick={addItem} disabled={!options.length} data-testid="line-item-add"><Plus data-icon="inline-start" />Tambah baris</Button></div>
      </div>
      {items.length === 0 ? <div className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">Belum ada sparepart. Tambahkan baris bila transaksi membutuhkan barang.</div> : <div className="flex flex-col gap-3">{items.map((item, index) => {
        const selected = options.find((option) => option.id === item.sparepartId);
        return <div key={`${item.sparepartId}-${index}`} className="grid gap-3 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1fr)_110px_auto]" data-testid="line-item-row">
          <Field><FieldLabel htmlFor={`line-item-sparepart-${index}`}>Sparepart {index + 1}</FieldLabel><NativeSelect id={`line-item-sparepart-${index}`} className="w-full" value={String(item.sparepartId)} onChange={(event) => selectItem(index, Number(event.target.value))} data-testid="line-item-sparepart">{options.map((option) => <NativeSelectOption key={option.id} value={String(option.id)}>{option.kode} · {option.nama} · {formatMoney(option.hargaJual)}</NativeSelectOption>)}</NativeSelect><p className="text-xs text-muted-foreground">Stok tersedia: {selected?.stok ?? "—"}</p></Field>
          <Field><FieldLabel htmlFor={`line-item-quantity-${index}`}>Jumlah</FieldLabel><Input id={`line-item-quantity-${index}`} type="number" min="1" step="1" value={String(item.quantity)} onChange={(event) => updateItem(index, { quantity: Math.max(1, Number(event.target.value) || 1) })} inputMode="numeric" data-testid="line-item-quantity" /></Field>
          <Button type="button" variant="ghost" size="icon" className="self-end" aria-label={`Hapus baris sparepart ${index + 1}`} onClick={() => removeItem(index)} data-testid="line-item-remove"><Trash2 aria-hidden="true" /></Button>
        </div>;
      })}</div>}
      {scanError ? <p className="text-sm text-destructive" role="alert" data-testid="line-item-error">{scanError}</p> : null}
      <BarcodeScanner open={scannerOpen} onOpenChange={setScannerOpen} onDetected={(code) => { void detect(code); }} />
    </section>
  );
}

