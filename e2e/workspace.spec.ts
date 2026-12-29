import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { BarcodeFormat, QRCodeWriter } from "@zxing/library";

const widths = [390, 768, 1366, 1440];
const masterCases = [
  { slug: "cabang", title: "Manajemen cabang", singular: "cabang", paginated: false, fields: ["#nama", "#alamat", "#telepon", "#aktif"] },
  { slug: "users", title: "Manajemen user", singular: "user", paginated: true, fields: ["#username", "#password", "#namaLengkap", "#role", "#cabangId", "#aktif"] },
  { slug: "pelanggan", title: "Master pelanggan", singular: "pelanggan", paginated: true, fields: ["#name", "#phone", "#address", "#branchId"] },
  { slug: "sparepart", title: "Master sparepart", singular: "sparepart", paginated: true, fields: ["#code", "#name", "#buyPrice", "#sellPrice", "#stock", "#branchId"] },
  { slug: "jasa", title: "Data jasa service", singular: "jasa", paginated: true, fields: ["#name", "#price"] },
  { slug: "wallet", title: "Master wallet", singular: "wallet", paginated: true, fields: ["#name", "#defaultFee", "#openingBalance", "#branchId"] },
] as const;

async function exerciseMasterCreateForm(page: Page, item: (typeof masterCases)[number]): Promise<void> {
  const add = page.getByTestId(`add-${item.slug}`);
  await expect(add).toBeVisible();
  await add.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  for (const selector of item.fields) {
    const field = dialog.locator(selector);
    await expect(field).toBeVisible();
    const tag = await field.evaluate((element) => element.tagName.toLowerCase());
    const type = await field.getAttribute("type");
    if (type === "checkbox") {
      const checked = await field.isChecked();
      await field.click();
      await expect(field).toBeChecked({ checked: !checked });
      await field.click();
    } else if (tag === "select") {
      const values = await field.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
      await field.selectOption(values.at(-1) ?? "");
    } else {
      await field.fill(type === "number" ? "1" : "audit");
      await expect(field).not.toHaveValue("");
    }
  }
  if (item.slug === "sparepart") {
    await dialog.getByTestId("open-barcode-scanner").click();
    const scanner = page.getByTestId("barcode-scanner");
    await expect(scanner).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(scanner).toBeHidden();
  }
  await dialog.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();
}

async function login(page: Page, username = "admin", password = "admin-password") {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(username === "technician" ? /\/service$/ : /\/dashboard$/);
}

async function hasTouchTarget(locator: Locator, minimum = 44) {
  const box = await locator.boundingBox();
  expect(box, `expected ${await locator.getAttribute("aria-label")} to have a rendered box`).not.toBeNull();
  expect(box?.width).toBeGreaterThanOrEqual(minimum);
  expect(box?.height).toBeGreaterThanOrEqual(minimum);
}

function visibleItemName(page: Page, name: string) {
  return page.locator("td:visible, p.truncate.font-semibold:visible").filter({ hasText: name }).first();
}

async function qrCodePng(page: Page, value: string): Promise<Buffer> {
  const matrix = new QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 33, 33, new Map());
  const cells: boolean[] = [];
  for (let y = 0; y < matrix.getHeight(); y += 1) {
    for (let x = 0; x < matrix.getWidth(); x += 1) {
      cells.push(matrix.get(x, y));
    }
  }
  const base64 = await page.evaluate(({ bits, size }) => {
    const scale = 10;
    const canvas = document.createElement("canvas");
    canvas.width = size * scale;
    canvas.height = size * scale;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "black";
    bits.forEach((set, index) => {
      if (set) context.fillRect((index % size) * scale, Math.floor(index / size) * scale, scale, scale);
    });
    return canvas.toDataURL("image/png").split(",")[1];
  }, { bits: cells, size: matrix.getWidth() });
  return Buffer.from(base64, "base64");
}

async function deleteItem(page: Page, name: string) {
  await page.getByRole("button", { name: `Hapus ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hapus", exact: true }).click();
  await expect(visibleItemName(page, name)).toHaveCount(0);
}

test("admin can navigate every master page at all acceptance widths", async ({ page }) => {
  test.setTimeout(300_000);
  const screenshotDir = join(process.cwd(), ".superpowers", "sdd", "plan", "t03-screenshots");
  mkdirSync(screenshotDir, { recursive: true });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => { throw new DOMException("No test camera", "NotAllowedError"); },
    });
  });
  await login(page);
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    for (const item of masterCases) {
      await page.goto(`/${item.slug}`);
      await expect(page.getByRole("heading", { name: item.title }).last()).toBeVisible();
      await expect(page.getByTestId(`master-page-${item.slug}`)).toBeVisible();
      const search = page.getByLabel(`Cari ${item.singular}`);
      await search.fill("Paging");
      const branch = page.locator(`select[name='cabang_id']`);
      if (["users", "pelanggan", "sparepart", "wallet"].includes(item.slug)) {
        await expect(branch).toBeVisible();
        await branch.selectOption("1");
      } else {
        await expect(branch).toHaveCount(0);
      }
      await page.getByRole("button", { name: "Cari", exact: true }).click();
      await expect(page).toHaveURL(/search=Paging/);
      await page.getByRole("link", { name: "Bersihkan", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/${item.slug}$`));

      const pagination = page.getByRole("navigation", { name: "Paginasi data" });
      await expect(pagination).toHaveCount(item.paginated ? 1 : 0);
      if (item.paginated) {
        const pageTwo = pagination.getByRole("link", { name: "2", exact: true });
        await expect(pageTwo).toBeVisible();
        await pageTwo.click();
        await expect(page).toHaveURL(/page=2/);
        await page.goto(`/${item.slug}`);
      }

      const edit = page.getByRole("button", { name: /^Edit / }).first();
      await expect(edit).toBeVisible();
      await edit.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "Batal", exact: true }).click();
      await expect(edit).toBeFocused();

      const remove = page.getByRole("button", { name: /^Hapus / }).first();
      await expect(remove).toBeVisible();
      await remove.click();
      const alert = page.getByRole("alertdialog");
      await expect(alert).toBeVisible();
      await alert.getByRole("button", { name: "Batal", exact: true }).click();
      await expect(remove).toBeFocused();

      await exerciseMasterCreateForm(page, item);
      if (item.slug === "wallet") {
        const balance = page.getByTestId("wallet-balance-actions");
        await expect(balance).toBeVisible();
        await balance.getByLabel("Nominal isi ulang").fill("1");
        await balance.getByLabel("Arah koreksi").selectOption("decrease");
        await balance.getByLabel("Nominal", { exact: true }).fill("1");
        await balance.getByLabel("Alasan koreksi").fill("audit");
      }
      if (item.slug === "cabang" && width <= 768) {
        const menu = page.getByRole("button", { name: "Buka navigasi" });
        await hasTouchTarget(menu);
        await menu.click();
        await expect(page.getByRole("navigation", { name: "Navigasi utama" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(menu).toBeFocused();
      }
      if (item.slug === "cabang" && width >= 1366) await expect(page.getByRole("button", { name: "Buka navigasi" })).toHaveCount(0);
      await page.screenshot({ path: join(screenshotDir, `${width}-${item.slug}.png`), fullPage: true });
    }
  }
});

test("admin can use filters, CRUD, native constraints, scanner, and focus-safe forms", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto("/users");
  await page.getByLabel("Cari user").fill("Demo");
  await page.getByLabel("Cabang").first().selectOption("2");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await expect(page.getByLabel("Cari user")).toHaveValue("Demo");
  await expect(page.getByLabel("Cabang").first()).toHaveValue("2");
  await expect(page).toHaveURL(/search=Demo.*cabang_id=2/);
  await page.reload();
  await expect(page.getByLabel("Cari user")).toHaveValue("Demo");
  await page.getByRole("link", { name: "Pelanggan", exact: true }).click();
  await expect(page).toHaveURL(/\/pelanggan$/);
  await page.goBack();
  await expect(page).toHaveURL(/users\?search=Demo.*cabang_id=2/);
  await expect(page.getByLabel("Cabang").first()).toHaveValue("2");

  await page.setViewportSize({ width: 390, height: 844 });

  const customerName = `E2E Customer ${Date.now()}`;
  const updatedCustomerName = `${customerName} Updated`;
  await page.goto("/pelanggan");
  await page.getByTestId("add-pelanggan").click();
  await expect(page.getByRole("dialog")).toContainText("Tambah pelanggan");
  await page.getByLabel("Nama pelanggan").fill(customerName);
  await page.getByLabel("Nomor telepon").fill("081234567890");
  await page.route("**/pelanggan", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 250));
    await route.continue();
  });
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByRole("button", { name: /Menyimpan|Simpan/, exact: false })).toBeDisabled();
  await expect(visibleItemName(page, customerName)).toBeVisible();
  await page.unroute("**/pelanggan");

  await page.getByRole("button", { name: `Edit ${customerName}` }).click();
  await page.getByLabel("Nama pelanggan").fill(updatedCustomerName);
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(visibleItemName(page, updatedCustomerName)).toBeVisible();

  await page.getByRole("button", { name: `Hapus ${updatedCustomerName}` }).click();
  const customerDelete = page.getByRole("alertdialog");
  await expect(customerDelete).toBeVisible();
  await customerDelete.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(customerDelete).toBeHidden();
  await page.getByRole("button", { name: `Hapus ${updatedCustomerName}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hapus", exact: true }).click();
  await expect(visibleItemName(page, updatedCustomerName)).toHaveCount(0);

  await page.goto("/sparepart");
  await page.getByTestId("add-sparepart").click();
  const invalidForm = page.getByRole("dialog");
  await expect(invalidForm).toContainText("Tambah sparepart");
  await page.locator("#code").fill("E2E-INVALID");
  await page.getByLabel("Nama sparepart").fill("Invalid pricing sample");
  const buyPrice = page.getByLabel("Harga beli");
  const sellPrice = page.getByLabel("Harga jual");
  const stock = page.getByLabel("Stok");
  await buyPrice.fill("100.00");
  await sellPrice.fill("50.00");
  await stock.fill("2");
  await expect(buyPrice).toHaveAttribute("step", "0.01");
  await expect(buyPrice).toHaveAttribute("min", "0");
  await expect(stock).toHaveAttribute("step", "1");
  await expect(stock).toHaveAttribute("min", "0");
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByTestId("master-form-error")).toContainText("Periksa kembali");
  await expect(buyPrice).toHaveValue("100.00");
  await expect(sellPrice).toHaveValue("50.00");
  await invalidForm.getByRole("button", { name: "Batal", exact: true }).click();

  await page.getByTestId("add-sparepart").click();
  const scannerForm = page.getByRole("dialog");
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        (window as typeof window & { __cameraRequested?: boolean }).__cameraRequested = true;
        throw new DOMException("No test camera", "NotAllowedError");
      },
    });
  });
  await page.getByTestId("open-barcode-scanner").click();
  const scanner = page.getByTestId("barcode-scanner");
  await expect(scanner).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { __cameraRequested?: boolean }).__cameraRequested))).toBe(true);
  await scanner.getByLabel("Unggah gambar barcode").setInputFiles({
    name: "image-e2e.png",
    mimeType: "image/png",
    buffer: await qrCodePng(page, "IMAGE-E2E"),
  });
  await expect(scanner).toBeHidden();
  await expect(page.locator("#code")).toHaveValue("IMAGE-E2E");
  await page.getByTestId("open-barcode-scanner").click();
  await page.getByTestId("barcode-scanner").getByLabel("Kode barcode manual").fill("MANUAL-E2E");
  await page.getByTestId("barcode-scanner").getByRole("button", { name: "Gunakan", exact: true }).click();
  await expect(page.locator("#code")).toHaveValue("MANUAL-E2E");
  await scannerForm.getByRole("button", { name: "Batal", exact: true }).click();

  await page.getByTestId("add-sparepart").click();
  const focusForm = page.getByRole("dialog");
  await page.keyboard.press("Escape");
  await expect(focusForm).toBeHidden();
  await expect(page.getByTestId("add-sparepart")).toBeFocused();
});

test("admin completes create, update, and delete through every remaining master form", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  const stamp = Date.now();

  await page.goto("/cabang");
  await page.getByRole("button", { name: "Hapus Cabang Utama" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hapus", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Penghapusan gagal");
  await page.getByRole("alertdialog").getByRole("button", { name: "Batal", exact: true }).click();

  const branchName = `E2E Cabang ${stamp}`;
  const updatedBranchName = `${branchName} Updated`;
  await page.getByTestId("add-cabang").click();
  await page.getByLabel("Nama cabang").fill(branchName);
  await page.getByLabel("Alamat").fill("Alamat uji");
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(visibleItemName(page, branchName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${branchName}` }).click();
  await page.getByLabel("Nama cabang").fill(updatedBranchName);
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(visibleItemName(page, updatedBranchName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${updatedBranchName}` }).click();
  await page.getByLabel("Cabang aktif").uncheck();
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(page.locator("tr").filter({ hasText: updatedBranchName })).toContainText("Nonaktif");
  await page.getByRole("button", { name: `Edit ${updatedBranchName}` }).click();
  await page.getByLabel("Cabang aktif").check();
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(page.locator("tr").filter({ hasText: updatedBranchName })).toContainText("Aktif");
  await deleteItem(page, updatedBranchName);

  const userName = `e2e-user-${stamp}`;
  const userFullName = `E2E User ${stamp}`;
  const updatedUserFullName = `${userFullName} Updated`;
  await page.goto("/users");
  await page.getByTestId("add-users").click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Username").fill(userName);
  await dialog.getByLabel("Password").fill("safe-e2e-password");
  await dialog.getByLabel("Nama lengkap").fill(userFullName);
  await dialog.getByLabel("Role").selectOption("teknisi");
  await dialog.getByLabel("Cabang").selectOption("1");
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(visibleItemName(page, userFullName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${userFullName}` }).click();
  await page.getByRole("dialog").getByLabel("Nama lengkap").fill(updatedUserFullName);
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(visibleItemName(page, updatedUserFullName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${updatedUserFullName}` }).click();
  await page.getByLabel("Akun aktif").uncheck();
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(page.locator("tr").filter({ hasText: updatedUserFullName })).toContainText("Nonaktif");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Username").fill(userName);
  await page.getByLabel("Password").fill("safe-e2e-password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Username atau password salah");
  await login(page);
  await page.goto("/users");
  await page.getByRole("button", { name: `Edit ${updatedUserFullName}` }).click();
  await page.getByLabel("Akun aktif").check();
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(page.locator("tr").filter({ hasText: updatedUserFullName })).toContainText("Aktif");
  await deleteItem(page, updatedUserFullName);

  const partName = `E2E Part ${stamp}`;
  const updatedPartName = `${partName} Updated`;
  await page.goto("/sparepart");
  await page.getByTestId("add-sparepart").click();
  dialog = page.getByRole("dialog");
  await dialog.locator("#code").fill(`E2E-${stamp}`);
  await dialog.getByLabel("Nama sparepart").fill(partName);
  await dialog.getByLabel("Harga beli").fill("100.25");
  await dialog.getByLabel("Harga jual").fill("125.75");
  await dialog.getByLabel("Stok").fill("4");
  await dialog.getByLabel("Cabang").selectOption("1");
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(visibleItemName(page, partName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${partName}` }).click();
  await page.getByRole("dialog").getByLabel("Nama sparepart").fill(updatedPartName);
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(visibleItemName(page, updatedPartName)).toBeVisible();
  await deleteItem(page, updatedPartName);

  const serviceName = `E2E Jasa ${stamp}`;
  const updatedServiceName = `${serviceName} Updated`;
  await page.goto("/jasa");
  await page.getByTestId("add-jasa").click();
  await page.getByRole("dialog").getByLabel("Nama jasa").fill(serviceName);
  await page.getByRole("dialog").getByLabel("Harga").fill("50.50");
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(visibleItemName(page, serviceName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${serviceName}` }).click();
  await page.getByRole("dialog").getByLabel("Nama jasa").fill(updatedServiceName);
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(visibleItemName(page, updatedServiceName)).toBeVisible();
  await deleteItem(page, updatedServiceName);

  const walletName = `E2E Wallet ${stamp}`;
  const updatedWalletName = `${walletName} Updated`;
  await page.goto("/wallet");
  await page.getByTestId("add-wallet").click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nama wallet").fill(walletName);
  await dialog.getByLabel("Biaya admin default").fill("1.25");
  await dialog.getByLabel("Saldo awal").fill("20.00");
  await dialog.getByLabel("Cabang").selectOption("1");
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(visibleItemName(page, walletName)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${walletName}` }).click();
  await page.getByRole("dialog").getByLabel("Nama wallet").fill(updatedWalletName);
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(visibleItemName(page, updatedWalletName)).toBeVisible();
  await deleteItem(page, updatedWalletName);
});

test("teknisi is limited to service with read-only sparepart and scoped lookups", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await login(page, "technician", "technician-password");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/service$/);
  for (const label of ["Dashboard", "Laporan", "Penjualan", "Top up", "Retur", "Piutang", "Kas masuk", "Kas keluar", "Jurnal kas", "Wallet", "Cabang", "Manajemen user"]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toHaveCount(0);
  }
  for (const path of ["/penjualan", "/penjualan/tambah", "/topup", "/retur", "/piutang", "/kas-masuk", "/kas-keluar", "/jurnal-kas", "/wallet", "/laporan", "/users", "/cabang"]) {
    // loading.tsx streams the page, so notFound() keeps HTTP 200 and renders the 404 body.
    await page.goto(path);
    await expect(page.getByText("This page could not be found."), path).toBeVisible();
  }
  expect((await page.request.get("/api/wallet/1")).status()).toBe(403);

  await page.goto("/sparepart");
  await expect(page.getByTestId("master-page-sparepart")).toBeVisible();
  await expect(page.getByTestId("add-sparepart")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Edit LCD Samsung A51/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Hapus LCD Samsung A51/ })).toHaveCount(0);

  await page.goto("/pelanggan");
  await expect(page.getByTestId("master-page-pelanggan")).toBeVisible();
  await page.getByTestId("add-pelanggan").click();
  await page.getByRole("dialog").getByLabel("Nama pelanggan").fill("Pelanggan Teknisi");
  await page.getByRole("dialog").getByRole("button", { name: /Simpan/ }).click();
  await expect(visibleItemName(page, "Pelanggan Teknisi")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Edit|Hapus) / })).toHaveCount(0);
  // Remove the new customer as admin so later paging counts stay unchanged.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await login(adminPage);
  await adminPage.goto("/pelanggan");
  await expect(adminPage.getByRole("button", { name: "Edit Pelanggan Teknisi" })).toBeVisible();
  await deleteItem(adminPage, "Pelanggan Teknisi");
  await adminContext.close();

  const foreignLookup = await page.request.get("/api/sparepart/2");
  expect(foreignLookup.status()).toBe(404);
  const foreignScan = await page.request.get("/api/scan-sparepart/2/FOREIGN-1");
  expect(foreignScan.status()).toBe(404);
  const allowedLookup = await page.request.get("/api/sparepart/1");
  expect(allowedLookup.status()).toBe(200);
  expect(await allowedLookup.json()).toEqual(expect.arrayContaining([expect.objectContaining({ kode: "LCD-A51" })]));
});

test("parity audit covers master paging/reset and login/logout controls", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto("/pelanggan");
  const firstPageRows = page.getByRole("table").locator("tbody tr");
  await expect(firstPageRows).toHaveCount(10);
  const firstPageText = await firstPageRows.first().innerText();
  const pagination = page.getByRole("navigation", { name: "Paginasi data" });
  await expect(pagination).toBeVisible();
  await pagination.getByRole("link", { name: "2", exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(firstPageRows).toHaveCount(2);
  await expect(firstPageRows.first()).not.toHaveText(firstPageText);
  await page.goBack();
  await expect(page).toHaveURL(/\/pelanggan$/);
  await expect(firstPageRows).toHaveCount(10);

  await page.goto("/pelanggan?search=Pelanggan%201&cabang_id=1");
  await expect(page.getByLabel("Cari pelanggan")).toHaveValue("Pelanggan 1");
  await expect(page.getByLabel("Cabang")).toHaveValue("1");
  await page.getByRole("link", { name: "Bersihkan", exact: true }).click();
  await expect(page).toHaveURL(/\/pelanggan$/);

  await page.goto("/login");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Username atau password salah");
  await expect(page.getByLabel("Username")).toHaveValue("admin");
  await page.getByLabel("Password").fill("admin-password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Buka menu pengguna" }).click();
  await page.getByRole("menuitem", { name: "Keluar", exact: true }).click();
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
});
