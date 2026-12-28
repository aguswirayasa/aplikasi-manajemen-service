import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";

async function login(page: Page, username = "cashier", password = "cashier-password"): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

function percentile95(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ?? Infinity;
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

async function submitOperation(page: Page, route: string): Promise<{ ok: boolean; duration: number }> {
  const started = performance.now();
  await page.getByTestId("operation-submit").click();
  let ok = false;
  try {
    await expect.poll(() => page.url(), { timeout: 15_000 }).toMatch(new RegExp(`${route}(?:\\?.*)?$`));
    ok = true;
  } catch {
    await expect(page.getByTestId("operation-error")).toBeVisible({ timeout: 15_000 });
  }
  return { ok, duration: performance.now() - started };
}

test("ten authenticated clients meet the local read latency target", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const health = await request.get("/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  expect(health.headers()["x-e2e-restore-line-count"]).toBe("100000");

  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < 10; index += 1) contexts.push(await browser.newContext({ ignoreHTTPSErrors: true }));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map((page) => login(page)));
    const durations = await Promise.all(pages.flatMap((page) => [
      (async () => {
        const started = performance.now();
        const response = await page.request.get("/penjualan");
        expect(response.status()).toBe(200);
        return performance.now() - started;
      })(),
      (async () => {
        const started = performance.now();
        const response = await page.request.get("/penjualan/detail/1");
        expect(response.status()).toBe(200);
        return performance.now() - started;
      })(),
    ]));
    const p95 = percentile95(durations);
    console.log("LOCAL_TEN_CLIENT_READ_P95_MS=" + p95.toFixed(1));
    test.info().annotations.push({ type: "metric", description: "local ten-client read p95=" + p95.toFixed(1) + "ms" });
    expect(p95).toBeLessThanOrEqual(1_500);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("ten authenticated clients commit concurrent debts within the local write target", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const customers = Array.from({ length: 10 }, (_, index) => `E2E 9B write ${stamp}-${index}`);
  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < customers.length; index += 1) contexts.push(await browser.newContext({ ignoreHTTPSErrors: true }));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map(async (page, index) => {
      await login(page);
      await page.goto("/piutang/tambah?cabang_id=1");
      await page.getByLabel("Pelanggan").fill(customers[index]);
      await page.getByLabel("Total piutang").fill("100000");
      await page.getByLabel("Pembayaran awal / DP").fill("25000");
    }));

    const results = await Promise.all(pages.map((page) => submitOperation(page, "/piutang")));
    expect(results.every((result) => result.ok)).toBe(true);
    const p95 = percentile95(results.map((result) => result.duration));
    console.log("LOCAL_TEN_CLIENT_WRITE_P95_MS=" + p95.toFixed(1));
    test.info().annotations.push({ type: "metric", description: "local ten-client write p95=" + p95.toFixed(1) + "ms" });
    expect(p95).toBeLessThanOrEqual(2_000);

    const records = await Promise.all(pages.map(async (page, index) => {
      await expect(page.getByTestId("operation-list-receivables").locator("tbody tr:visible").filter({ hasText: customers[index] })).toHaveCount(1);
      const row = await tableRow(page, "receivables", customers[index]);
      await expect(row).toContainText("Rp 100.000");
      await expect(row).toContainText("Rp 25.000");
      await expect(row).toContainText("Rp 75.000");
      const detailResponse = page.waitForResponse((response) => response.ok() && /\/piutang\/detail\/\d+$/.test(response.url()));
      await row.getByTestId("operation-detail-button").click();
      const body = await (await detailResponse).json() as { data: { id: number; receipt: string; total: string; paid: string; remaining: string; initialPayment: string; payments: unknown[] } };
      expect(body.data.total).toBe("100000.00");
      expect(body.data.paid).toBe("25000.00");
      expect(body.data.remaining).toBe("75000.00");
      expect(body.data.initialPayment).toBe("25000.00");
      expect(body.data.payments).toHaveLength(0);
      await page.keyboard.press("Escape");
      return { id: body.data.id, receipt: body.data.receipt };
    }));
    expect(new Set(records.map((record) => record.id)).size).toBe(customers.length);
    expect(new Set(records.map((record) => record.receipt)).size).toBe(customers.length);

    const verifier = pages[0];
    for (const record of records) {
      await verifier.goto(`/kas-masuk?search=${encodeURIComponent(record.receipt)}`);
      const cashList = verifier.getByTestId("operation-list-cashIn");
      await expect(cashList.locator("tbody tr:visible")).toHaveCount(1);
      const cashRow = cashList.locator("tbody tr:visible").first();
      await expect(cashRow).toContainText("sale");
      await expect(cashRow).toContainText("Rp 25.000");
    }

    for (const customer of customers) {
      await verifier.goto(`/piutang?search=${encodeURIComponent(customer)}`);
      const row = await tableRow(verifier, "receivables", customer);
      await row.getByRole("button", { name: /^Hapus / }).click();
      await verifier.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
      await expect(verifier.getByTestId("operation-list-receivables").locator("tbody tr").filter({ hasText: customer })).toHaveCount(0);
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("last-item stock race commits one sale and one linked cash effect", async ({ browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const customers = [`E2E 9B stock ${stamp}-a`, `E2E 9B stock ${stamp}-b`];
  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < customers.length; index += 1) contexts.push(await browser.newContext({ ignoreHTTPSErrors: true }));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map(async (page, index) => {
      await login(page);
      await page.goto("/penjualan/tambah?cabang_id=1");
      await page.getByLabel("Pelanggan").fill(customers[index]);
      await page.getByTestId("line-item-add").click();
      await page.getByTestId("line-item-sparepart").selectOption("2");
      await page.getByTestId("line-item-quantity").fill("3");
    }));

    const results = await Promise.all(pages.map((page) => submitOperation(page, "/penjualan")));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toHaveLength(1);
    await expect(pages[results.findIndex((result) => !result.ok)].getByTestId("operation-error")).toContainText(/stok/i);

    const winnerIndex = results.findIndex((result) => result.ok);
    const loserIndex = results.findIndex((result) => !result.ok);
    const winner = pages[winnerIndex];
    await pages[loserIndex].goto(`/penjualan?search=${encodeURIComponent(customers[loserIndex])}`);
    await expect(pages[loserIndex].getByTestId("operation-list-sales").locator("tbody tr:visible").filter({ hasText: customers[loserIndex] })).toHaveCount(0);
    const row = await tableRow(winner, "sales", customers[winnerIndex]);
    const receipt = (await row.locator("td").first().innerText()).trim();
    const saleId = idFromHref(await row.getByRole("button", { name: "Cetak nota", exact: true }).getAttribute("href"));
    expect(receipt).toMatch(/^PJ-/);
    await expect(winner.getByTestId("operation-list-sales").locator("tbody tr:visible").filter({ hasText: receipt })).toHaveCount(1);

    const detailResponse = await winner.request.get(`/penjualan/detail/${saleId}`);
    expect(detailResponse.status()).toBe(200);
    const detail = await detailResponse.json() as { data: { receipt: string; total: string; paid: string; remaining: string; items: Array<{ sparepartId: number; quantity: number }>; payments: unknown[] } };
    expect(detail.data.receipt).toBe(receipt);
    expect(detail.data.total).toBe("255000.00");
    expect(detail.data.paid).toBe("255000.00");
    expect(detail.data.remaining).toBe("0.00");
    expect(detail.data.items).toHaveLength(1);
    expect(detail.data.items[0]).toMatchObject({ sparepartId: 2, quantity: 3 });
    expect(detail.data.payments).toHaveLength(0);
    const partsResponse = await winner.request.get("/api/sparepart/1");
    const parts = await partsResponse.json() as Array<{ id: number; stok: number }>;
    expect(parts.find((part) => part.id === 2)?.stok).toBe(0);
    await winner.goto(`/kas-masuk?search=${encodeURIComponent(receipt)}`);
    const cashList = winner.getByTestId("operation-list-cashIn");
    await expect(cashList.locator("tbody tr:visible")).toHaveCount(1);
    await expect(cashList.locator("tbody tr:visible").first()).toContainText("sale");
    await expect(cashList.locator("tbody tr:visible").first()).toContainText("Rp 255.000");

    await winner.goto(`/penjualan?search=${encodeURIComponent(customers[winnerIndex])}`);
    await (await tableRow(winner, "sales", customers[winnerIndex])).getByRole("button", { name: /^Hapus / }).click();
    await winner.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
    await expect(winner.getByTestId("operation-list-sales").locator("tbody tr").filter({ hasText: receipt })).toHaveCount(0);
    const restoredParts = await (await winner.request.get("/api/sparepart/1")).json() as Array<{ id: number; stok: number }>;
    expect(restoredParts.find((part) => part.id === 2)?.stok).toBe(3);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("last-wallet balance race commits one top-up and one linked cash effect", async ({ browser }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const customers = [`E2E 9B wallet ${stamp}-a`, `E2E 9B wallet ${stamp}-b`];
  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < customers.length; index += 1) contexts.push(await browser.newContext({ ignoreHTTPSErrors: true }));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map(async (page, index) => {
      await login(page);
      await page.goto("/topup/tambah?cabang_id=1");
      await page.getByLabel("Pelanggan").fill(customers[index]);
      await page.getByLabel("Wallet *", { exact: true }).selectOption("1");
      await page.getByLabel("Nominal pada nota").fill("500000");
      await page.getByLabel("Modal server / biaya wallet").fill("500000");
      await page.getByLabel("Harga jual / diterima").fill("500000");
    }));

    const results = await Promise.all(pages.map((page) => submitOperation(page, "/topup")));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toHaveLength(1);
    await expect(pages[results.findIndex((result) => !result.ok)].getByTestId("operation-error")).toContainText(/saldo wallet/i);

    const winnerIndex = results.findIndex((result) => result.ok);
    const loserIndex = results.findIndex((result) => !result.ok);
    const winner = pages[winnerIndex];
    await pages[loserIndex].goto(`/topup?search=${encodeURIComponent(customers[loserIndex])}`);
    await expect(pages[loserIndex].getByTestId("operation-list-topups").locator("tbody tr:visible").filter({ hasText: customers[loserIndex] })).toHaveCount(0);
    const row = await tableRow(winner, "topups", customers[winnerIndex]);
    const receipt = (await row.locator("td").first().innerText()).trim();
    expect(receipt).toMatch(/^TU-/);
    const detailResponse = winner.waitForResponse((response) => response.ok() && /\/topup\/detail\/\d+$/.test(response.url()));
    await row.getByTestId("operation-detail-button").click();
    const detail = await (await detailResponse).json() as { data: { id: number; receipt: string; nominal: string; cost: string; sellingPrice: string } };
    expect(detail.data.receipt).toBe(receipt);
    expect(detail.data.nominal).toBe("500000.00");
    expect(detail.data.cost).toBe("500000.00");
    expect(detail.data.sellingPrice).toBe("500000.00");
    await winner.keyboard.press("Escape");
    const wallets = await (await winner.request.get("/api/wallet/1")).json() as Array<{ id: number; stok_saldo: string | null }>;
    expect(wallets.find((wallet) => wallet.id === 1)?.stok_saldo).toBe("0.00");
    await winner.goto(`/kas-masuk?search=${encodeURIComponent(receipt)}`);
    const cashList = winner.getByTestId("operation-list-cashIn");
    await expect(cashList.locator("tbody tr:visible")).toHaveCount(1);
    await expect(cashList.locator("tbody tr:visible").first()).toContainText("Rp 500.000");

    await winner.goto(`/topup?search=${encodeURIComponent(customers[winnerIndex])}`);
    await (await tableRow(winner, "topups", customers[winnerIndex])).getByRole("button", { name: /^Hapus / }).click();
    await winner.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
    await expect(winner.getByTestId("operation-list-topups").locator("tbody tr").filter({ hasText: receipt })).toHaveCount(0);
    const restoredWallets = await (await winner.request.get("/api/wallet/1")).json() as Array<{ id: number; stok_saldo: string | null }>;
    expect(restoredWallets.find((wallet) => wallet.id === 1)?.stok_saldo).toBe("500000.00");
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("concurrent installment payment settles the last balance once", async ({ browser, page }) => {
  test.setTimeout(150_000);
  const stamp = Date.now();
  const customer = `E2E 9B payment race ${stamp}`;
  await login(page);
  await page.goto("/piutang/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(customer);
  await page.getByLabel("Total piutang").fill("100000");
  await page.getByLabel("Pembayaran awal / DP").fill("0");
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/piutang(?:\?.*)?$/);
  const row = await tableRow(page, "receivables", customer);
  const detailResponse = page.waitForResponse((response) => response.ok() && /\/piutang\/detail\/\d+$/.test(response.url()));
  await row.getByTestId("operation-detail-button").click();
  const createdDetail = await (await detailResponse).json() as { data: { id: number; receipt: string } };
  await page.keyboard.press("Escape");

  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < 2; index += 1) contexts.push(await browser.newContext({ ignoreHTTPSErrors: true }));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map(async (client) => {
      await login(client);
      await client.goto(`/piutang?search=${encodeURIComponent(customer)}`);
      const clientRow = await tableRow(client, "receivables", customer);
      await clientRow.getByTestId("operation-detail-button").click();
      const detail = client.getByTestId("operation-detail");
      await expect(detail.getByTestId("payment-form")).toBeVisible();
      await detail.getByLabel("Nominal pembayaran").fill("100000");
    }));
    const actionResponses = pages.map((client) => client.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/piutang")));
    await Promise.all(pages.map((client) => client.getByTestId("operation-detail").getByRole("button", { name: "Bayar", exact: true }).click()));
    expect(await Promise.all(actionResponses.map(async (response) => (await response).status()))).toEqual([200, 200]);

    const historyResponse = await pages[0].request.get(`/piutang/history/${createdDetail.data.id}`);
    expect(historyResponse.status()).toBe(200);
    const history = await historyResponse.json() as { data: { saleId: number; receipt: string; total: string; paid: string; remaining: string; history: Array<{ id: number; amount: string }> } };
    expect(history.data.saleId).toBe(createdDetail.data.id);
    expect(history.data.receipt).toBe(createdDetail.data.receipt);
    expect(history.data.total).toBe("100000.00");
    expect(history.data.paid).toBe("100000.00");
    expect(history.data.remaining).toBe("0.00");
    expect(history.data.history).toHaveLength(1);
    expect(history.data.history[0]?.amount).toBe("100000.00");
    await pages[0].goto(`/kas-masuk?search=${encodeURIComponent(`Piutang ${createdDetail.data.id}`)}`);
    const cashList = pages[0].getByTestId("operation-list-cashIn");
    await expect(cashList.locator("tbody tr:visible")).toHaveCount(1);
    await expect(cashList.locator("tbody tr:visible").first()).toContainText("piutang");
    await expect(cashList.locator("tbody tr:visible").first()).toContainText("Rp 100.000");

    await pages[0].goto(`/penjualan?search=${encodeURIComponent(createdDetail.data.receipt)}`);
    const saleRow = await tableRow(pages[0], "sales", createdDetail.data.receipt);
    await saleRow.getByRole("button", { name: /^Hapus / }).click();
    await pages[0].getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
    await expect(pages[0].getByTestId("operation-list-sales").locator("tbody tr").filter({ hasText: createdDetail.data.receipt })).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("concurrent repair completion and payment create one linked cash effect", async ({ browser, page }) => {
  test.setTimeout(120_000);
  const customer = `E2E 9B completion ${Date.now()}`;
  await login(page);
  await page.goto("/service/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(customer);
  await page.getByLabel("Nomor HP").fill("081234567890");
  await page.getByLabel("Perangkat / merek").fill("Completion race device");
  await page.getByLabel("Teknisi").selectOption({ index: 1 });
  await page.getByLabel("Keluhan / kerusakan").fill("Completion race check");
  await page.getByRole("checkbox").first().check();
  await page.getByTestId("operation-submit").click();
  await expect(page).toHaveURL(/\/service(?:\?.*)?$/);
  const createdRow = await tableRow(page, "repairs", customer);
  const receipt = (await createdRow.locator("td").first().innerText()).trim();
  const repairId = idFromHref(await createdRow.getByRole("button", { name: "Cetak nota", exact: true }).getAttribute("href"));

  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < 2; index += 1) contexts.push(await browser.newContext({ ignoreHTTPSErrors: true }));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map(async (client) => {
      await login(client);
      await client.goto(`/service?search=${encodeURIComponent(customer)}`);
      await (await tableRow(client, "repairs", customer)).getByTestId("operation-detail-button").click();
      await expect(client.getByTestId("operation-detail").getByRole("button", { name: "Selesaikan service", exact: true })).toBeEnabled();
    }));
    const actionResponses = pages.map((client) => client.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/service")));
    await Promise.all(pages.map((client) => client.getByTestId("operation-detail").getByRole("button", { name: "Selesaikan service", exact: true }).click()));
    expect(await Promise.all(actionResponses.map(async (response) => (await response).status()))).toEqual([200, 200]);

    await Promise.all(pages.map((client) => expect(client.getByTestId("operation-detail").getByRole("button", { name: "Tandai sudah dibayar", exact: true })).toBeEnabled()));
    const paidResponses = pages.map((client) => client.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/service")));
    await Promise.all(pages.map((client) => client.getByTestId("operation-detail").getByRole("button", { name: "Tandai sudah dibayar", exact: true }).click()));
    expect(await Promise.all(paidResponses.map(async (response) => (await response).status()))).toEqual([200, 200]);

    const detailResponse = await pages[0].request.get(`/service/detail/${repairId}`);
    expect(detailResponse.status()).toBe(200);
    const detail = await detailResponse.json() as { data: { receipt: string; status: string; total: string } };
    expect(detail.data).toMatchObject({ receipt, status: "dibayar", total: "50000.00" });
    await pages[0].goto(`/kas-masuk?search=${encodeURIComponent(receipt)}`);
    const cashRows = pages[0].getByTestId("operation-list-cashIn").locator("tbody tr:visible");
    await expect(cashRows).toHaveCount(1);
    await expect(cashRows.first()).toContainText("service");
    await expect(cashRows.first()).toContainText("Rp 50.000");

    await page.context().clearCookies();
    await login(page, "admin", "admin-password");
    await page.goto(`/service?search=${encodeURIComponent(customer)}`);
    await (await tableRow(page, "repairs", customer)).getByRole("button", { name: /^Hapus / }).click();
    await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
    await expect(page.getByTestId("operation-list-repairs").locator("tbody tr").filter({ hasText: customer })).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("response-loss replay reuses one operation key and one persisted debt", async ({ page }) => {
  test.setTimeout(90_000);
  const customer = `E2E 9B replay ${Date.now()}`;
  await login(page);
  await page.goto("/piutang/tambah?cabang_id=1");
  await page.getByLabel("Pelanggan").fill(customer);
  await page.getByLabel("Total piutang").fill("100000");
  await page.getByLabel("Pembayaran awal / DP").fill("25000");
  const operationKey = await page.getByTestId("operation-key").inputValue();
  let committed = false;
  let intercepted = false;
  let replayRequest: { url: string; data: string; headers: Record<string, string> } | null = null;
  await page.route("**/piutang**", async (route) => {
    if (!intercepted && route.request().method() === "POST") {
      intercepted = true;
      const request = route.request();
      replayRequest = {
        url: request.url(),
        data: request.postData() ?? "",
        headers: Object.fromEntries(Object.entries(request.headers()).filter(([name]) => !["connection", "content-length", "cookie", "host"].includes(name))),
      };
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      committed = true;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.getByTestId("operation-submit").click();
  await expect.poll(() => intercepted).toBe(true);
  await expect.poll(() => committed).toBe(true);
  await page.unroute("**/piutang**");
  const captured: { url: string; data: string; headers: Record<string, string> } = replayRequest ?? { url: "", data: "", headers: {} };
  if (!replayRequest) throw new Error("server action request was not captured");
  expect(captured.data).toContain(operationKey);
  const replayResponse = await page.request.post(captured.url, { data: captured.data, headers: captured.headers });
  expect(replayResponse.status()).toBe(200);
  await page.goto("/piutang");

  const row = await tableRow(page, "receivables", customer);
  const receipt = (await row.locator("td").first().innerText()).trim();
  expect(receipt).toMatch(/^PJ-/);
  await expect(page.getByTestId("operation-list-receivables").locator("tbody tr:visible").filter({ hasText: customer })).toHaveCount(1);
  const detailResponse = page.waitForResponse((response) => response.ok() && /\/piutang\/detail\/\d+$/.test(response.url()));
  await row.getByTestId("operation-detail-button").click();
  const detail = await (await detailResponse).json() as { data: { id: number; receipt: string; total: string; paid: string; remaining: string; initialPayment: string; payments: unknown[] } };
  expect(detail.data.receipt).toBe(receipt);
  expect(detail.data.total).toBe("100000.00");
  expect(detail.data.paid).toBe("25000.00");
  expect(detail.data.remaining).toBe("75000.00");
  expect(detail.data.initialPayment).toBe("25000.00");
  expect(detail.data.payments).toHaveLength(0);
  await page.keyboard.press("Escape");
  await page.goto(`/kas-masuk?search=${encodeURIComponent(receipt)}`);
  const cashList = page.getByTestId("operation-list-cashIn");
  await expect(cashList.locator("tbody tr:visible")).toHaveCount(1);
  await expect(cashList.locator("tbody tr:visible").first()).toContainText("Rp 25.000");

  await page.goto(`/piutang?search=${encodeURIComponent(customer)}`);
  await (await tableRow(page, "receivables", customer)).getByRole("button", { name: /^Hapus / }).click();
  await page.getByTestId("confirmation-dialog").getByTestId("confirmation-confirm").click();
  await expect(page.getByTestId("operation-list-receivables").locator("tbody tr").filter({ hasText: customer })).toHaveCount(0);
});
