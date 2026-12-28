import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function login(page: Page, username = "cashier", password = "cashier-password"): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function tableRow(page: Page, kind: string, text: string): Promise<Locator> {
  const list = page.getByTestId(`operation-list-${kind}`);
  const desktopRow = list.locator("tbody tr:visible").filter({ hasText: text }).first();
  const mobileRow = list.locator("div.md\\:hidden > [data-slot='card']:visible").filter({ hasText: text }).first();
  const row = (page.viewportSize()?.width ?? 0) >= 768 ? desktopRow : mobileRow;
  await expect(row).toBeVisible();
  return row;
}

function idFromHref(href: string | null): number {
  const match = href?.match(/\/(\d+)(?:\?.*)?$/);
  expect(match, `expected an operation id in href ${href ?? "null"}`).not.toBeNull();
  return Number(match?.[1]);
}

const operationRouteCases = [
  { list: "/penjualan", add: "/penjualan/tambah", navLabel: "Penjualan", listHeading: "Penjualan", addHeading: "Tambah Penjualan", listTestId: "operation-list-sales", createTestId: "operation-create-sales", edit: false, print: true, complete: false },
  { list: "/service", add: "/service/tambah", navLabel: "Service", listHeading: "Service", addHeading: "Tambah Service", listTestId: "operation-list-repairs", createTestId: "operation-create-repairs", edit: true, print: true, complete: true },
  { list: "/topup", add: "/topup/tambah", navLabel: "Top up", listHeading: "Top up", addHeading: "Tambah Top up", listTestId: "operation-list-topups", createTestId: "operation-create-topups", edit: true, print: false, complete: false },
  { list: "/retur", add: "/retur/tambah", navLabel: "Retur", listHeading: "Retur", addHeading: "Tambah Retur", listTestId: "operation-list-returns", createTestId: "operation-create-returns", edit: false, print: false, complete: false },
  { list: "/piutang", add: "/piutang/tambah", navLabel: "Piutang", listHeading: "Piutang", addHeading: "Tambah Piutang", listTestId: "operation-list-receivables", createTestId: "operation-create-receivables", edit: true, print: false, complete: false },
  { list: "/kas-masuk", add: "/kas-masuk/tambah", navLabel: "Kas masuk", listHeading: "Kas masuk", addHeading: "Tambah Kas masuk", listTestId: "operation-list-cashIn", createTestId: "operation-create-cashIn", edit: false, print: false, complete: false },
  { list: "/kas-keluar", add: "/kas-keluar/tambah", navLabel: "Kas keluar", listHeading: "Kas keluar", addHeading: "Tambah Kas keluar", listTestId: "operation-list-cashOut", createTestId: "operation-create-cashOut", edit: false, print: false, complete: false },
] as const;

type OperationRoute = (typeof operationRouteCases)[number];

async function noPageOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

async function goBackFromOperationForm(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: `Kembali ke ${label}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${label === "Service" ? "service" : label === "Top up" ? "topup" : label === "Kas masuk" ? "kas-masuk" : label === "Kas keluar" ? "kas-keluar" : label === "Piutang" ? "piutang" : label === "Retur" ? "retur" : "penjualan"}$`));
}

async function exerciseOperationForm(page: Page, route: OperationRoute, stamp: number): Promise<void> {
  await page.goto(`${route.add}?cabang_id=1`);
  await expect(page.getByTestId(route.createTestId)).toBeVisible();
  const branch = page.locator("#branchId");
  await expect(branch).toBeVisible();
  await expect(branch).toHaveValue("1");

  if (route.list === "/penjualan") {
    await page.getByLabel("Pelanggan").fill(`Route smoke sale ${stamp}`);
    await page.getByTestId("line-item-add").click();
    await page.getByTestId("line-item-sparepart").selectOption("1");
    await page.getByTestId("line-item-quantity").fill("2");
    await page.getByLabel("Diskon").fill("1");
    await page.getByLabel("Metode pembayaran").selectOption("kasbon");
    await page.getByLabel("DP awal").fill("1");
    await page.evaluate(() => { (window as typeof window & { __cameraRequested?: boolean }).__cameraRequested = false; });
    await page.getByTestId("line-item-scan").click();
    const scanner = page.getByTestId("barcode-scanner");
    await expect(scanner).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { __cameraRequested?: boolean }).__cameraRequested))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(scanner).toBeHidden();
    await page.getByTestId("line-item-remove").click();
    await expect(page.getByTestId("line-item-row")).toHaveCount(0);
  } else if (route.list === "/service") {
    await page.getByLabel("Pelanggan").fill(`Route smoke service ${stamp}`);
    await page.getByLabel("Nomor HP").fill("081234567890");
    await page.getByLabel("Perangkat / merek").fill("Route smoke device");
    await page.getByLabel("Teknisi").selectOption({ index: 1 });
    await page.getByLabel("Keluhan / kerusakan").fill("Route smoke problem");
    await page.getByTestId("line-item-add").click();
    await page.getByTestId("line-item-sparepart").selectOption("2");
    await page.getByTestId("line-item-quantity").fill("1");
    const jasa = page.getByRole("checkbox").first();
    await jasa.check();
    await jasa.uncheck();
    await page.getByTestId("line-item-remove").click();
    await expect(page.getByTestId("line-item-row")).toHaveCount(0);
  } else if (route.list === "/topup") {
    await page.getByLabel("Pelanggan").fill(`Route smoke topup ${stamp}`);
    await page.getByLabel("Wallet *", { exact: true }).selectOption({ index: 1 });
    await page.getByLabel("Nominal pada nota").fill("1000");
    await page.getByLabel("Modal server / biaya wallet").fill("900");
    await page.getByLabel("Harga jual / diterima").fill("1100");
  } else if (route.list === "/retur") {
    await page.getByLabel("Tipe retur").selectOption("supplier");
    await page.getByLabel("Tipe retur").selectOption("pelanggan");
    await page.getByLabel("Referensi tipe").selectOption("penjualan");
    await page.getByLabel("ID referensi").fill("1");
    await page.getByLabel("Sparepart").selectOption("1");
    await page.getByLabel("Jumlah").fill("1");
    await page.getByLabel("Nominal refund / nilai retur").fill("1");
    await page.getByLabel("Keterangan").fill(`Route smoke return ${stamp}`);
  } else if (route.list === "/piutang") {
    await page.getByLabel("Pelanggan").fill(`Route smoke debt ${stamp}`);
    await page.getByLabel("Total piutang").fill("1000");
    await page.getByLabel("Pembayaran awal / DP").fill("0");
  } else if (route.list === "/kas-masuk" || route.list === "/kas-keluar") {
    await page.getByLabel("Nominal").fill("1000");
    await page.getByLabel("Keterangan").fill(`Route smoke ${route.navLabel} ${stamp}`);
  }

  await noPageOverflow(page);
  await goBackFromOperationForm(page, route.navLabel);
}

async function exerciseOperationList(page: Page, route: OperationRoute, searchTerm: string, completeService: boolean): Promise<void> {
  const kind = route.listTestId.slice("operation-list-".length);
  await page.goto(route.list);
  const root = page.getByTestId(route.listTestId);
  await expect(page.getByRole("heading", { name: route.listHeading }).last()).toBeVisible();
  await expect(root).toBeVisible();

  await page.getByRole("textbox", { name: "Cari" }).fill(searchTerm);
  const branchFilter = page.locator("select[name='cabang_id']");
  await expect(branchFilter).toBeVisible();
  await branchFilter.selectOption("1");
  if (route.list === "/penjualan") await page.getByLabel("Status").selectOption("lunas");
  if (route.list === "/service") await page.getByLabel("Status").selectOption("proses");
  if (route.list === "/retur") await page.getByLabel("Tipe retur").selectOption("pelanggan");
  const dates = page.locator("input[type='date']");
  await dates.nth(0).fill("2026-01-01");
  await dates.nth(1).fill("2026-12-31");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await expect(page).toHaveURL(/search=/);
  await expect(page.getByRole("link", { name: "Bersihkan filter", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Bersihkan filter", exact: true }).click();
  await page.goto(route.list);

  const pagination = page.getByRole("navigation", { name: "Paginasi operasional" });
  await expect(pagination).toBeVisible();
  const second = pagination.getByRole("link", { name: "2", exact: true });
  await expect(second).toBeVisible();
  await second.click();
  await expect(page).toHaveURL(/page=2/);
  await expect(root.locator("tbody tr:visible, [data-slot='card']:visible").first()).toBeVisible();
  await page.goto(route.list);

  let row = await tableRow(page, kind, searchTerm);
  await row.getByTestId("operation-detail-button").click();
  const detail = page.getByTestId("operation-detail");
  await expect(detail).toBeVisible();
  if (route.complete) {
    const complete = detail.getByRole("button", { name: "Selesaikan service", exact: true });
    await expect(complete).toBeVisible();
    if (completeService) {
      await expect(complete).toBeEnabled();
      await complete.click();
      await expect(detail).toContainText("Sudah selesai");
    } else {
      await complete.focus();
      await expect(complete).toBeFocused();
    }
  } else {
    await expect(detail.getByRole("button", { name: "Selesaikan service", exact: true })).toHaveCount(0);
  }
  const detailPrint = detail.getByRole("button", { name: "Cetak", exact: true });
  await expect(detailPrint).toHaveCount(route.print ? 1 : 0);
  if (route.print) {
    const popupPromise = page.waitForEvent("popup");
    await detailPrint.click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(/\/cetak\//);
    await popup.close();
  }
  if (route.list === "/piutang") {
    const paymentForm = detail.getByTestId("payment-form");
    await expect(paymentForm).toBeVisible();
    await detail.getByLabel("Nominal pembayaran").fill("1");
    await detail.getByLabel("Nominal pembayaran").fill("");
    const historyPromise = page.waitForEvent("popup");
    await detail.getByRole("button", { name: "Riwayat pembayaran", exact: true }).click();
    const history = await historyPromise;
    await expect(history).toHaveURL(/\/piutang\/history\//);
    await expect(history.locator("body")).toContainText('"history"');
    await history.close();
  }
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();

  row = await tableRow(page, kind, searchTerm);
  const rowPrint = row.getByRole("button", { name: "Cetak nota", exact: true });
  await expect(rowPrint).toHaveCount(route.print ? 1 : 0);
  if (route.print) {
    const popupPromise = page.waitForEvent("popup");
    await rowPrint.click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(/\/cetak\//);
    await popup.close();
  }
  const edit = row.getByRole("button", { name: /^Edit / });
  await expect(edit).toHaveCount(route.edit ? 1 : 0);
  if (route.edit) {
    await edit.click();
    await expect(page.getByTestId(route.createTestId)).toBeVisible();
    if (route.list === "/service") await page.getByLabel("Keluhan / kerusakan").fill("Route smoke edit");
    if (route.list === "/topup") await page.getByLabel("Pelanggan").fill("Route smoke edit");
    if (route.list === "/piutang") await page.getByLabel("Pelanggan").fill("Route smoke edit");
    await goBackFromOperationForm(page, route.navLabel);
    await page.goto(route.list);
    row = await tableRow(page, kind, searchTerm);
  }
  const deleteButton = row.getByRole("button", { name: /^Hapus / }).first();
  await expect(deleteButton).toBeVisible();
  await deleteButton.click();
  const dialog = page.getByTestId("confirmation-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("confirmation-cancel").click();
  await expect(dialog).toBeHidden();
  await expect(deleteButton).toBeFocused();
  await root.getByTestId(`add-${kind}`).click();
  await expect(page.getByTestId(route.createTestId)).toBeVisible();
  await goBackFromOperationForm(page, route.navLabel);
  await noPageOverflow(page);
}

test("cashier completes the M3-M4 transaction flows with protected automatic cash", async ({ page }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const screenshotDir = join(process.cwd(), ".superpowers", "sdd", "plan", "m3-m4-screenshots");
  mkdirSync(screenshotDir, { recursive: true });
  const saleCustomer = `E2E Sale ${stamp}`;
  const repairCustomer = `E2E Repair ${stamp}`;
  const topUpCustomer = `E2E Top Up ${stamp}`;
  const debtCustomer = `E2E Debt ${stamp}`;
  const manualCashDescription = `E2E manual cash ${stamp}`;

  await login(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/penjualan");
  await expect(page.getByTestId("operation-list-sales")).toBeVisible();
  await expect(page.getByRole("button", { name: "Buka navigasi" })).toBeVisible();

  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(page.getByRole("button", { name: "Buka navigasi" })).toHaveCount(0);

  await page.goto("/penjualan/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(saleCustomer);
  await page.getByTestId("line-item-add").click();
  await page.getByTestId("line-item-sparepart").selectOption("1");
  await page.getByTestId("line-item-quantity").fill("1");
  await expect(page.getByLabel("Dibayar penuh")).toHaveValue("150000.00");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/penjualan(?:\?.*)?$/);

  const saleRow = await tableRow(page, "sales", saleCustomer);
  const saleReceipt = (await saleRow.locator("td").first().innerText()).trim();
  const salePrintHref = await saleRow.getByRole("button", { name: "Cetak nota", exact: true }).getAttribute("href");
  const saleId = idFromHref(salePrintHref);
  expect(saleReceipt).toMatch(/^PJ-/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/penjualan/cetak/${saleId}`);
  await expect(page.getByText(saleReceipt)).toBeVisible();
  await expect(page.getByText("Rp 150.000,00").first()).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.screenshot({ path: join(screenshotDir, "sale-receipt-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto("/kas-masuk");
  await page.getByRole("textbox", { name: "Cari" }).fill(saleReceipt);
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await expect(page).toHaveURL(/\/kas-masuk\?search=/);
  const automaticCashRow = await tableRow(page, "cashIn", saleReceipt);
  await expect(automaticCashRow).toContainText("penjualan");
  await expect(automaticCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);

  await page.goto("/service/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(repairCustomer);
  await page.getByLabel("Nomor HP").fill("081234567890");
  await page.getByLabel("Perangkat / merek").fill("Samsung A51");
  await page.getByLabel("Teknisi").selectOption("");
  await page.getByLabel("Keluhan / kerusakan").fill("Layar pecah");
  await page.getByTestId("line-item-add").click();
  await page.getByTestId("line-item-sparepart").selectOption("2");
  await page.getByTestId("line-item-quantity").fill("1");
  await page.locator("label").filter({ hasText: "Ganti LCD" }).getByRole("checkbox").check();
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/service(?:\?.*)?$/);

  let repairRow = await tableRow(page, "repairs", repairCustomer);
  const repairReceipt = (await repairRow.locator("td").first().innerText()).trim();
  const repairPrintHref = await repairRow.getByRole("button", { name: "Cetak nota", exact: true }).getAttribute("href");
  const repairId = idFromHref(repairPrintHref);
  await repairRow.getByRole("button", { name: /^Edit / }).click();
  await page.getByLabel("Keluhan / kerusakan").fill("Layar pecah dan blank");
  await page.getByTestId("line-item-quantity").fill("2");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/service(?:\?.*)?$/);
  repairRow = await tableRow(page, "repairs", repairCustomer);
  await repairRow.getByTestId("operation-detail-button").click();
  const repairDetail = page.getByTestId("operation-detail");
  await expect(repairDetail).toContainText("Layar pecah dan blank");
  await repairDetail.getByRole("button", { name: "Selesaikan service", exact: true }).click();
  await expect(repairDetail).toContainText("Sudah selesai");
  await page.goto(`/kas-masuk?search=${encodeURIComponent(`Service ${repairReceipt}`)}`);
  await expect(page.getByText("Belum ada kas masuk")).toBeVisible();
  await page.goto("/service");
  repairRow = await tableRow(page, "repairs", repairCustomer);
  await repairRow.getByTestId("operation-detail-button").click();
  await repairDetail.getByRole("button", { name: "Tandai sudah dibayar", exact: true }).click();
  await expect(repairDetail).toContainText("Sudah dibayar");
  await page.goto(`/service/cetak/${repairId}`);
  await expect(page.getByText("Layar pecah dan blank")).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(screenshotDir, "service-receipt-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(`/kas-masuk?search=${encodeURIComponent(`Service ${repairReceipt}`)}`);
  const serviceCashRow = await tableRow(page, "cashIn", repairReceipt);
  await expect(serviceCashRow).toContainText("service");
  await expect(serviceCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);
  await page.goto("/jurnal-kas?cabang_id=1");
  const journalRow = page.getByTestId("cash-journal").getByRole("row").filter({ hasText: repairReceipt });
  await expect(journalRow).toHaveCount(1);
  await expect(journalRow.getByRole("cell").nth(2)).toContainText("Rp ");
  await expect(journalRow.getByRole("cell").nth(3)).toHaveText("—");

  await page.context().clearCookies();
  await login(page, "admin", "admin-password");
  await page.goto("/service");
  repairRow = await tableRow(page, "repairs", repairCustomer);
  await expect(repairRow.getByRole("button", { name: /^Edit / })).toHaveCount(1);
  await repairRow.getByRole("button", { name: /^Edit / }).click();
  await expect(page.getByTestId("operation-create-repairs")).toBeVisible();
  await page.getByLabel("Teknisi").selectOption("");
  await page.getByLabel("Keluhan / kerusakan").fill("Layar pecah admin edit");
  await page.getByTestId("line-item-quantity").fill("1");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/service(?:\?.*)?$/);
  repairRow = await tableRow(page, "repairs", repairCustomer);
  await expect(repairRow).toContainText("Rp 135.000");
  await repairRow.getByTestId("operation-detail-button").click();
  const editedRepairDetail = page.getByTestId("operation-detail");
  await expect(editedRepairDetail).toContainText("Layar pecah admin edit");
  await page.keyboard.press("Escape");
  await expect(editedRepairDetail).toBeHidden();
  await page.goto(`/kas-masuk?search=${encodeURIComponent(`Service ${repairReceipt}`)}`);
  const updatedServiceCashRow = await tableRow(page, "cashIn", repairReceipt);
  await expect(updatedServiceCashRow).toContainText("service");
  await expect(updatedServiceCashRow).toContainText("Rp 135.000");
  await expect(updatedServiceCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);
  await page.goto("/service");
  repairRow = await tableRow(page, "repairs", repairCustomer);
  await repairRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-repairs").locator("tbody tr").filter({ hasText: repairCustomer })).toHaveCount(0);

  await page.goto("/topup/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(topUpCustomer);
  await page.getByLabel("Wallet *", { exact: true }).selectOption("1");
  await page.getByLabel("Nominal pada nota").fill("100000");
  await page.getByLabel("Modal server / biaya wallet").fill("98000");
  await page.getByLabel("Harga jual / diterima").fill("102000");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/topup(?:\?.*)?$/);
  let topUpRow = await tableRow(page, "topups", topUpCustomer);
  const topUpReceipt = (await topUpRow.locator("td").first().innerText()).trim();
  await page.goto(`/kas-masuk?search=${encodeURIComponent(topUpReceipt)}`);
  const topUpCashRow = await tableRow(page, "cashIn", topUpReceipt);
  await expect(topUpCashRow).toContainText("topup");
  await expect(topUpCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);
  await page.goto("/topup");
  topUpRow = await tableRow(page, "topups", topUpCustomer);
  await topUpRow.getByTestId("operation-detail-button").click();
  const topUpDetail = page.getByTestId("operation-detail");
  await expect(topUpDetail).toContainText("Wallet:");
  await expect(topUpDetail).toContainText("Biaya admin:");
  await expect(topUpDetail).toContainText("Rp 4.000");
  await page.keyboard.press("Escape");
  await expect(topUpDetail).toBeHidden();
  const updatedTopUpCustomer = `${topUpCustomer} Updated`;
  let updatedTopUpRow = await tableRow(page, "topups", topUpCustomer);
  await updatedTopUpRow.getByRole("button", { name: /^Edit / }).click();
  await page.getByLabel("Pelanggan").fill(updatedTopUpCustomer);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/topup(?:\?.*)?$/);
  updatedTopUpRow = await tableRow(page, "topups", updatedTopUpCustomer);
  await updatedTopUpRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-topups").locator("tbody tr").filter({ hasText: updatedTopUpCustomer })).toHaveCount(0);

  await page.goto("/wallet");
  const refillForm = page.getByTestId("wallet-refill-form");
  await refillForm.getByLabel("Nominal isi ulang").fill("100000");
  await refillForm.getByRole("button", { name: "Isi ulang", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saldo wallet berhasil diisi ulang.");
  await page.goto("/kas-keluar");
  await page.getByRole("textbox", { name: "Cari" }).fill("Refill Wallet");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  const refillCashRow = await tableRow(page, "cashOut", "Refill Wallet");
  await expect(refillCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);

  await page.goto("/piutang/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(debtCustomer);
  await page.getByLabel("Total piutang").fill("300000");
  await page.getByLabel("Pembayaran awal / DP").fill("50000");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/piutang(?:\?.*)?$/);
  let debtRow = await tableRow(page, "receivables", debtCustomer);
  const detailResponse = page.waitForResponse((response) => response.url().includes("/piutang/detail/") && response.ok());
  await debtRow.getByTestId("operation-detail-button").click();
  const debtId = idFromHref((await detailResponse).url());
  let debtDetail = page.getByTestId("operation-detail");
  await expect(debtDetail.getByTestId("payment-form")).toBeVisible();
  await debtDetail.getByLabel("Nominal pembayaran").fill("100000");
  await debtDetail.getByRole("button", { name: "Bayar", exact: true }).click();
  await expect(debtDetail).toContainText("Rp 150.000");
  await page.keyboard.press("Escape");
  await page.goto(`/kas-masuk?search=${encodeURIComponent(`Pembayaran Piutang ${debtId}`)}`);
  const paymentCashRow = await tableRow(page, "cashIn", `Pembayaran Piutang ${debtId}`);
  await expect(paymentCashRow).toContainText("piutang");
  await expect(paymentCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);
  await page.goto("/piutang");
  debtRow = await tableRow(page, "receivables", debtCustomer);
  await debtRow.getByTestId("operation-detail-button").click();
  debtDetail = page.getByTestId("operation-detail");
  const installment = debtDetail.getByLabel(/^Pembayaran /);
  await installment.fill("120000");
  await debtDetail.getByRole("button", { name: /^Simpan pembayaran / }).click();
  await expect(debtDetail).toContainText("Rp 130.000");
  const paymentDelete = debtDetail.getByRole("button", { name: /^Hapus pembayaran / });
  await paymentDelete.click();
  const paymentDialog = page.getByTestId("confirmation-dialog");
  await expect(paymentDialog).toBeVisible();
  await paymentDialog.getByTestId("confirmation-cancel").click();
  await expect(paymentDialog).toBeHidden();
  await expect(paymentDelete).toBeFocused();
  await paymentDelete.click();
  let paymentRequestStarted = false;
  await page.route("**/piutang**", async (route) => {
    if (route.request().method() === "POST") {
      paymentRequestStarted = true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await route.continue();
  });
  await paymentDialog.getByTestId("confirmation-confirm").click();
  await expect.poll(() => paymentRequestStarted).toBe(true);
  await expect(paymentDialog.getByTestId("confirmation-confirm")).toBeDisabled();
  await expect(paymentDialog.getByTestId("confirmation-cancel")).toBeDisabled();
  await expect(paymentDialog).toBeHidden();
  await page.unroute("**/piutang**");
  await expect(debtDetail.getByLabel(/^Pembayaran /)).toHaveCount(0);
  await expect(debtDetail).toContainText("Rp 250.000");
  await page.keyboard.press("Escape");
  await expect(debtDetail).toBeHidden();
  const receivableRow = await tableRow(page, "receivables", debtCustomer);
  await receivableRow.getByRole("button", { name: /Hapus/ }).click();
  await expect(page.getByTestId("confirmation-dialog")).toBeVisible();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-receivables").locator("tbody tr").filter({ hasText: debtCustomer })).toHaveCount(0);

  await page.goto("/retur/tambah?cabang_id=1");
  await page.getByLabel("Tipe retur").selectOption("pelanggan");
  await page.getByLabel("Referensi tipe").selectOption("penjualan");
  await page.getByLabel("ID referensi").fill(String(saleId));
  await page.getByLabel("Sparepart").selectOption("1");
  await page.getByLabel("Jumlah").fill("1");
  await page.getByLabel("Nominal refund / nilai retur").fill("150000");
  await page.getByLabel("Keterangan").fill(`Refund untuk ${saleReceipt}`);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/retur(?:\?.*)?$/);
  const returnRow = page.getByTestId("operation-list-returns").locator("tbody tr").first();
  await expect(returnRow).toBeVisible();
  await expect(returnRow).toContainText("Pelanggan");
  await expect(returnRow).toContainText("LCD Samsung A51");
  const returnReceipt = (await returnRow.locator("td").first().innerText()).trim();
  await returnRow.getByTestId("operation-detail-button").click();
  const returnDetail = page.getByTestId("operation-detail");
  await expect(returnDetail).toContainText(`penjualan #${saleId}`);
  await page.keyboard.press("Escape");
  await page.goto(`/kas-keluar?search=${encodeURIComponent(returnReceipt)}`);
  const refundCashRow = await tableRow(page, "cashOut", returnReceipt);
  await expect(refundCashRow).toContainText("Retur Penjualan");
  await expect(refundCashRow.getByRole("button", { name: /Hapus/ })).toHaveCount(0);

  await page.goto("/retur/tambah?cabang_id=1");
  await page.getByLabel("Tipe retur").selectOption("supplier");
  await page.getByLabel("Sparepart").selectOption("2");
  await page.getByLabel("Jumlah").fill("1");
  await page.getByLabel("Nominal refund / nilai retur").fill("45000");
  await page.getByLabel("Keterangan").fill(`Retur supplier ${stamp}`);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/retur(?:\?.*)?$/);
  const supplierReturnRow = page.getByTestId("operation-list-returns").locator("tbody tr").filter({ hasText: "Supplier" }).first();
  await expect(supplierReturnRow).toBeVisible();
  const supplierReturnReceipt = (await supplierReturnRow.locator("td").first().innerText()).trim();
  await supplierReturnRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-returns").locator("tbody tr").filter({ hasText: supplierReturnReceipt })).toHaveCount(0);
  const customerReturnRow = page.getByTestId("operation-list-returns").locator("tbody tr").filter({ hasText: "Pelanggan" }).first();
  await customerReturnRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-returns").locator("tbody tr").filter({ hasText: "Pelanggan" })).toHaveCount(0);

  await page.goto("/penjualan");
  const saleToDelete = await tableRow(page, "sales", saleCustomer);
  await saleToDelete.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-sales").locator("tbody tr").filter({ hasText: saleCustomer })).toHaveCount(0);

  await page.goto("/kas-masuk/tambah?cabang_id=1");
  await page.getByLabel("Nominal").fill("75000");
  await page.getByLabel("Keterangan").fill(manualCashDescription);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/kas-masuk(?:\?.*)?$/);
  await page.getByRole("textbox", { name: "Cari" }).fill(manualCashDescription);
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  const manualCashRow = await tableRow(page, "cashIn", manualCashDescription);
  await expect(manualCashRow).toContainText("manual");
  await expect(manualCashRow.getByRole("button", { name: /Hapus/ })).toBeVisible();
  await manualCashRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-cashIn").locator("tbody tr").filter({ hasText: manualCashDescription })).toHaveCount(0);
});

test("parity audit covers empty lines, operation filters, lookup failure, history, and cash-out controls", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const debtCustomer = `E2E Audit Debt ${stamp}`;
  const cashOutDescription = `E2E audit cash out ${stamp}`;

  await login(page);

  await page.goto("/penjualan/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(debtCustomer);
  await page.getByTestId("operation-submit").click();
  await expect(page.getByTestId("operation-error")).toContainText("Pilih minimal satu sparepart");
  await expect(page.getByLabel("Pelanggan")).toHaveValue(debtCustomer);
  await page.getByTestId("line-item-add").click();
  await expect(page.getByTestId("line-item-row")).toHaveCount(1);
  await page.getByTestId("line-item-remove").click();
  await expect(page.getByTestId("line-item-row")).toHaveCount(0);

  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        (window as typeof window & { __cameraRequested?: boolean }).__cameraRequested = true;
        throw new DOMException("No test camera", "NotAllowedError");
      },
    });
  });
  await page.getByTestId("line-item-scan").click();
  const scanner = page.getByTestId("barcode-scanner");
  await expect(scanner).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { __cameraRequested?: boolean }).__cameraRequested))).toBe(true);
  await scanner.getByLabel("Kode barcode manual").fill("UNKNOWN-E2E");
  await scanner.getByRole("button", { name: "Gunakan", exact: true }).click();
  await expect(page.getByTestId("line-item-error")).toContainText("tidak ditemukan");

  await page.goto("/penjualan?status=lunas&from=2026-01-01&to=2026-12-31");
  await expect(page.getByLabel("Status")).toHaveValue("lunas");
  await expect(page.getByLabel("Dari")).toHaveValue("2026-01-01");
  await expect(page.getByLabel("Sampai")).toHaveValue("2026-12-31");
  await page.reload();
  await expect(page.getByLabel("Status")).toHaveValue("lunas");
  await page.getByRole("link", { name: "Bersihkan filter", exact: true }).click();
  await expect(page).toHaveURL(/\/penjualan$/);

  await page.goto("/piutang/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(debtCustomer);
  await page.getByLabel("Total piutang").fill("200000");
  await page.getByLabel("Pembayaran awal / DP").fill("50000");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/piutang(?:\?.*)?$/);
  let debtRow = await tableRow(page, "receivables", debtCustomer);
  await debtRow.getByRole("button", { name: /^Edit / }).click();
  await page.getByLabel("Total piutang").fill("250000");
  await page.getByLabel("Pembayaran awal / DP").fill("75000");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/piutang(?:\?.*)?$/);
  debtRow = await tableRow(page, "receivables", debtCustomer);
  await expect(debtRow).toContainText("Rp 250.000");
  await expect(debtRow).toContainText("Rp 75.000");
  await expect(debtRow).toContainText("Rp 175.000");
  const debtReceipt = (await debtRow.locator("td").first().innerText()).trim();
  await debtRow.getByTestId("operation-detail-button").click();
  const debtDetail = page.getByTestId("operation-detail");
  const historyPromise = page.waitForEvent("popup");
  await debtDetail.getByRole("button", { name: "Riwayat pembayaran", exact: true }).click();
  const history = await historyPromise;
  await expect(history.locator("body")).toContainText(debtReceipt);
  await history.close();
  await page.keyboard.press("Escape");
  await expect(debtDetail).toBeHidden();

  await page.goto("/kas-keluar/tambah?cabang_id=1");
  await page.getByLabel("Nominal").fill("12500");
  await page.getByLabel("Keterangan").fill(cashOutDescription);
  await page.route("**/kas-keluar", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 250));
    await route.continue();
  });
  await page.getByTestId("operation-submit").click();
  await expect(page.getByTestId("operation-submit")).toBeDisabled();
  await expect(page).toHaveURL(/\/kas-keluar(?:\?.*)?$/);
  await page.unroute("**/kas-keluar");
  const cashOutRow = await tableRow(page, "cashOut", cashOutDescription);
  const cashOutDelete = cashOutRow.getByRole("button", { name: /Hapus/ });
  await cashOutDelete.click();
  await expect(page.getByTestId("confirmation-dialog")).toBeVisible();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-cancel").click();
  await expect(cashOutDelete).toBeFocused();
  await cashOutDelete.click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-cashOut").locator("tbody tr").filter({ hasText: cashOutDescription })).toHaveCount(0);

  await page.goto(`/piutang?search=${encodeURIComponent(debtCustomer)}`);
  const remainingDebtRow = await tableRow(page, "receivables", debtCustomer);
  await remainingDebtRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-receivables").locator("tbody tr").filter({ hasText: debtCustomer })).toHaveCount(0);
});

test("parity audit retries payment deletion after a route-induced failure", async ({ page }) => {
  test.setTimeout(90_000);
  const customer = `E2E payment retry ${Date.now()}`;

  await login(page);
  await page.goto("/piutang/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(customer);
  await page.getByLabel("Total piutang").fill("100000");
  await page.getByLabel("Pembayaran awal / DP").fill("0");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/piutang(?:\?.*)?$/);

  const row = await tableRow(page, "receivables", customer);
  await row.getByTestId("operation-detail-button").click();
  const detail = page.getByTestId("operation-detail");
  let paymentCreateKey = "";
  page.on("request", (request) => {
    if (request.method() !== "POST" || !request.url().includes("/piutang")) return;
    const postData = request.postData();
    if (!postData) return;
    try {
      const payload = JSON.parse(postData) as Array<{ amount?: string; operationKey?: string }>;
      if (payload[0]?.amount === "50000" && payload[0].operationKey) paymentCreateKey = payload[0].operationKey;
    } catch {
      // Other server-action payloads are not relevant to this audit.
    }
  });
  await detail.getByLabel("Nominal pembayaran").fill("50000");
  await detail.getByRole("button", { name: "Bayar", exact: true }).click();
  await expect(detail).toContainText("Rp 50.000");
  await expect.poll(() => paymentCreateKey).not.toBe("");

  const paymentDelete = detail.getByRole("button", { name: /^Hapus pembayaran / });
  let failOnce = true;
  await page.route("**/piutang**", async (route) => {
    if (failOnce && route.request().method() === "POST") {
      failOnce = false;
      const postData = route.request().postData();
      const payload = JSON.parse(postData ?? "[]") as Array<{ operationKey?: string }>;
      payload[0].operationKey = paymentCreateKey;
      await route.continue({ postData: JSON.stringify(payload) });
      return;
    }
    await route.continue();
  });

  await paymentDelete.click();
  const dialog = page.getByTestId("confirmation-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("confirmation-confirm").click();
  await expect.poll(() => failOnce).toBe(false);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/kunci operasi|gagal|coba lagi|error/i);
  await expect(dialog.getByTestId("confirmation-confirm")).toBeEnabled();

  await dialog.getByTestId("confirmation-confirm").click();
  await expect(dialog).toBeHidden();
  await page.unroute("**/piutang**");
  await expect(detail.getByLabel(/^Pembayaran /)).toHaveCount(0);
  await expect(detail).toContainText("Rp 100.000");
  await page.keyboard.press("Escape");

  const remaining = await tableRow(page, "receivables", customer);
  await remaining.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-receivables").locator("tbody tr").filter({ hasText: customer })).toHaveCount(0);
});

test("parity audit covers duplicate sale lines, discount, and kasbon DP controls", async ({ page }) => {
  test.setTimeout(60_000);
  const customer = "E2E duplicate sale " + Date.now();

  await login(page);
  await page.goto("/penjualan/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(customer);
  await page.getByTestId("line-item-add").click();
  await page.getByTestId("line-item-add").click();
  const firstPart = await page.getByTestId("line-item-sparepart").nth(0).inputValue();
  await page.getByTestId("line-item-sparepart").nth(1).selectOption(firstPart);
  await expect(page.getByTestId("line-item-row")).toHaveCount(1);
  await expect(page.getByTestId("line-item-quantity").nth(0)).toHaveValue("2");
  await page.getByTestId("line-item-add").click();
  await expect(page.getByTestId("line-item-row")).toHaveCount(2);
  await expect(page.getByTestId("line-item-quantity").nth(1)).toHaveValue("1");
  await page.getByLabel("Diskon").fill("10000");
  await page.getByLabel("Metode pembayaran").selectOption("kasbon");
  await page.getByLabel("DP awal").fill("50000");
  await expect(page.getByText("Rp 310.000,00")).toBeVisible();
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/penjualan(?:\?.*)?$/);

  const saleRow = await tableRow(page, "sales", customer);
  await expect(saleRow).toContainText("Rp 310.000");
  await expect(saleRow).toContainText("Rp 50.000");
  await expect(saleRow).toContainText("Rp 260.000");
  await saleRow.getByTestId("operation-detail-button").click();
  const detail = page.getByTestId("operation-detail");
  await expect(detail).toContainText("LCD Samsung A51");
  await expect(detail).toContainText("Baterai Samsung A51");
  await expect(detail).toContainText("2 pcs");
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
  await saleRow.getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-sales").locator("tbody tr").filter({ hasText: customer })).toHaveCount(0);
});

test("parity audit exercises every transaction list and add control at acceptance widths", async ({ page }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const smokeDebt = `E2E route smoke debt ${stamp}`;
  const smokeReturn = `E2E route smoke return ${stamp}`;
  const smokeCashIn = `E2E route smoke cash in ${stamp}`;
  const smokeCashOut = `E2E route smoke cash out ${stamp}`;
  let smokeReturnReceipt = "";

  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        (window as typeof window & { __cameraRequested?: boolean }).__cameraRequested = true;
        throw new DOMException("No test camera", "NotAllowedError");
      },
    });
  });
  await login(page, "admin", "admin-password");
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto("/piutang/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(smokeDebt);
  await page.getByLabel("Total piutang").fill("100000");
  await page.getByLabel("Pembayaran awal / DP").fill("0");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/piutang(?:\?.*)?$/);

  await page.goto("/retur/tambah?cabang_id=1");
  await page.getByLabel("Tipe retur").selectOption("pelanggan");
  await page.getByLabel("Referensi tipe").selectOption("penjualan");
  await page.getByLabel("ID referensi").fill("1");
  await page.getByLabel("Sparepart").selectOption("1");
  await page.getByLabel("Jumlah").fill("1");
  await page.getByLabel("Nominal refund / nilai retur").fill("150000");
  await page.getByLabel("Keterangan").fill(smokeReturn);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/retur(?:\?.*)?$/);
  smokeReturnReceipt = (await page.getByTestId("operation-list-returns").locator("tbody tr").first().locator("td").first().innerText()).trim();

  await page.goto("/kas-masuk/tambah?cabang_id=1");
  await page.getByLabel("Nominal").fill("12500");
  await page.getByLabel("Keterangan").fill(smokeCashIn);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/kas-masuk(?:\?.*)?$/);

  await page.goto("/kas-keluar/tambah?cabang_id=1");
  await page.getByLabel("Nominal").fill("12500");
  await page.getByLabel("Keterangan").fill(smokeCashOut);
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/kas-keluar(?:\?.*)?$/);

  for (const width of [390, 768, 1366, 1440]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.goto("/dashboard");
    for (const route of operationRouteCases) {
      const visibleNav = page.locator('nav[aria-label="Navigasi utama"]:visible');
      if (await visibleNav.count() === 0) {
        await page.getByRole("button", { name: "Buka navigasi" }).click();
      }
      await page.locator('nav[aria-label="Navigasi utama"]:visible').getByRole("link", { name: route.navLabel, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${route.list}$`));
      await exerciseOperationList(page, route, route.list === "/piutang" ? smokeDebt : route.list === "/retur" ? smokeReturnReceipt : route.list === "/kas-masuk" ? smokeCashIn : route.list === "/kas-keluar" ? smokeCashOut : route.list === "/penjualan" ? "PJ-E2E-BASE" : route.list === "/service" ? "SV-E2E-BASE" : "TU-E2E-BASE", width === 1440);
      await exerciseOperationForm(page, route, stamp);
    }
  }

  await page.goto("/retur");
  await page.getByRole("textbox", { name: "Cari" }).fill(smokeReturnReceipt);
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await (await tableRow(page, "returns", smokeReturnReceipt)).getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-returns").locator("tbody tr").filter({ hasText: smokeReturnReceipt })).toHaveCount(0);

  await page.goto("/piutang");
  await page.getByRole("textbox", { name: "Cari" }).fill(smokeDebt);
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await (await tableRow(page, "receivables", smokeDebt)).getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-receivables").locator("tbody tr").filter({ hasText: smokeDebt })).toHaveCount(0);

  await page.goto("/kas-masuk");
  await page.getByRole("textbox", { name: "Cari" }).fill(smokeCashIn);
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await (await tableRow(page, "cashIn", smokeCashIn)).getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-cashIn").locator("tbody tr").filter({ hasText: smokeCashIn })).toHaveCount(0);

  await page.goto("/kas-keluar");
  await page.getByRole("textbox", { name: "Cari" }).fill(smokeCashOut);
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await (await tableRow(page, "cashOut", smokeCashOut)).getByRole("button", { name: /Hapus/ }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-cashOut").locator("tbody tr").filter({ hasText: smokeCashOut })).toHaveCount(0);
});
