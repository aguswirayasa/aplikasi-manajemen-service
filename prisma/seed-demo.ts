import "dotenv/config";
import { mock } from "node:test";

import { createManualCash } from "../lib/server/cash";
import { prisma } from "../lib/server/db";
import { saveBranch, saveCustomer, saveJasa, saveSparepart, saveUser, saveWallet } from "../lib/server/master";
import { formatMoney } from "../lib/server/money";
import { receiptDate } from "../lib/server/nota";
import { savePayment } from "../lib/server/receivables";
import { completeRepair, payRepair, saveRepair } from "../lib/server/repairs";
import { createReturn } from "../lib/server/returns";
import { createManualDebt, createSale } from "../lib/server/sales";
import { correctWallet, createTopUp, refillWallet } from "../lib/server/topups";
import type { Actor } from "../server/access";
import { getAdminSeedConfig, seedAdmin, type AdminSeedConfig } from "./seed";

const DAY_MS = 86_400_000;
const HISTORY_DAYS = 45;

// Two of the three allowed branches, so adding a branch can still be tried.
const BRANCHES = [
  {
    nama: "Cabang Pusat",
    alamat: "Jl. Contoh No. 1",
    telepon: "0800-0000-0001",
    technicians: [
      { username: "teknisi.pusat1", name: "Teknisi Pusat 1" },
      { username: "teknisi.pusat2", name: "Teknisi Pusat 2" },
    ],
    customers: ["Andi", "Budi", "Citra", "Dewi", "Eko", "Fitri"],
  },
  {
    nama: "Cabang Timur",
    alamat: "Jl. Contoh No. 2",
    telepon: "0800-0000-0002",
    technicians: [{ username: "teknisi.timur1", name: "Teknisi Timur 1" }],
    customers: ["Gita", "Hadi", "Indah", "Joko", "Kartika", "Lukman"],
  },
];

const PARTS = [
  { code: "LCD-SA12", name: "LCD Samsung A12", buy: 185_000, sell: 275_000, stock: 30 },
  { code: "LCD-RN10", name: "LCD Redmi Note 10", buy: 210_000, sell: 320_000, stock: 30 },
  { code: "BAT-IP11", name: "Baterai iPhone 11", buy: 160_000, sell: 250_000, stock: 30 },
  { code: "BAT-OA5S", name: "Baterai Oppo A5s", buy: 55_000, sell: 95_000, stock: 40 },
  { code: "KON-USBC", name: "Konektor charger USB-C", buy: 8_000, sell: 25_000, stock: 60 },
  { code: "SPK-UNI", name: "Speaker universal", buy: 12_000, sell: 35_000, stock: 50 },
  { code: "TG-UNI", name: "Tempered glass", buy: 5_000, sell: 20_000, stock: 100 },
  { code: "KBL-TYPEC", name: "Kabel data Type-C", buy: 11_000, sell: 30_000, stock: 80 },
];

const JASA = [
  { name: "Ganti LCD", price: 75_000 },
  { name: "Ganti baterai", price: 50_000 },
  { name: "Ganti konektor charger", price: 60_000 },
  { name: "Ganti speaker", price: 45_000 },
  { name: "Flash / install ulang", price: 80_000 },
  { name: "Pembersihan akibat air", price: 100_000 },
];

const WALLETS = ["DANA", "OVO", "GoPay"];
const TOP_UPS = [20_000, 50_000, 100_000, 25_000];
const EXPENSES = [
  { amount: 350_000, description: "Token listrik" },
  { amount: 120_000, description: "Alat tulis dan plastik kemasan" },
  { amount: 300_000, description: "Internet bulanan" },
];

/** `jasa` and `part` are positions in JASA and PARTS. */
const REPAIRS = [
  { device: "Samsung A12", problem: "Layar retak", jasa: 0, part: 0 },
  { device: "iPhone 11", problem: "Baterai cepat habis", jasa: 1, part: 2 },
  { device: "Vivo Y20", problem: "Tidak bisa mengisi daya", jasa: 2, part: 4 },
  { device: "Oppo A5s", problem: "Mati total", jasa: 4, part: null },
  { device: "Redmi Note 10", problem: "Suara pecah", jasa: 3, part: 5 },
  { device: "Realme C11", problem: "Terkena air", jasa: 5, part: null },
];

const pick = <T>(list: readonly T[], index: number): T => list[index % list.length];

/** Demo rows cannot be told apart from real ones later, so only an empty database is accepted. */
async function assertEmptyDatabase(): Promise<void> {
  const [branches, jasa] = await Promise.all([prisma.cabang.count(), prisma.jasaService.count()]);
  if (branches > 0 || jasa > 0) {
    throw new Error("Data contoh tidak dibuat: database sudah berisi data. Gunakan database baru yang masih kosong.");
  }
}

/**
 * Fills an empty database through the same commands the app uses, so stock,
 * wallet balances, cash and receipt numbers agree. The commands stamp rows with
 * the current time, so the clock is moved to spread the history over past days.
 */
export async function seedDemo(config: AdminSeedConfig): Promise<void> {
  await assertEmptyDatabase();
  const { id } = await seedAdmin(prisma, config);
  const now = Date.now();
  mock.timers.enable({ apis: ["Date"], now });
  try {
    await seedHistory({ id, role: "admin", branchId: null }, config.password, now);
  } finally {
    mock.timers.reset();
  }
}

async function seedHistory(admin: Actor, password: string, now: number): Promise<void> {
  let sequence = 0;
  const key = () => `demo-${(sequence += 1)}`;
  /** Moves the clock to a shop hour (UTC+8) on an earlier day, never past the real time. */
  const setClock = (daysAgo: number, hour: number) => {
    const day = receiptDate(new Date(now - daysAgo * DAY_MS)).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3");
    mock.timers.setTime(Math.min(Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00+08:00`), now));
  };

  setClock(HISTORY_DAYS + 1, 8);
  const jasaIds: number[] = [];
  for (const jasa of JASA) jasaIds.push((await saveJasa(admin, { name: jasa.name, price: `${jasa.price}` })).id);

  const shops = [];
  for (const branch of BRANCHES) {
    const branchId = (await saveBranch(admin, branch)).id;
    const technicians: Actor[] = [];
    for (const { username, name } of branch.technicians) {
      const user = await saveUser(admin, { username, password, namaLengkap: name, role: "teknisi", cabangId: branchId });
      technicians.push({ id: user.id, role: "teknisi", branchId });
    }
    for (const [index, name] of branch.customers.entries()) {
      await saveCustomer(admin, { branchId, name, phone: `0800-1000-${branchId}00${index + 1}`, address: `Jl. Pelanggan No. ${index + 1}` });
    }
    const partIds: number[] = [];
    for (const part of PARTS) {
      partIds.push((await saveSparepart(admin, { branchId, code: part.code, name: part.name, buyPrice: `${part.buy}`, sellPrice: `${part.sell}`, stock: part.stock })).id);
    }
    await createManualCash(admin, { direction: "in", branchId, amount: "10000000", description: "Modal awal kas", operationKey: key() });
    const walletIds: number[] = [];
    for (const name of WALLETS) {
      const walletId = (await saveWallet(admin, { branchId, name, defaultFee: "2000" })).id;
      await refillWallet(admin, { walletId, amount: "1000000", operationKey: key() });
      walletIds.push(walletId);
    }
    shops.push({ branchId, technicians, partIds, walletIds, customers: branch.customers, sales: 0, repairs: 0, topUps: 0, expenses: 0 });
  }

  const due = new Map<number, Array<() => Promise<unknown>>>();
  const later = (daysAgo: number, task: () => Promise<unknown>) => {
    if (daysAgo >= 0) due.set(daysAgo, [...(due.get(daysAgo) ?? []), task]);
  };

  for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo -= 1) {
    const day = HISTORY_DAYS - daysAgo;
    setClock(daysAgo, 9);
    for (const task of due.get(daysAgo) ?? []) await task();

    for (const [index, shop] of shops.entries()) {
      const { branchId } = shop;

      if ((day + index) % 2 === 0) {
        setClock(daysAgo, 11);
        const number = (shop.sales += 1);
        const first = number % PARTS.length;
        const second = (number + 3) % PARTS.length;
        const discount = number % 5 === 0 ? 5_000 : 0;
        const total = PARTS[first].sell + PARTS[second].sell * 2 - discount;
        const credit = number % 4 === 0;
        const sale = await createSale(admin, {
          branchId,
          customer: pick(shop.customers, number),
          items: [{ sparepartId: shop.partIds[first], quantity: 1 }, { sparepartId: shop.partIds[second], quantity: 2 }],
          discount: `${discount}`,
          paymentMode: credit ? "kasbon" : "lunas",
          paid: `${credit ? 50_000 : total}`,
          operationKey: key(),
        });
        // Every second kasbon is paid off; the others keep a remaining balance.
        if (credit) {
          const amount = number % 8 === 0 ? total - 50_000 : 25_000;
          later(daysAgo - 7, () => savePayment(admin, { saleId: sale.id, amount: `${amount}`, operationKey: key() }));
        }
        if (number === 3) {
          later(daysAgo - 1, () => createReturn(admin, {
            branchId, type: "pelanggan", referenceType: "penjualan", referenceId: sale.id, sparepartId: shop.partIds[first],
            quantity: 1, amount: `${PARTS[first].sell}`, note: "Barang tidak cocok", operationKey: key(),
          }));
        }
      }

      // Finished after three days and paid after six, so today shows every status.
      if (day % 3 === index) {
        setClock(daysAgo, 13);
        const number = (shop.repairs += 1);
        const repair = pick(REPAIRS, number + index);
        const technician = pick(shop.technicians, number);
        const service = await saveRepair(technician, {
          branchId,
          customer: pick(shop.customers, number + 2),
          phone: `0800-1000-${branchId}00${((number + 2) % shop.customers.length) + 1}`,
          device: repair.device,
          problem: repair.problem,
          technicianId: technician.id,
          jasaIds: [jasaIds[repair.jasa]],
          parts: repair.part === null ? [] : [{ sparepartId: shop.partIds[repair.part], quantity: 1 }],
          operationKey: key(),
        });
        later(daysAgo - 3, () => completeRepair(technician, { id: service.id, operationKey: key() }));
        later(daysAgo - 6, () => payRepair(technician, { id: service.id, operationKey: key() }));
      }

      if ((day + index) % 4 === 1) {
        setClock(daysAgo, 15);
        const number = (shop.topUps += 1);
        const nominal = pick(TOP_UPS, number);
        await createTopUp(admin, {
          branchId, walletId: pick(shop.walletIds, number), customer: pick(shop.customers, number + 4),
          nominal: `${nominal}`, cost: `${nominal + 500}`, sellingPrice: `${nominal + 2_500}`, operationKey: key(),
        });
      }

      if (day % 10 === 5) {
        setClock(daysAgo, 16);
        const expense = pick(EXPENSES, (shop.expenses += 1));
        await createManualCash(admin, { direction: "out", branchId, amount: `${expense.amount}`, description: expense.description, operationKey: key() });
      }

      if (daysAgo === 20) {
        setClock(daysAgo, 17);
        await createManualDebt(admin, { branchId, customer: pick(shop.customers, 5), total: "400000", initialPayment: "100000", operationKey: key() });
        await createReturn(admin, { branchId, type: "supplier", sparepartId: shop.partIds[5], quantity: 2, amount: "24000", note: "Speaker cacat produksi", operationKey: key() });
        await correctWallet(admin, { walletId: shop.walletIds[0], direction: "decrease", amount: "5000", reason: "Selisih saldo", operationKey: key() });
      }
    }
  }
}

async function main(): Promise<void> {
  try {
    await seedDemo(getAdminSeedConfig());
    const [branches, parts, sales, repairs, topUps, cash] = await Promise.all([
      prisma.cabang.count(),
      prisma.sparepart.count(),
      prisma.penjualan.count(),
      prisma.service.count(),
      prisma.topUp.count(),
      prisma.kasMasuk.aggregate({ _sum: { nominal: true } }),
    ]);
    process.stdout.write(`Data contoh siap: ${branches} cabang, ${parts} sparepart, ${sales} penjualan, ${repairs} service, ${topUps} top up, kas masuk Rp ${formatMoney(cash._sum.nominal ?? 0n)}\n`);
    process.stdout.write(`Akun teknisi: ${BRANCHES.flatMap((branch) => branch.technicians.map((user) => user.username)).join(", ")} (password sama dengan ADMIN_PASSWORD)\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("seed-demo.ts")) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Demo seed failed"}\n`);
    process.exitCode = 1;
  });
}
