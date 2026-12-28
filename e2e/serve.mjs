import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import next from "next";
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const backendPort = 3210;
const tlsPort = 3211;
const expectedDormantLineCount = 100_000;

function getCertificate(directory) {
  const keyPath = join(directory, "e2e-key.pem");
  const certPath = join(directory, "e2e-cert.pem");
  execFileSync("openssl.exe", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", certPath, "-days", "2", "-subj", "/CN=127.0.0.1"], { stdio: "ignore" });
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

function closeServer(server) {
  if (!server || !server.listening) return Promise.resolve();
  server.closeAllConnections?.();
  server.closeIdleConnections?.();
  return new Promise((resolve) => server.close(() => resolve()));
}

function waitForExit(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => child.once("exit", resolve));
}

async function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    try {
      await execFileAsync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
    } catch {
      // The child may have exited between the liveness check and taskkill.
    }
  } else {
    child.kill("SIGTERM");
  }
  await waitForExit(child);
}

async function waitForHealth() {
  const healthUrl = "http://127.0.0.1:" + backendPort + "/health";
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(healthUrl);
      const body = await response.json().catch(() => null);
      if (response.status === 200 && body?.status === "ok") return;
    } catch { /* server is still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Production health check did not become ready");
}

function countDormantLines(filename, saleId) {
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT COUNT(*) AS count FROM penjualan_item WHERE penjualan_id = ?").get(saleId);
    return Number(row?.count ?? 0);
  } finally {
    db.close();
  }
}

function startProduction(databasePath) {
  return spawn(process.execPath, [fileURLToPath(import.meta.url), "--production-child"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: "file:" + databasePath,
      AUTH_SECRET: "e".repeat(32),
      AUTH_ORIGIN: "https://127.0.0.1:" + tlsPort,
      NEXTAUTH_URL: "https://127.0.0.1:" + tlsPort,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
}

async function stopProductionCleanly(child) {
  if (!child || !child.pid) throw new Error("Production server process is missing");
  if (child.exitCode !== null || child.signalCode !== null) throw new Error("Production server exited before the clean stop request");
  if (!child.connected) throw new Error("Production server control channel is unavailable");
  const stopped = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
  await new Promise((resolve, reject) => child.send("shutdown", (error) => error ? reject(new Error("Production server rejected the clean stop request")) : resolve()));
  const timeoutMarker = Symbol("timeout");
  const timeout = new Promise((resolve) => setTimeout(() => resolve(timeoutMarker), 10000));
  const result = await Promise.race([stopped, timeout]);
  if (result === timeoutMarker) throw new Error("Production server did not stop cleanly");
  if (result.code !== 0 || result.signal !== null) throw new Error("Production server exited unexpectedly during the clean stop");
}

async function runProductionChild() {
  const app = next({ dev: false, dir: process.cwd(), hostname: "127.0.0.1", port: backendPort });
  await app.prepare();
  const handler = app.getRequestHandler();
  const server = createHttpServer((request, response) => handler(request, response));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(backendPort, "127.0.0.1", resolve);
  });
  process.once("message", (message) => {
    if (message !== "shutdown") return;
    server.closeIdleConnections?.();
    server.close(async (error) => {
      try {
        await app.close();
        process.disconnect?.();
        process.exit(error ? 1 : 0);
      } catch {
        process.exit(1);
      }
    });
  });
}

async function runRestoreCli(sourcePath, backupPath, targetPath) {
  const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const restoreScript = join(process.cwd(), "scripts", "restore-check.ts");
  let stdout = "";
  try {
    const result = await execFileAsync(process.execPath, [
      tsxCli,
      restoreScript,
      "--source",
      sourcePath,
      "--backup",
      backupPath,
      "--target",
      targetPath,
    ], { cwd: process.cwd(), env: { ...process.env }, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    stdout = result.stdout;
  } catch {
    throw new Error("Restore check failed before startup");
  }
  try {
    const result = JSON.parse(stdout);
    if (
      result?.status !== "ok"
      || typeof result.elapsedMs !== "number"
      || typeof result.sourceChecksum !== "string"
      || typeof result.backupChecksum !== "string"
      || result.backupChecksum !== result.targetChecksum
      || typeof result.dataDigest !== "string"
      || typeof result.tables?.penjualan_item !== "number"
    ) throw new Error("Restore check result is incomplete");
    return result;
  } catch {
    throw new Error("Restore check did not produce a successful result");
  }
}

function startProxy(tls, onDone, metadata) {
  return createHttpsServer(tls, (incoming, outgoing) => {
    if (incoming.url === "/__e2e-ready") {
      outgoing.writeHead(204);
      outgoing.end();
      return;
    }
    if (incoming.url === "/__e2e-done") {
      outgoing.writeHead(204);
      outgoing.end();
      setImmediate(onDone);
      return;
    }
    const headers = { ...incoming.headers, host: `127.0.0.1:${backendPort}`, "x-forwarded-proto": "https", "x-forwarded-host": incoming.headers.host ?? `127.0.0.1:${tlsPort}` };
    delete headers.connection;
    const forward = httpRequest({ hostname: "127.0.0.1", port: backendPort, path: incoming.url ?? "/", method: incoming.method, headers }, (response) => {
      const responseHeaders = {};
      for (const [name, value] of Object.entries(response.headers)) if (value !== undefined && name !== "connection") responseHeaders[name] = value;
      if (incoming.url?.split("?")[0] === "/health" && metadata?.restoredLineCount !== undefined) {
        responseHeaders["x-e2e-restore-line-count"] = String(metadata.restoredLineCount);
      }
      outgoing.writeHead(response.statusCode ?? 502, responseHeaders);
      response.pipe(outgoing);
    });
    forward.once("error", () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end(); });
    incoming.pipe(forward);
  });
}

function seedFixture(db) {
  const normalize = (value) => value.trim().toLocaleLowerCase("en-US");
  const insertBranch = db.prepare("INSERT INTO cabang (nama, alamat, telepon, aktif, nama_normalized) VALUES (?, ?, ?, 1, ?)");
  insertBranch.run("Cabang Utama", "Jl. Samudra 1", "0811000001", normalize("Cabang Utama"));
  insertBranch.run("Cabang Selatan", "Jl. Samudra 2", "0811000002", normalize("Cabang Selatan"));

  const hash = bcrypt.hashSync("admin-password", 10);
  const cashierHash = bcrypt.hashSync("cashier-password", 10);
  const technicianHash = bcrypt.hashSync("technician-password", 10);
  const foreignHash = bcrypt.hashSync("foreign-password", 10);
  const insertUser = db.prepare("INSERT INTO user (username, password, nama_lengkap, role, cabang_id, aktif, auth_version) VALUES (?, ?, ?, ?, ?, 1, 0)");
  insertUser.run("admin", hash, "Admin Demo", "admin", null);
  insertUser.run("cashier", cashierHash, "Pemilik Demo", "admin", null); // the owner records sales and cash
  insertUser.run("technician", technicianHash, "Teknisi Demo", "teknisi", 1);
  insertUser.run("foreign", foreignHash, "Teknisi Selatan", "teknisi", 2);

  const insertCustomer = db.prepare("INSERT INTO pelanggan (nama, no_hp, alamat, cabang_id) VALUES (?, ?, ?, ?)");
  for (let index = 1; index <= 11; index += 1) insertCustomer.run(`Pelanggan ${index}`, `081200000${String(index).padStart(2, "0")}`, `Alamat pelanggan ${index}`, 1);
  insertCustomer.run("Pelanggan Selatan", "0822000000", "Alamat selatan", 2);

  const insertSparepart = db.prepare("INSERT INTO sparepart (kode, nama, harga_beli, harga_jual, stok, cabang_id, kode_normalized) VALUES (?, ?, ?, ?, ?, ?, ?)");
  insertSparepart.run("LCD-A51", "LCD Samsung A51", 9800000, 15000000, 8, 1, normalize("LCD-A51"));
  insertSparepart.run("BAT-A51", "Baterai Samsung A51", 4500000, 8500000, 3, 1, normalize("BAT-A51"));
  insertSparepart.run("FOREIGN-1", "Part Cabang Selatan", 1000000, 2000000, 2, 2, normalize("FOREIGN-1"));

  const insertJasa = db.prepare("INSERT INTO jasa_service (nama, harga) VALUES (?, ?)");
  insertJasa.run("Ganti LCD", 5000000);
  insertJasa.run("Ganti baterai", 3500000);

  const insertWallet = db.prepare("INSERT INTO wallet (nama, stok_saldo, biaya_admin_default, cabang_id, nama_normalized) VALUES (?, ?, ?, ?, ?)");
  insertWallet.run("DANA", 50000000, 200000, 1, normalize("DANA"));
  insertWallet.run("OVO Selatan", 30000000, 250000, 2, normalize("OVO Selatan"));

  const now = new Date().toISOString();
  const sale = db.prepare("INSERT INTO penjualan (no_nota, tanggal, pelanggan, total, diskon, laba, status_pembayaran, dibayar, sisa, cabang_id, user_id, status, initial_payment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "PJ-E2E-BASE", now, "Pelanggan Laporan", 15000000, 0, 5200000, "lunas", 15000000, 0, 1, 2, "selesai", 15000000,
  );
  db.prepare("INSERT INTO penjualan_item (penjualan_id, sparepart_id, jumlah, harga_beli, harga_jual, subtotal, laba) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    Number(sale.lastInsertRowid), 1, 1, 9800000, 15000000, 15000000, 5200000,
  );
  const baselinePenjualanItemCount = Number(db.prepare("SELECT COUNT(*) AS count FROM penjualan_item").get().count);
  const service = db.prepare("INSERT INTO service (no_nota, tanggal, pelanggan, no_hp, merk_hp, kerusakan, total_jasa, total_sparepart, laba_jasa, laba_sparepart, total, cabang_id, user_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "SV-E2E-BASE", now, "Service Laporan", "08123456789", "Samsung A51", "Layar rusak", 5000000, 8500000, 5000000, 4000000, 13500000, 1, 2, "proses",
  );
  db.prepare("INSERT INTO service_sparepart (service_id, sparepart_id, jumlah, harga_beli, harga_jual, subtotal, laba) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    Number(service.lastInsertRowid), 2, 1, 4500000, 8500000, 8500000, 4000000,
  );
  db.prepare("INSERT INTO service_jasa (service_id, jasa_id, harga) VALUES (?, ?, ?)").run(Number(service.lastInsertRowid), 1, 5000000);
  const topUp = db.prepare("INSERT INTO top_up (no_nota, tanggal, pelanggan, wallet_id, nominal, biaya_admin, total_bayar, user_id, cabang_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "TU-E2E-BASE", now, "Top Up Laporan", 1, 10000000, 400000, 10400000, 2, 1,
  );
  db.prepare("INSERT INTO kas_masuk (tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id, origin, sale_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    now, "penjualan", Number(sale.lastInsertRowid), 15000000, "PJ-E2E-BASE", 1, 2, "sale", Number(sale.lastInsertRowid),
  );
  db.prepare("INSERT INTO kas_masuk (tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id, origin, top_up_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    now, "topup", Number(topUp.lastInsertRowid), 10400000, "TU-E2E-BASE", 1, 2, "topup", Number(topUp.lastInsertRowid),
  );

  const oldDate = "2020-01-01T00:00:00.000Z";
  const dormantSale = db.prepare("INSERT INTO penjualan (no_nota, tanggal, pelanggan, total, diskon, laba, status_pembayaran, dibayar, sisa, cabang_id, user_id, status, initial_payment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "PJ-E2E-DORMANT-100K", oldDate, "Dormant 100K", 850000000000, 0, 400000000000, "lunas", 850000000000, 0, 1, 2, "selesai", 850000000000,
  );
  const insertDormantItem = db.prepare("INSERT INTO penjualan_item (penjualan_id, sparepart_id, jumlah, harga_beli, harga_jual, subtotal, laba) VALUES (?, ?, ?, ?, ?, ?, ?)");
  db.transaction(() => {
    for (let index = 0; index < expectedDormantLineCount; index += 1) {
      insertDormantItem.run(Number(dormantSale.lastInsertRowid), 2, 1, 4500000, 8500000, 8500000, 4000000);
    }
  })();
  const dormantLineCount = Number(db.prepare("SELECT COUNT(*) AS count FROM penjualan_item WHERE penjualan_id = ?").get(Number(dormantSale.lastInsertRowid)).count);
  if (dormantLineCount !== expectedDormantLineCount) {
    throw new Error("Dormant fixture line count is not exact");
  }
  const seedPagingRows = db.transaction(() => {
    const insertPagingUser = db.prepare("INSERT INTO user (username, password, nama_lengkap, role, cabang_id, aktif, auth_version) VALUES (?, ?, ?, 'teknisi', 1, 1, 0)");
    for (let index = 1; index <= 7; index += 1) insertPagingUser.run(`paging-user-${index}`, cashierHash, `Paging User ${index}`);

    const insertPagingPart = db.prepare("INSERT INTO sparepart (kode, nama, harga_beli, harga_jual, stok, cabang_id, kode_normalized) VALUES (?, ?, 0, 0, 0, 1, ?)");
    for (let index = 1; index <= 8; index += 1) insertPagingPart.run(`PAGE-PART-${index}`, `Paging Part ${index}`, normalize(`PAGE-PART-${index}`));

    const insertPagingJasa = db.prepare("INSERT INTO jasa_service (nama, harga) VALUES (?, 0)");
    for (let index = 1; index <= 9; index += 1) insertPagingJasa.run(`Paging Jasa ${index}`);

    const insertPagingWallet = db.prepare("INSERT INTO wallet (nama, stok_saldo, biaya_admin_default, cabang_id, nama_normalized) VALUES (?, 0, 0, 1, ?)");
    for (let index = 1; index <= 9; index += 1) insertPagingWallet.run(`Paging Wallet ${index}`, normalize(`Paging Wallet ${index}`));

    const insertPagingSale = db.prepare("INSERT INTO penjualan (no_nota, tanggal, pelanggan, total, diskon, laba, status_pembayaran, dibayar, sisa, cabang_id, user_id, status, initial_payment) VALUES (?, ?, ?, 100, 0, 0, 'kasbon', 0, 100, 1, 2, 'selesai', 0)");
    const insertPagingService = db.prepare("INSERT INTO service (no_nota, tanggal, pelanggan, no_hp, merk_hp, kerusakan, total_jasa, total_sparepart, laba_jasa, laba_sparepart, total, cabang_id, user_id, status) VALUES (?, ?, ?, '', 'Paging device', 'Paging problem', 0, 0, 0, 0, 0, 1, 2, 'proses')");
    const insertPagingTopUp = db.prepare("INSERT INTO top_up (no_nota, tanggal, pelanggan, wallet_id, nominal, biaya_admin, total_bayar, user_id, cabang_id) VALUES (?, ?, ?, 1, 0, 0, 0, 2, 1)");
    const insertPagingReturn = db.prepare("INSERT INTO retur (no_retur, tanggal, tipe, referensi_id, referensi_tipe, sparepart_id, jumlah, nominal, keterangan, cabang_id, user_id) VALUES (?, ?, 'supplier', NULL, NULL, 1, 1, 0, ?, 1, 2)");
    for (let index = 1; index <= 10; index += 1) {
      const suffix = String(index).padStart(2, "0");
      insertPagingSale.run(`PJ-PAGE-${suffix}`, oldDate, `Paging Debt ${suffix}`);
      insertPagingService.run(`SV-PAGE-${suffix}`, oldDate, `Paging Service ${suffix}`);
      insertPagingTopUp.run(`TU-PAGE-${suffix}`, oldDate, `Paging Topup ${suffix}`);
      insertPagingReturn.run(`RT-PAGE-${suffix}`, oldDate, `Paging Return ${suffix}`);
    }

    const insertPagingCashIn = db.prepare("INSERT INTO kas_masuk (tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id, origin) VALUES (?, 'manual', NULL, 1, ?, 1, 2, 'manual')");
    const insertPagingCashOut = db.prepare("INSERT INTO kas_keluar (tanggal, keperluan, nominal, keterangan, cabang_id, user_id, origin) VALUES (?, 'manual', 1, ?, 1, 2, 'manual')");
    for (let index = 1; index <= 10; index += 1) {
      insertPagingCashIn.run(oldDate, `Paging Cash In ${index}`);
      insertPagingCashOut.run(oldDate, `Paging Cash Out ${index}`);
    }
  });
  seedPagingRows();
  return { baselinePenjualanItemCount, dormantSaleId: Number(dormantSale.lastInsertRowid) };
}

async function main() {
  const tempDir = mkdtempSync(join(tmpdir(), "j-sparepart-e2e-"));
  const certDir = join(tempDir, "tls");
  const fixturePath = join(tempDir, "e2e-fixture.db");
  const backupPath = join(tempDir, "e2e-backup.db");
  const restoredPath = join(tempDir, "e2e-restored.db");
  mkdirSync(certDir);

  const migrations = readdirSync(join(process.cwd(), "prisma", "migrations"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const db = new Database(fixturePath);
  let fixtureMeta;
  try {
    for (const migration of migrations) db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", migration, "migration.sql"), "utf8"));
    fixtureMeta = seedFixture(db);
  } finally {
    db.close();
  }

  let child = null;
  let proxy = null;
  let shutdownPromise = null;
  let shutdownCode = 0;
  let stage = "restore";
  const cleanup = async (code = 0) => {
    shutdownCode = Math.max(shutdownCode, code);
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      await killProcessTree(child);
      try {
        await rm(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        console.error("E2E_RESTORE_CLEANUP_FAILED");
        shutdownCode = Math.max(shutdownCode, 1);
      }
      await closeServer(proxy);
      proxy = null;
    })();
    return shutdownPromise;
  };
  const stop = () => { void cleanup(0).finally(() => process.exit(shutdownCode)); };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.once("SIGBREAK", stop);
  process.once("exit", () => {
    if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* synchronous exit cleanup */ }
  });

  try {
    const sourceLineCount = countDormantLines(fixturePath, fixtureMeta.dormantSaleId);
    const expectedTotalLineCount = fixtureMeta.baselinePenjualanItemCount + expectedDormantLineCount;
    if (sourceLineCount !== expectedDormantLineCount) throw new Error("Source dormant fixture line count is not exact");
    const restoreResult = await runRestoreCli(fixturePath, backupPath, restoredPath);
    if (Number(restoreResult.tables.penjualan_item) !== expectedTotalLineCount) throw new Error("Restored transaction-line total is not exact");
    const restoredLineCount = countDormantLines(restoredPath, fixtureMeta.dormantSaleId);
    if (restoredLineCount !== expectedDormantLineCount) throw new Error("Restored dormant fixture line count is not exact");
    console.log("E2E_RESTORE_FIXTURE_LINE_COUNT=" + String(restoredLineCount));
    console.log("E2E_RESTORE_INTEGRITY=ok");
    console.log("E2E_RESTORE_LOGICAL_DIGEST=match");
    console.log("E2E_RESTORE_CHECKSUM=match");
    console.log("E2E_RESTORE_ELAPSED_MS=" + String(restoreResult.elapsedMs));
    stage = "first-start";
    child = startProduction(restoredPath);
    await waitForHealth();
    console.log("E2E_RESTORE_FIRST_HEALTH=ok");
    stage = "first-stop";
    await stopProductionCleanly(child);
    console.log("E2E_RESTORE_FIRST_STOP=clean");
    child = null;
    stage = "second-start";
    const restartStartedAt = Date.now();
    child = startProduction(restoredPath);
    await waitForHealth();
    console.log("E2E_RESTORE_RESTART_ELAPSED_MS=" + String(Date.now() - restartStartedAt));
    console.log("E2E_RESTORE_SECOND_HEALTH=ok");
    stage = "proxy";
    proxy = startProxy(getCertificate(certDir), stop, { restoredLineCount });
    await new Promise((resolve, reject) => { proxy.once("error", reject); proxy.listen(tlsPort, "127.0.0.1", () => resolve()); });
    await new Promise((resolve) => child.once("exit", (code) => { if (!shutdownPromise) shutdownCode = code ?? 1; resolve(); }));
  } catch (error) {
    console.error("E2E_RESTORE_REHEARSAL_FAILED_STAGE=" + stage);
    console.error("E2E_RESTORE_REHEARSAL_FAILURE=" + (error instanceof Error ? error.message : "unknown"));
    shutdownCode = 1;
  } finally {
    await cleanup(shutdownCode);
  }
  if (shutdownCode !== 0) process.exitCode = shutdownCode;
}

if (process.argv.includes("--production-child")) {
  void runProductionChild().catch(() => { process.exitCode = 1; });
} else {
  void main();
}
