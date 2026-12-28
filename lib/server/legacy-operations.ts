import type {
  PaymentHistory,
  RepairDetail,
  ReturnDetail,
  SaleDetail,
  TopUpDetail,
} from "@/lib/server/queries/operations";

export function saleLegacy(detail: SaleDetail): Record<string, unknown> {
  return {
    ...detail,
    no_nota: detail.receipt,
    tanggal: detail.date,
    pelanggan: detail.customer,
    diskon: detail.discount,
    dibayar: detail.paid,
    sisa: detail.remaining,
    status_pembayaran: detail.paymentMode,
    cabang_id: detail.branchId,
    laba: detail.profit,
    initial_payment: detail.initialPayment,
    items: detail.items.map((item) => ({ ...item, sparepart_id: item.sparepartId, harga_beli: item.buyPrice, harga_jual: item.sellPrice, jumlah: item.quantity, subtotal: item.subtotal, laba: item.profit })),
    pembayaran: detail.payments.map((payment) => ({ ...payment, tanggal: payment.date, nominal: payment.amount })),
  };
}

export function repairLegacy(detail: RepairDetail): Record<string, unknown> {
  return {
    ...detail,
    no_nota: detail.receipt,
    tanggal: detail.date,
    pelanggan: detail.customer,
    no_hp: detail.phone,
    merk_hp: detail.device,
    kerusakan: detail.problem,
    status_service: detail.status,
    teknisi_id: detail.technicianId,
    total_jasa: detail.totalJasa,
    total_sparepart: detail.totalSparepart,
    laba_jasa: detail.profitJasa,
    laba_sparepart: detail.profitSparepart,
    cabang_id: detail.branchId,
    items_sparepart: detail.parts.map((item) => ({ ...item, sparepart_id: item.sparepartId, harga_beli: item.buyPrice, harga_jual: item.sellPrice, jumlah: item.quantity, subtotal: item.subtotal, laba: item.profit })),
    items_jasa: detail.jasa.map((item) => ({ ...item, jasa_id: item.jasaId, harga: item.price })),
  };
}

export function topUpLegacy(detail: TopUpDetail): Record<string, unknown> {
  return {
    ...detail,
    no_nota: detail.receipt,
    tanggal: detail.date,
    pelanggan: detail.customer,
    wallet_id: detail.walletId,
    wallet_nama: detail.walletName,
    biaya_admin: detail.adminFee,
    total_bayar: detail.sellingPrice,
    biaya_modal: detail.cost,
    cabang_id: detail.branchId,
  };
}

export function returnLegacy(detail: ReturnDetail): Record<string, unknown> {
  return {
    ...detail,
    no_retur: detail.receipt,
    tanggal: detail.date,
    tipe: detail.type,
    referensi_tipe: detail.referenceType,
    referensi_id: detail.referenceId,
    sparepart_id: detail.sparepartId,
    jumlah: detail.quantity,
    nominal: detail.amount,
    keterangan: detail.note,
    cabang_id: detail.branchId,
  };
}

export function historyLegacy(detail: PaymentHistory): Record<string, unknown> {
  return {
    ...detail,
    sale_id: detail.saleId,
    no_nota: detail.receipt,
    total: detail.total,
    dibayar: detail.paid,
    sisa: detail.remaining,
    history: detail.history.map((payment) => ({ ...payment, tanggal: payment.date, nominal: payment.amount })),
  };
}
