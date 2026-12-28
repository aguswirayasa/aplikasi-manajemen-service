import { APP_NAME } from "@/lib/brand";
import type { RepairDetail, SaleDetail } from "@/lib/server/queries/operations";
import { formatMoney } from "@/lib/format-money";
import { serviceStatusLabel } from "@/lib/service-status";
import { PrintButton } from "@/components/print-button";

type ReceiptProps = { kind: "sale"; data: SaleDetail } | { kind: "service"; data: RepairDetail };

function sumMoney(values: string[]): string {
  const cents = values.reduce((sum, value) => {
    const parts = String(value).split(".");
    const whole = BigInt(parts[0] || "0");
    const fraction = BigInt((parts[1] || "").padEnd(2, "0").slice(0, 2) || "0");
    return sum + whole * 100n + fraction;
  }, 0n);
  return (cents / 100n).toString() + "." + (cents % 100n).toString().padStart(2, "0");
}

export function Receipt({ kind, data }: ReceiptProps) {
  const sale = kind === "sale" ? data : null;
  const repair = kind === "service" ? data : null;
  return <main className="receipt mx-auto w-full max-w-[420px] bg-white px-5 py-6 text-sm text-black" data-testid={`${kind}-receipt`}>
    <div className="no-print mb-5 flex justify-end"><PrintButton /></div>
    <header className="border-b border-black pb-4 text-center"><h1 className="text-xl font-semibold">{APP_NAME}</h1><p className="text-xs">Nota operasional service & sparepart</p><p className="mt-2 font-mono text-xs">{data.receipt}</p><p className="text-xs">{data.date ? new Date(data.date).toLocaleString("id-ID") : "—"}</p></header>
    <section className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-b border-black py-4 text-xs"><span>Pelanggan</span><strong className="text-right">{data.customer || "Umum"}</strong><span>Cabang</span><strong className="text-right">{data.branchName}</strong>{repair ? <><span>Perangkat</span><strong className="text-right">{repair.device || "—"}</strong><span>Nomor HP</span><strong className="text-right">{repair.phone || "—"}</strong><span>Teknisi</span><strong className="text-right">{repair.technicianName || "—"}</strong><span>Keluhan</span><strong className="text-right">{repair.problem || "—"}</strong><span>Status</span><strong className="text-right">{serviceStatusLabel(repair.status)}</strong></> : null}</section>
    {sale ? <><section className="border-b border-black py-4"><div className="flex flex-col gap-2">{sale.items.map((item) => <div key={item.id} className="flex justify-between gap-3"><span>{item.name} × {item.quantity} @ {formatMoney(item.sellPrice)}</span><span className="tabular-nums">{formatMoney(item.subtotal)}</span></div>)}</div><div className="mt-3 flex justify-between gap-3 text-xs"><span>Subtotal</span><span className="tabular-nums">{formatMoney(sumMoney(sale.items.map((item) => item.subtotal)))}</span></div><div className="flex justify-between gap-3 text-xs"><span>Diskon</span><span className="tabular-nums">-{formatMoney(sale.discount)}</span></div></section><SummaryRows total={sale.total} paid={sale.paid} remaining={sale.remaining} mode={sale.paymentMode} /></> : null}
    {repair ? <><section className="border-b border-black py-4"><p className="mb-2 font-semibold">Jasa</p>{repair.jasa.map((item) => <div key={item.id} className="flex justify-between gap-3"><span>{item.name}</span><span className="tabular-nums">{formatMoney(item.price)}</span></div>)}<p className="mb-2 mt-4 font-semibold">Sparepart</p>{repair.parts.map((item) => <div key={item.id} className="flex justify-between gap-3"><span>{item.name} × {item.quantity}</span><span className="tabular-nums">{formatMoney(item.subtotal)}</span></div>)}</section><SummaryRows total={repair.total} paid={repair.status === "dibayar" ? repair.total : "0.00"} remaining={repair.status === "dibayar" ? "0.00" : repair.total} mode={serviceStatusLabel(repair.status)} /></> : null}
    <footer className="pt-5 text-center text-[11px]"><p>Terima kasih.</p><p className="mt-1">Simpan nota ini sebagai bukti transaksi.</p></footer>
  </main>;
}

function SummaryRows({ total, paid, remaining, mode }: { total: string; paid: string; remaining: string; mode: string }) {
  return <section className="flex flex-col gap-1 border-b border-black py-4"><div className="flex justify-between gap-3 text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatMoney(total)}</span></div><div className="flex justify-between gap-3 text-xs"><span>Dibayar</span><span className="tabular-nums">{formatMoney(paid)}</span></div><div className="flex justify-between gap-3 text-xs"><span>Sisa / status</span><span className="tabular-nums">{formatMoney(remaining)} · {mode}</span></div></section>;
}
