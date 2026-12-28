import { formatMoney } from "../money";
import { prisma } from "../db";
import { readScope, requireRole, type Actor } from "../../../server/access";

export type OperationListOptions = {
  search?: string;
  branchId?: number;
  page?: number;
  status?: string;
  type?: string;
  referenceType?: string;
  from?: string;
  to?: string;
};

export type OperationListResult<T> = { items: T[]; total: number; page: number; pageSize: 10 };
export type BranchOption = { id: number; nama: string };
export type SparepartOption = { id: number; kode: string; nama: string; hargaBeli: string; hargaJual: string; stok: number };
export type JasaOption = { id: number; nama: string; harga: string };
export type TechnicianOption = { id: number; nama: string };
export type WalletOption = { id: number; nama: string; stokSaldo: string | null; biayaAdminDefault: string | null };

export type SaleListItem = {
  id: number; receipt: string; date: string | null; customer: string; total: string; discount: string;
  paid: string; remaining: string; paymentMode: string; status: string; branchId: number; branchName: string;
};
export type SaleItemDto = {
  id: number; sparepartId: number; code: string; name: string; quantity: number;
  buyPrice: string; sellPrice: string; subtotal: string; profit: string;
};
export type PaymentDto = { id: number; date: string | null; amount: string };
export type SaleDetail = SaleListItem & { profit: string; initialPayment: string; items: SaleItemDto[]; payments: PaymentDto[] };

export type RepairListItem = {
  id: number; receipt: string; date: string | null; customer: string; phone: string | null; device: string | null;
  status: string; technicianId: number | null; technicianName: string | null; total: string; branchId: number; branchName: string;
};
export type RepairPartDto = {
  id: number; sparepartId: number; code: string; name: string; quantity: number;
  buyPrice: string; sellPrice: string; subtotal: string; profit: string;
};
export type RepairJasaDto = { id: number; jasaId: number; name: string; price: string };
export type RepairDetail = RepairListItem & {
  problem: string | null; totalJasa: string; totalSparepart: string; profitJasa: string; profitSparepart: string;
  parts: RepairPartDto[]; jasa: RepairJasaDto[];
};

export type TopUpListItem = {
  id: number; receipt: string; date: string | null; customer: string; walletId: number; walletName: string;
  nominal: string; cost: string; sellingPrice: string; adminFee: string; margin: string; branchId: number; branchName: string;
};
export type TopUpDetail = TopUpListItem;

export type ReturnListItem = {
  id: number; receipt: string; date: string | null; type: string; referenceType: string | null; referenceId: number | null;
  sparepartId: number | null; sparepartName: string | null; quantity: number; amount: string; note: string | null;
  branchId: number; branchName: string;
};
export type ReturnDetail = ReturnListItem;

export type ReceivableListItem = {
  id: number; receipt: string; date: string | null; customer: string; total: string; paid: string; remaining: string;
  paymentMode: string; status: string; initialPayment: string; branchId: number; branchName: string;
};
export type ReceivableDetail = SaleDetail;
export type PaymentHistory = { saleId: number; receipt: string; total: string; paid: string; remaining: string; history: PaymentDto[] };

export type CashListItem = {
  id: number; date: string | null; source: string; amount: string; description: string | null; origin: string;
  referenceId: number | null; branchId: number; branchName: string; deletable: boolean;
};

const PAGE_SIZE = 10 as const;

function dateValue(value: Date | null): string | null { return value ? value.toISOString() : null; }
function pageValue(value: number | undefined): number { return Number.isSafeInteger(value) && (value ?? 0) > 0 ? value as number : 1; }
function branchWhere(actor: Actor, requested?: number): { cabangId?: number } {
  const scope = readScope(actor, requested);
  return scope.branchId === null ? {} : { cabangId: scope.branchId };
}
/** Sales, top-up, return, receivable, and cash records are admin-only; teknisi only sees service. */
function adminWhere(actor: Actor, requested?: number): { cabangId?: number } {
  requireRole(actor, ["admin"]);
  return branchWhere(actor, requested);
}
function dateBoundary(value: string, days: number): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return undefined;
  parsed.setUTCDate(parsed.getUTCDate() + days);
  const target = parsed.getTime();
  const timeZone = process.env.APP_TIMEZONE?.trim() || "Asia/Makassar";
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    let instant = target;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
      const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - local;
      instant += correction;
      if (correction === 0) break;
    }
    return new Date(instant);
  } catch {
    return parsed;
  }
}
function dateWhere(options: OperationListOptions): { gte?: Date; lt?: Date } | undefined {
  const result: { gte?: Date; lt?: Date } = {};
  if (options.from) { const value = dateBoundary(options.from, 0); if (value) result.gte = value; }
  if (options.to) { const value = dateBoundary(options.to, 1); if (value) result.lt = value; }
  return Object.keys(result).length ? result : undefined;
}
async function paginate<T>(pageInput: number | undefined, count: () => Promise<number>, rows: (skip: number, take: number) => Promise<T[]>): Promise<OperationListResult<T>> {
  const page = pageValue(pageInput);
  const total = await count();
  const current = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  return { items: await rows((current - 1) * PAGE_SIZE, PAGE_SIZE), total, page: current, pageSize: PAGE_SIZE };
}

export async function listSales(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<SaleListItem>> {
  const where = { ...adminWhere(actor, options.branchId), ...(options.search ? { OR: [{ noNota: { contains: options.search.trim() } }, { pelanggan: { contains: options.search.trim() } }] } : {}), ...(options.status ? { statusPembayaran: options.status } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; noNota: string; tanggal: Date | null; pelanggan: string | null; total: bigint; diskon: bigint; dibayar: bigint; sisa: bigint; statusPembayaran: string; status: string; cabangId: number; cabang: { nama: string } }): SaleListItem => ({ id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan ?? "", total: formatMoney(row.total), discount: formatMoney(row.diskon), paid: formatMoney(row.dibayar), remaining: formatMoney(row.sisa), paymentMode: row.statusPembayaran, status: row.status, branchId: row.cabangId, branchName: row.cabang.nama });
  return paginate(options.page, () => prisma.penjualan.count({ where }), (skip, take) => prisma.penjualan.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, noNota: true, tanggal: true, pelanggan: true, total: true, diskon: true, dibayar: true, sisa: true, statusPembayaran: true, status: true, cabangId: true, cabang: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function getSale(actor: Actor, id: number): Promise<SaleDetail | null> {
  const row = await prisma.penjualan.findFirst({ where: { id, ...adminWhere(actor) }, select: { id: true, noNota: true, tanggal: true, pelanggan: true, total: true, diskon: true, laba: true, dibayar: true, sisa: true, statusPembayaran: true, status: true, initialPayment: true, cabangId: true, cabang: { select: { nama: true } }, items: { orderBy: { id: "asc" }, select: { id: true, sparepartId: true, jumlah: true, hargaBeli: true, hargaJual: true, subtotal: true, laba: true, sparepart: { select: { kode: true, nama: true } } } }, pembayaran: { orderBy: { id: "asc" }, select: { id: true, tanggal: true, nominal: true } } } });
  if (!row) return null;
  return { id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan ?? "", total: formatMoney(row.total), discount: formatMoney(row.diskon), paid: formatMoney(row.dibayar), remaining: formatMoney(row.sisa), paymentMode: row.statusPembayaran, status: row.status, branchId: row.cabangId, branchName: row.cabang.nama, profit: formatMoney(row.laba), initialPayment: formatMoney(row.initialPayment), items: row.items.map((item) => ({ id: item.id, sparepartId: item.sparepartId, code: item.sparepart.kode, name: item.sparepart.nama, quantity: item.jumlah, buyPrice: formatMoney(item.hargaBeli), sellPrice: formatMoney(item.hargaJual), subtotal: formatMoney(item.subtotal), profit: formatMoney(item.laba) })), payments: row.pembayaran.map((payment) => ({ id: payment.id, date: dateValue(payment.tanggal), amount: formatMoney(payment.nominal) })) };
}

export async function listRepairs(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<RepairListItem>> {
  const where = { ...branchWhere(actor, options.branchId), ...(options.search ? { OR: [{ noNota: { contains: options.search.trim() } }, { pelanggan: { contains: options.search.trim() } }, { merkHp: { contains: options.search.trim() } }] } : {}), ...(options.status ? { status: options.status } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; noNota: string; tanggal: Date | null; pelanggan: string; noHp: string | null; merkHp: string | null; status: string; teknisiId: number | null; teknisi: { namaLengkap: string } | null; total: bigint; cabangId: number; cabang: { nama: string } }): RepairListItem => ({ id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan, phone: row.noHp, device: row.merkHp, status: row.status, technicianId: row.teknisiId, technicianName: row.teknisi?.namaLengkap ?? null, total: formatMoney(row.total), branchId: row.cabangId, branchName: row.cabang.nama });
  return paginate(options.page, () => prisma.service.count({ where }), (skip, take) => prisma.service.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, noNota: true, tanggal: true, pelanggan: true, noHp: true, merkHp: true, status: true, teknisiId: true, teknisi: { select: { namaLengkap: true } }, total: true, cabangId: true, cabang: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function getRepair(actor: Actor, id: number): Promise<RepairDetail | null> {
  const row = await prisma.service.findFirst({ where: { id, ...branchWhere(actor) }, select: { id: true, noNota: true, tanggal: true, pelanggan: true, noHp: true, merkHp: true, kerusakan: true, status: true, teknisiId: true, teknisi: { select: { namaLengkap: true } }, totalJasa: true, totalSparepart: true, labaJasa: true, labaSparepart: true, total: true, cabangId: true, cabang: { select: { nama: true } }, itemsSparepart: { orderBy: { id: "asc" }, select: { id: true, sparepartId: true, jumlah: true, hargaBeli: true, hargaJual: true, subtotal: true, laba: true, sparepart: { select: { kode: true, nama: true } } } }, itemsJasa: { orderBy: { id: "asc" }, select: { id: true, jasaId: true, harga: true, jasa: { select: { nama: true } } } } } });
  if (!row) return null;
  return { id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan, phone: row.noHp, device: row.merkHp, status: row.status, technicianId: row.teknisiId, technicianName: row.teknisi?.namaLengkap ?? null, total: formatMoney(row.total), branchId: row.cabangId, branchName: row.cabang.nama, problem: row.kerusakan, totalJasa: formatMoney(row.totalJasa), totalSparepart: formatMoney(row.totalSparepart), profitJasa: formatMoney(row.labaJasa), profitSparepart: formatMoney(row.labaSparepart), parts: row.itemsSparepart.map((item) => ({ id: item.id, sparepartId: item.sparepartId, code: item.sparepart.kode, name: item.sparepart.nama, quantity: item.jumlah, buyPrice: formatMoney(item.hargaBeli), sellPrice: formatMoney(item.hargaJual), subtotal: formatMoney(item.subtotal), profit: formatMoney(item.laba) })), jasa: row.itemsJasa.map((item) => ({ id: item.id, jasaId: item.jasaId, name: item.jasa.nama, price: formatMoney(item.harga) })) };
}

export async function listTopUps(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<TopUpListItem>> {
  const where = { ...adminWhere(actor, options.branchId), ...(options.search ? { OR: [{ noNota: { contains: options.search.trim() } }, { pelanggan: { contains: options.search.trim() } }] } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; noNota: string; tanggal: Date | null; pelanggan: string | null; walletId: number; nominal: bigint; biayaAdmin: bigint; totalBayar: bigint; cabangId: number; cabang: { nama: string }; wallet: { nama: string } }): TopUpListItem => ({ id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan ?? "", walletId: row.walletId, walletName: row.wallet.nama, nominal: formatMoney(row.nominal), cost: formatMoney(row.totalBayar - row.biayaAdmin), sellingPrice: formatMoney(row.totalBayar), adminFee: formatMoney(row.biayaAdmin), margin: formatMoney(row.biayaAdmin), branchId: row.cabangId, branchName: row.cabang.nama });
  return paginate(options.page, () => prisma.topUp.count({ where }), (skip, take) => prisma.topUp.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, noNota: true, tanggal: true, pelanggan: true, walletId: true, nominal: true, biayaAdmin: true, totalBayar: true, cabangId: true, cabang: { select: { nama: true } }, wallet: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function getTopUp(actor: Actor, id: number): Promise<TopUpDetail | null> {
  const row = await prisma.topUp.findFirst({ where: { id, ...adminWhere(actor) }, select: { id: true, noNota: true, tanggal: true, pelanggan: true, walletId: true, nominal: true, biayaAdmin: true, totalBayar: true, cabangId: true, cabang: { select: { nama: true } }, wallet: { select: { nama: true } } } });
  if (!row) return null;
  return { id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan ?? "", walletId: row.walletId, walletName: row.wallet.nama, nominal: formatMoney(row.nominal), cost: formatMoney(row.totalBayar - row.biayaAdmin), sellingPrice: formatMoney(row.totalBayar), adminFee: formatMoney(row.biayaAdmin), margin: formatMoney(row.biayaAdmin), branchId: row.cabangId, branchName: row.cabang.nama };
}

export async function listReturns(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<ReturnListItem>> {
  const where = { ...adminWhere(actor, options.branchId), ...(options.search ? { noRetur: { contains: options.search.trim() } } : {}), ...(options.type ? { tipe: options.type } : {}), ...(options.referenceType ? { referensiTipe: options.referenceType } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; noRetur: string; tanggal: Date | null; tipe: string; referensiTipe: string | null; referensiId: number | null; sparepartId: number | null; sparepart: { nama: string } | null; jumlah: number; nominal: bigint; keterangan: string | null; cabangId: number; cabang: { nama: string } }): ReturnListItem => ({ id: row.id, receipt: row.noRetur, date: dateValue(row.tanggal), type: row.tipe, referenceType: row.referensiTipe, referenceId: row.referensiId, sparepartId: row.sparepartId, sparepartName: row.sparepart?.nama ?? null, quantity: row.jumlah, amount: formatMoney(row.nominal), note: row.keterangan, branchId: row.cabangId, branchName: row.cabang.nama });
  return paginate(options.page, () => prisma.retur.count({ where }), (skip, take) => prisma.retur.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, noRetur: true, tanggal: true, tipe: true, referensiTipe: true, referensiId: true, sparepartId: true, sparepart: { select: { nama: true } }, jumlah: true, nominal: true, keterangan: true, cabangId: true, cabang: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function getReturn(actor: Actor, id: number): Promise<ReturnDetail | null> {
  const row = await prisma.retur.findFirst({ where: { id, ...adminWhere(actor) }, select: { id: true, noRetur: true, tanggal: true, tipe: true, referensiTipe: true, referensiId: true, sparepartId: true, sparepart: { select: { nama: true } }, jumlah: true, nominal: true, keterangan: true, cabangId: true, cabang: { select: { nama: true } } } });
  if (!row) return null;
  return { id: row.id, receipt: row.noRetur, date: dateValue(row.tanggal), type: row.tipe, referenceType: row.referensiTipe, referenceId: row.referensiId, sparepartId: row.sparepartId, sparepartName: row.sparepart?.nama ?? null, quantity: row.jumlah, amount: formatMoney(row.nominal), note: row.keterangan, branchId: row.cabangId, branchName: row.cabang.nama };
}

export async function listReceivables(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<ReceivableListItem>> {
  const where = { ...adminWhere(actor, options.branchId), statusPembayaran: "kasbon", sisa: { gt: 0n }, ...(options.search ? { OR: [{ noNota: { contains: options.search.trim() } }, { pelanggan: { contains: options.search.trim() } }] } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; noNota: string; tanggal: Date | null; pelanggan: string | null; total: bigint; dibayar: bigint; sisa: bigint; statusPembayaran: string; status: string; initialPayment: bigint; cabangId: number; cabang: { nama: string } }): ReceivableListItem => ({ id: row.id, receipt: row.noNota, date: dateValue(row.tanggal), customer: row.pelanggan ?? "", total: formatMoney(row.total), paid: formatMoney(row.dibayar), remaining: formatMoney(row.sisa), paymentMode: row.statusPembayaran, status: row.status, initialPayment: formatMoney(row.initialPayment), branchId: row.cabangId, branchName: row.cabang.nama });
  return paginate(options.page, () => prisma.penjualan.count({ where }), (skip, take) => prisma.penjualan.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, noNota: true, tanggal: true, pelanggan: true, total: true, dibayar: true, sisa: true, statusPembayaran: true, status: true, initialPayment: true, cabangId: true, cabang: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function getReceivable(actor: Actor, id: number): Promise<ReceivableDetail | null> {
  const sale = await getSale(actor, id);
  if (!sale) return null;
  return { ...sale, paymentMode: sale.paymentMode, initialPayment: sale.initialPayment };
}

export async function getPaymentHistory(actor: Actor, id: number): Promise<PaymentHistory | null> {
  const sale = await getSale(actor, id);
  if (!sale) return null;
  return { saleId: sale.id, receipt: sale.receipt, total: sale.total, paid: sale.paid, remaining: sale.remaining, history: sale.payments };
}

function cashScope(actor: Actor, options: OperationListOptions): { cabangId?: number } { return adminWhere(actor, options.branchId); }
export async function listCashIn(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<CashListItem>> {
  const where = { ...cashScope(actor, options), ...(options.search ? { OR: [{ sumber: { contains: options.search.trim() } }, { keterangan: { contains: options.search.trim() } }] } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; tanggal: Date | null; sumber: string; nominal: bigint; keterangan: string | null; origin: string; referensiId: number | null; saleId: number | null; serviceId: number | null; topUpId: number | null; paymentId: number | null; cabangId: number; cabang: { nama: string } }): CashListItem => ({ id: row.id, date: dateValue(row.tanggal), source: row.sumber, amount: formatMoney(row.nominal), description: row.keterangan, origin: row.origin, referenceId: row.referensiId, branchId: row.cabangId, branchName: row.cabang.nama, deletable: row.origin === "manual" && !row.saleId && !row.serviceId && !row.topUpId && !row.paymentId });
  return paginate(options.page, () => prisma.kasMasuk.count({ where }), (skip, take) => prisma.kasMasuk.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, tanggal: true, sumber: true, nominal: true, keterangan: true, origin: true, referensiId: true, saleId: true, serviceId: true, topUpId: true, paymentId: true, cabangId: true, cabang: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function listCashOut(actor: Actor, options: OperationListOptions = {}): Promise<OperationListResult<CashListItem>> {
  const where = { ...cashScope(actor, options), ...(options.search ? { OR: [{ keperluan: { contains: options.search.trim() } }, { keterangan: { contains: options.search.trim() } }] } : {}), ...(dateWhere(options) ? { tanggal: dateWhere(options) } : {}) };
  const map = (row: { id: number; tanggal: Date | null; keperluan: string; nominal: bigint; keterangan: string | null; origin: string; returnId: number | null; walletId: number | null; cabangId: number; cabang: { nama: string } }): CashListItem => ({ id: row.id, date: dateValue(row.tanggal), source: row.keperluan, amount: formatMoney(row.nominal), description: row.keterangan, origin: row.origin, referenceId: row.returnId, branchId: row.cabangId, branchName: row.cabang.nama, deletable: row.origin === "manual" && !row.returnId && !row.walletId });
  return paginate(options.page, () => prisma.kasKeluar.count({ where }), (skip, take) => prisma.kasKeluar.findMany({ where, skip, take, orderBy: [{ tanggal: "desc" }, { id: "desc" }], select: { id: true, tanggal: true, keperluan: true, nominal: true, keterangan: true, origin: true, returnId: true, walletId: true, cabangId: true, cabang: { select: { nama: true } } } }).then((rows) => rows.map(map)));
}

export async function lookupOperationalData(actor: Actor, branchId?: number): Promise<{ branches: BranchOption[]; spareparts: SparepartOption[]; jasa: JasaOption[]; technicians: TechnicianOption[]; wallets: WalletOption[] }> {
  const selectedBranch = readScope(actor, branchId).branchId;
  const where = selectedBranch === null ? {} : { cabangId: selectedBranch };
  const [branches, spareparts, jasa, technicians, wallets] = await Promise.all([
    actor.role === "admin" ? prisma.cabang.findMany({ orderBy: { nama: "asc" }, select: { id: true, nama: true } }) : prisma.cabang.findMany({ where: { id: actor.branchId ?? -1 }, select: { id: true, nama: true } }),
    prisma.sparepart.findMany({ where, orderBy: { nama: "asc" }, select: { id: true, kode: true, nama: true, hargaBeli: true, hargaJual: true, stok: true } }),
    prisma.jasaService.findMany({ orderBy: { nama: "asc" }, select: { id: true, nama: true, harga: true } }),
    prisma.user.findMany({ where: { role: "teknisi", aktif: true, ...(selectedBranch === null ? {} : { cabangId: selectedBranch }) }, orderBy: { namaLengkap: "asc" }, select: { id: true, namaLengkap: true } }),
    actor.role !== "admin" ? Promise.resolve([]) : prisma.wallet.findMany({ where, orderBy: { nama: "asc" }, select: { id: true, nama: true, stokSaldo: true, biayaAdminDefault: true } }),
  ]);
  return { branches, spareparts: spareparts.map((row) => ({ id: row.id, kode: row.kode, nama: row.nama, hargaBeli: formatMoney(row.hargaBeli), hargaJual: formatMoney(row.hargaJual), stok: row.stok })), jasa: jasa.map((row) => ({ id: row.id, nama: row.nama, harga: formatMoney(row.harga) })), technicians: technicians.map((row) => ({ id: row.id, nama: row.namaLengkap })), wallets: wallets.map((row) => ({ id: row.id, nama: row.nama, stokSaldo: row.stokSaldo === null ? null : formatMoney(row.stokSaldo), biayaAdminDefault: row.biayaAdminDefault === null ? null : formatMoney(row.biayaAdminDefault) })) };
}
