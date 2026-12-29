import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { OperationFormPage, operationFormHref } from "../components/operation-form";
import { DetailBody } from "../components/operations-list";
import { Receipt } from "../components/receipt";
import type { Actor } from "../server/access";

const actor = { id: 1, role: "admin" as const, branchId: null };
const lookups = {
  branches: [{ id: 1, nama: "Pusat" }, { id: 2, nama: "Timur" }],
  spareparts: [{ id: 7, kode: "SP-7", nama: "Layar", hargaBeli: "100.00", hargaJual: "150.00", stok: 2 }],
  jasa: [],
  technicians: [],
  wallets: [],
};

describe("operation UI regressions", () => {
  it("submits and renders the computed sale total for a full payment", () => {
    const html = renderToStaticMarkup(<OperationFormPage kind="sales" actor={actor} lookups={lookups} initial={{ items: [{ sparepartId: 7, quantity: 2 }], paymentMode: "lunas", paid: "0.00" }} />);

    expect(html).toMatch(/id="paid"[^>]*readOnly=""[^>]*value="300\.00"|id="paid"[^>]*value="300\.00"[^>]*readOnly=""/);
  });

  it("keeps branch selection in the form URL, including while editing", () => {
    expect(operationFormHref("sales", 2)).toBe("/penjualan/tambah?cabang_id=2");
    expect(operationFormHref("repairs", 2, 9)).toBe("/service/tambah?id=9&cabang_id=2");
  });

  it("renders payment controls keyed by payment id and missing detail fields", () => {
    const paymentHtml = renderToStaticMarkup(<DetailBody kind="receivables" actor={actor} detail={{ id: 4, receipt: "P-4", total: "500.00", remaining: "300.00", payments: [{ id: 17, date: "2026-09-13", amount: "200.00" }] }} onDelete={() => {}} onComplete={() => {}} onRefresh={() => {}} />);
    const repairHtml = renderToStaticMarkup(<DetailBody kind="repairs" actor={actor} detail={{ id: 5, receipt: "S-5", total: "250.00", phone: "0812", problem: "Mati total", technicianName: "Budi" }} onDelete={() => {}} onComplete={() => {}} onRefresh={() => {}} />);
    const topUpHtml = renderToStaticMarkup(<DetailBody kind="topups" actor={actor} detail={{ id: 6, receipt: "T-6", total: "120.00", remaining: "0.00", cost: "100.00", nominal: "110.00", adminFee: "10.00" }} onDelete={() => {}} onComplete={() => {}} onRefresh={() => {}} />);

    expect(paymentHtml).toContain('id="payment-amount-17"');
    expect(paymentHtml).toContain('aria-label="Simpan pembayaran 17"');
    expect(paymentHtml).toContain('aria-label="Hapus pembayaran 17"');
    expect(repairHtml).toContain("0812");
    expect(repairHtml).toContain("Mati total");
    expect(repairHtml).toContain("Budi");
    expect(topUpHtml).toContain("Modal server / biaya wallet");
    expect(topUpHtml).toContain("Rp 100");
  });

  it("offers payment only for finished service and prints it as paid only when dibayar", () => {
    const base = { id: 5, receipt: "S-5", date: null, customer: "Ani", phone: null, device: null, problem: null, technicianId: null, technicianName: null, total: "250.00", branchId: 1, branchName: "Pusat", totalJasa: "250.00", totalSparepart: "0.00", profitJasa: "250.00", profitSparepart: "0.00", parts: [], jasa: [] };
    const button = (status: string, label: string, viewer: Actor = actor) => {
      const html = renderToStaticMarkup(<DetailBody kind="repairs" actor={viewer} detail={{ ...base, status }} onDelete={() => {}} onComplete={() => {}} onRefresh={() => {}} />);
      return html.split("<button").find((part) => part.includes(label)) ?? "";
    };
    const enabled = (status: string, label: string) => button(status, label) !== "" && !/ disabled=""/.test(button(status, label));

    expect([enabled("proses", "Selesaikan service"), enabled("proses", "Tandai sudah dibayar")]).toEqual([true, false]);
    expect([enabled("selesai", "Selesaikan service"), enabled("selesai", "Tandai sudah dibayar")]).toEqual([false, true]);
    expect([enabled("dibayar", "Selesaikan service"), enabled("dibayar", "Tandai sudah dibayar")]).toEqual([false, false]);
    const technician: Actor = { id: 3, role: "teknisi", branchId: 1 };
    expect(button("proses", "Selesaikan service", technician)).not.toBe("");
    expect(button("selesai", "Tandai sudah dibayar", technician)).toBe("");
    expect(renderToStaticMarkup(<Receipt kind="service" data={{ ...base, status: "selesai" }} />)).toContain("Rp 250,00 · Sudah selesai");
    expect(renderToStaticMarkup(<Receipt kind="service" data={{ ...base, status: "dibayar" }} />)).toContain("Rp 0,00 · Sudah dibayar");
  });

  it("prints repair contact fields and sale unit prices", () => {
    const repairHtml = renderToStaticMarkup(<Receipt kind="service" data={{ id: 5, receipt: "S-5", date: null, customer: "Ani", phone: "0812", device: "Pixel", problem: "Mati total", status: "proses", technicianId: 3, technicianName: "Budi", total: "250.00", branchId: 1, branchName: "Pusat", totalJasa: "100.00", totalSparepart: "150.00", profitJasa: "100.00", profitSparepart: "50.00", parts: [], jasa: [] }} />);
    const saleHtml = renderToStaticMarkup(<Receipt kind="sale" data={{ id: 4, receipt: "P-4", date: null, customer: "Ani", total: "300.00", discount: "0.00", paid: "300.00", remaining: "0.00", paymentMode: "lunas", status: "selesai", branchId: 1, branchName: "Pusat", profit: "100.00", initialPayment: "300.00", payments: [], items: [{ id: 7, sparepartId: 7, code: "SP-7", name: "Layar", quantity: 2, buyPrice: "100.00", sellPrice: "150.00", subtotal: "300.00", profit: "100.00" }] }} />);

    expect(repairHtml).toContain("0812");
    expect(repairHtml).toContain("Mati total");
    expect(repairHtml).toContain("Budi");
    expect(saleHtml).toContain("@ Rp 150");
  });
});
