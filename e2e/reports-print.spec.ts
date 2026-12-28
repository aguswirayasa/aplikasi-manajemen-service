import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, username = "admin", password = "admin-password"): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function noPageOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test("dashboard, report, CSV, offline assets, and branch authorization agree", async ({ page }) => {
  test.setTimeout(120_000);
  const screenshotDir = join(process.cwd(), ".superpowers", "sdd", "plan", "m5-m6-screenshots");
  mkdirSync(screenshotDir, { recursive: true });
  await page.route("**/*", async (route) => {
    const requestUrl = new URL(route.request().url());
    if ((requestUrl.protocol === "http:" || requestUrl.protocol === "https:") && requestUrl.hostname !== "127.0.0.1") {
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await login(page);

  for (const width of [390, 768, 1366, 1440]) {
    await page.setViewportSize({ width, height: width < 1000 ? 844 : 900 });
    await page.goto("/dashboard");
    await expect(page.getByTestId("dashboard")).toBeVisible();
    await expect(page.getByText("Rp 146.000,00")).toBeVisible();
    await expect(page.locator('img[src*="logo.png"]')).toHaveJSProperty("complete", true);
    await noPageOverflow(page);
    await page.screenshot({ path: join(screenshotDir, "dashboard-" + width + ".png"), fullPage: true });

    await page.goto("/laporan");
    await expect(page.getByTestId("report-page")).toBeVisible();
    await expect(page.getByText("Rp 389.000,00")).toBeVisible();
    await noPageOverflow(page);
    await page.screenshot({ path: join(screenshotDir, "laporan-" + width + ".png"), fullPage: true });
  }

  await page.goto("/dashboard");
  await page.getByLabel("Cabang").selectOption("1");
  await page.getByRole("button", { name: "Terapkan" }).click();
  await expect(page).toHaveURL(/cabang_id=1/);
  await page.reload();
  await expect(page.getByLabel("Cabang")).toHaveValue("1");

  await page.goto("/laporan");
  await page.getByLabel("Tipe laporan").selectOption("bulanan");
  await page.getByRole("button", { name: "Tampilkan" }).click();
  await expect(page).toHaveURL(/tipe=bulanan/);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh CSV" }).click();
  const download = await downloadPromise;
  const csvPath = await download.path();
  expect(csvPath).not.toBeNull();
  const csv = readFileSync(csvPath as string, "utf8");
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain("TOTAL KESELURUHAN;389000.00");
  expect(csv).toContain("VALUASI ASET STOK SPAREPART SAAT INI");

  await page.goto("/laporan?tipe=harian&tanggal=2026-02-30");
  await expect(page.locator('[data-slot="alert"]')).toContainText("Tanggal laporan tidak valid");

  await page.context().clearCookies();
  expect((await page.request.get("/laporan/export")).status()).toBe(401);
  await login(page, "technician", "technician-password");
  expect((await page.request.get("/laporan/export")).status()).toBe(403);
});

test("dashboard refreshes its timestamp on the 30-second timer and preserves branch", async ({ page }) => {
  test.setTimeout(45_000);
  await page.addInitScript(() => {
    const original = window.setInterval;
    window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => original(handler, timeout === 30_000 ? 50 : timeout, ...args)) as typeof window.setInterval;
  });
  await login(page);
  await page.goto("/dashboard?cabang_id=1");
  await expect(page.getByLabel("Cabang")).toHaveValue("1");
  const timestamp = page.getByTestId("dashboard-refresh-timestamp");
  const before = await timestamp.getAttribute("data-refresh-timestamp");
  expect(before).toBeTruthy();
  await expect.poll(() => timestamp.getAttribute("data-refresh-timestamp"), { timeout: 10_000 }).not.toBe(before);
  await expect(page.getByLabel("Cabang")).toHaveValue("1");
  await expect(page).toHaveURL(/cabang_id=1/);
});

test("sale and service receipts stay shell-free in print media", async ({ page }) => {
  const screenshotDir = join(process.cwd(), ".superpowers", "sdd", "plan", "m5-m6-screenshots");
  mkdirSync(screenshotDir, { recursive: true });
  await login(page);
  await page.emulateMedia({ media: "print" });

  for (const [route, receipt, name] of [
    ["/penjualan/cetak/1", "PJ-E2E-BASE", "sale"],
    ["/service/cetak/1", "SV-E2E-BASE", "service"],
  ] as const) {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(route);
      await expect(page.getByText(receipt)).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      expect(await page.evaluate(() => window.matchMedia("print").matches)).toBe(true);
      await noPageOverflow(page);
      await page.screenshot({ path: join(screenshotDir, name + "-receipt-print-" + width + ".png"), fullPage: true });
    }
  }
});
