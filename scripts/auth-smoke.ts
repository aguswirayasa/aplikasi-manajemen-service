import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createHttpServer, request as httpRequest, type Server as HttpServer } from "node:http";
import { createServer as createHttpsServer, request as httpsRequest, type Server as HttpsServer } from "node:https";

import bcrypt from "bcryptjs";

const smokePassword = "Smoke-Päss-秘密🔐";
const smokeUsername = "smoke-admin";
const bcryptSalt = "$2b$04$C6UzMDM.H6dfI/f/IKcEe.";

type Cookie = { value: string; secure: boolean };
type CookieJar = Map<string, Cookie>;

class SmokeResponse {
  constructor(
    readonly status: number,
    readonly headers: Headers,
    private readonly body: string,
  ) {}

  async json<T>(): Promise<T> {
    return JSON.parse(this.body) as T;
  }

  async text(): Promise<string> {
    return this.body;
  }
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createHttpServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a test port"));
        return;
      }
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

function headerSetCookies(headers: Headers): string[] {
  const withSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  const values = withSetCookie.getSetCookie?.();
  if (values?.length) return values;
  const combined = headers.get("set-cookie");
  return combined ? combined.split(/,(?=[^;,]+=)/) : [];
}

function setCookies(jar: CookieJar, response: SmokeResponse): void {
  for (const value of headerSetCookies(response.headers)) {
    const separator = value.indexOf(";");
    const pair = separator >= 0 ? value.slice(0, separator) : value;
    const equals = pair.indexOf("=");
    if (equals <= 0) continue;
    const name = pair.slice(0, equals);
    const cookieValue = pair.slice(equals + 1);
    if (/\bMax-Age=0\b/i.test(value)) {
      jar.delete(name);
      continue;
    }
    jar.set(name, { value: cookieValue, secure: /\bSecure\b/i.test(value) });
  }
}

function assertSecureSessionCookie(response: SmokeResponse): void {
  const sessionCookie = headerSetCookies(response.headers).find((value) => /next-auth\.session-token/i.test(value));
  if (
    !sessionCookie ||
    !/\bSecure\b/i.test(sessionCookie) ||
    !/\bHttpOnly\b/i.test(sessionCookie) ||
    !/\bSameSite=Lax\b/i.test(sessionCookie)
  ) {
    throw new Error("Production session cookie policy is not secure");
  }
}

function rawRequest(url: string, init: { method?: string; headers?: HeadersInit; body?: BodyInit } = {}): Promise<SmokeResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const body = init.body === undefined
      ? undefined
      : typeof init.body === "string"
        ? init.body
        : init.body instanceof URLSearchParams
          ? init.body.toString()
          : String(init.body);
    const headers = new Headers(init.headers);
    if (body !== undefined && !headers.has("content-length")) headers.set("content-length", String(Buffer.byteLength(body)));
    const requestOptions = {
      hostname: parsed.hostname,
      port: Number(parsed.port),
      path: `${parsed.pathname}${parsed.search}`,
      method: init.method ?? "GET",
      headers: Object.fromEntries(headers.entries()),
      ...(parsed.protocol === "https:" ? { rejectUnauthorized: false } : {}),
    };
    const transport = parsed.protocol === "https:" ? httpsRequest : httpRequest;
    const request = transport(requestOptions, (response) => {
      const responseHeaders = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (Array.isArray(value)) {
          for (const item of value) responseHeaders.append(name, item);
        } else if (value !== undefined) {
          responseHeaders.set(name, value);
        }
      }
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve(new SmokeResponse(response.statusCode ?? 0, responseHeaders, Buffer.concat(chunks).toString("utf8"))));
    });
    request.once("error", reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

function cookieHeader(jar: CookieJar, protocol: "http:" | "https:"): string | undefined {
  const values = [...jar]
    .filter(([, cookie]) => protocol === "https:" || !cookie.secure)
    .map(([name, cookie]) => `${name}=${cookie.value}`);
  return values.length ? values.join("; ") : undefined;
}

function startTlsProxy(tlsPort: number, backendPort: number, key: Buffer, cert: Buffer): Promise<HttpsServer> {
  return new Promise((resolve, reject) => {
    const server = createHttpsServer({ key, cert }, (incoming, outgoing) => {
      const headers = { ...incoming.headers };
      headers.host = `127.0.0.1:${backendPort}`;
      headers["x-forwarded-proto"] = "https";
      headers["x-forwarded-host"] = incoming.headers.host ?? `127.0.0.1:${tlsPort}`;
      delete headers.connection;
      const forward = httpRequest(
        {
          hostname: "127.0.0.1",
          port: backendPort,
          path: incoming.url ?? "/",
          method: incoming.method,
          headers,
        },
        (response) => {
          const responseHeaders: Record<string, string | string[]> = {};
          for (const [name, value] of Object.entries(response.headers)) {
            if (value !== undefined && name !== "connection") responseHeaders[name] = value;
          }
          outgoing.writeHead(response.statusCode ?? 502, responseHeaders);
          response.pipe(outgoing);
        },
      );
      forward.once("error", () => {
        if (!outgoing.headersSent) outgoing.writeHead(502);
        outgoing.end();
      });
      incoming.pipe(forward);
    });
    server.once("error", reject);
    server.listen(tlsPort, "127.0.0.1", () => resolve(server));
  });
}

function makeCertificate(directory: string): { key: Buffer; cert: Buffer } {
  const keyPath = join(directory, "smoke-key.pem");
  const certPath = join(directory, "smoke-cert.pem");
  execFileSync(process.platform === "win32" ? "openssl.exe" : "openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-days",
    "1",
    "-subj",
    "/CN=127.0.0.1",
  ], { stdio: "ignore" });
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

async function closeServer(server: HttpServer | HttpsServer | null): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

async function main(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "j-sparepart-auth-smoke-"));
  const databasePath = join(directory, "smoke.db");
  const certificateDirectory = join(directory, "tls");
  const database = new Database(databasePath);
  let databaseClosed = false;
  let server: ChildProcess | null = null;
  let proxy: HttpsServer | null = null;

  try {
    mkdirSync(certificateDirectory);
    database.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "0_legacy", "migration.sql"), "utf8"));
    database.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "20260910000000_target_integrity", "migration.sql"), "utf8"));
    database.prepare("INSERT INTO cabang (id, nama, alamat, telepon, aktif, created_at, nama_normalized) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      1,
      "Smoke Branch",
      null,
      null,
      1,
      "2026-09-11 00:00:00",
      "smoke branch",
    );
    database.prepare("INSERT INTO user (id, username, password, nama_lengkap, role, cabang_id, aktif, created_at, auth_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      1,
      smokeUsername,
      bcrypt.hashSync(smokePassword, bcryptSalt),
      "Smoke Administrator",
      "admin",
      null,
      1,
      "2026-09-11 00:00:00",
      0,
    );
    database.close();
    databaseClosed = true;

    const backendPort = await getFreePort();
    const tlsPort = await getFreePort();
    const trustedOrigin = `https://127.0.0.1:${tlsPort}`;
    const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    server = spawn(process.execPath, [nextBin, "start", "-p", String(backendPort)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: `file:${databasePath}`,
        AUTH_SECRET: randomBytes(32).toString("base64url"),
        AUTH_ORIGIN: trustedOrigin,
        NEXTAUTH_URL: trustedOrigin,
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "ignore", "ignore"],
    });

    const certificate = makeCertificate(certificateDirectory);
    const ready = await waitForServer(`http://127.0.0.1:${backendPort}/api/auth/providers`);
    if (!ready) throw new Error("Production server did not start");
    proxy = await startTlsProxy(tlsPort, backendPort, certificate.key, certificate.cert);
    if (!(await waitForServer(`${trustedOrigin}/api/auth/providers`))) throw new Error("TLS proxy did not start");

    const request = async (
      path: string,
      jar: CookieJar,
      init: { method?: string; headers?: HeadersInit; body?: BodyInit } = {},
      protocol: "http:" | "https:" = "https:",
    ): Promise<SmokeResponse> => {
      const headers = new Headers(init.headers);
      const cookie = cookieHeader(jar, protocol);
      if (cookie) headers.set("cookie", cookie);
      const port = protocol === "https:" ? tlsPort : backendPort;
      const response = await rawRequest(`${protocol}//127.0.0.1:${port}${path}`, { ...init, headers });
      setCookies(jar, response);
      return response;
    };

    const cookies: CookieJar = new Map();
    const beforeHttpSession = await request("/api/auth/session", cookies, {}, "http:");
    const beforeHttpBody = (await beforeHttpSession.json()) as Record<string, unknown>;
    if (Object.keys(beforeHttpBody).length !== 0) throw new Error("Unexpected pre-sign-in HTTP session");

    const csrfResponse = await request("/api/auth/csrf", cookies);
    if (csrfResponse.status !== 200) throw new Error("CSRF endpoint failed");
    const csrf = (await csrfResponse.json()) as { csrfToken?: string };
    if (!csrf.csrfToken) throw new Error("CSRF token missing");

    const invalidCsrf = await request("/api/auth/callback/credentials", cookies, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", origin: trustedOrigin },
      body: new URLSearchParams({
        csrfToken: "invalid-csrf-token",
        username: smokeUsername,
        password: smokePassword,
        callbackUrl: `${trustedOrigin}/dashboard`,
        json: "true",
      }),
    });
    const invalidCsrfBody = (await invalidCsrf.json()) as { url?: string };
    if (
      invalidCsrf.status >= 500 ||
      (invalidCsrf.status < 400 && !invalidCsrfBody.url?.includes("csrf=true"))
    ) throw new Error("Invalid CSRF was not rejected");
    const afterInvalidCsrf = (await (await request("/api/auth/session", cookies)).json()) as Record<string, unknown>;
    if (Object.keys(afterInvalidCsrf).length !== 0) throw new Error("Invalid CSRF established a session");

    const foreignOrigin = await request("/api/auth/callback/credentials", cookies, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example.test" },
      body: new URLSearchParams({
        csrfToken: csrf.csrfToken,
        username: smokeUsername,
        password: smokePassword,
        callbackUrl: `${trustedOrigin}/dashboard`,
        json: "true",
      }),
    });
    if (foreignOrigin.status !== 403) throw new Error("Foreign origin was not rejected");
    const afterForeignOrigin = (await (await request("/api/auth/session", cookies)).json()) as Record<string, unknown>;
    if (Object.keys(afterForeignOrigin).length !== 0) throw new Error("Foreign origin established a session");

    const callback = await request("/api/auth/callback/credentials", cookies, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", origin: trustedOrigin },
      body: new URLSearchParams({
        csrfToken: csrf.csrfToken,
        username: smokeUsername,
        password: smokePassword,
        callbackUrl: `${trustedOrigin}/dashboard`,
        json: "true",
      }),
    });
    if (callback.status !== 200) throw new Error("Credential callback failed");
    assertSecureSessionCookie(callback);
    const callbackBody = (await callback.json()) as { error?: string; url?: string };
    if (callbackBody.error || !callbackBody.url) throw new Error("Credential sign-in failed");

    const httpSession = (await (await request("/api/auth/session", cookies, {}, "http:")).json()) as Record<string, unknown>;
    if (Object.keys(httpSession).length !== 0) throw new Error("Secure session cookie leaked over HTTP");

    const sessionResponse = await request("/api/auth/session", cookies);
    if (sessionResponse.status !== 200) throw new Error("Session endpoint failed");
    const session = (await sessionResponse.json()) as { user?: { id?: string } };
    if (session.user?.id !== "1") throw new Error("Session user mismatch");

    const dashboard = await request("/dashboard", cookies);
    if (dashboard.status !== 200) throw new Error("Protected dashboard was not available after sign-in");

    const changedDatabase = new Database(databasePath);
    changedDatabase.prepare("UPDATE user SET auth_version = auth_version + 1 WHERE id = ?").run(1);
    changedDatabase.close();
    const invalidatedDashboard = await request("/dashboard", cookies);
    if (invalidatedDashboard.status !== 307) throw new Error("Stale authVersion was not rejected on the next protected request");

    const signOutCsrfResponse = await request("/api/auth/csrf", cookies);
    const signOutCsrf = (await signOutCsrfResponse.json()) as { csrfToken?: string };
    if (!signOutCsrf.csrfToken) throw new Error("Sign-out CSRF token missing");
    const invalidSignOut = await request("/api/auth/signout", cookies, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", origin: trustedOrigin },
      body: new URLSearchParams({ csrfToken: "invalid-csrf-token", callbackUrl: `${trustedOrigin}/login`, json: "true" }),
    });
    const invalidSignOutBody = (await invalidSignOut.json()) as { url?: string };
    if (
      invalidSignOut.status >= 500 ||
      (invalidSignOut.status < 400 && !invalidSignOutBody.url?.includes("csrf=true"))
    ) throw new Error("Invalid sign-out CSRF was not rejected");

    const signOut = await request("/api/auth/signout", cookies, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", origin: trustedOrigin },
      body: new URLSearchParams({ csrfToken: signOutCsrf.csrfToken, callbackUrl: `${trustedOrigin}/login`, json: "true" }),
    });
    if (signOut.status !== 200) throw new Error("POST sign-out failed");

    const emptySessionResponse = await request("/api/auth/session", cookies);
    const emptySession = (await emptySessionResponse.json()) as Record<string, unknown>;
    if (Object.keys(emptySession).length !== 0) throw new Error("Sign-out did not clear the session");

    const legacyLogout = await request("/logout", cookies);
    if (legacyLogout.status !== 405) throw new Error("Legacy GET logout was not method-protected");
    if (/\bPOST\b/i.test(legacyLogout.headers.get("allow") ?? "")) throw new Error("Legacy logout advertised an unavailable POST handler");

    process.stdout.write("auth HTTPS smoke: Secure cookie jar, CSRF/origin rejection, sign-in/session, authVersion invalidation, POST sign-out, and GET /logout safety passed\n");
  } finally {
    await closeServer(proxy);
    if (server && !server.killed) {
      server.kill();
      await new Promise<void>((resolve) => {
        if (server?.exitCode !== null) {
          resolve();
          return;
        }
        server?.once("exit", () => resolve());
        setTimeout(resolve, 3_000);
      });
    }
    if (!databaseClosed) database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

async function waitForServer(url: string): Promise<boolean> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await rawRequest(url);
      if (response.status < 500) return true;
    } catch {
      // The production process or local TLS proxy is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

main().catch((error) => {
  if (process.env.AUTH_SMOKE_DEBUG === "1") process.stderr.write(error instanceof Error ? `${error.message}\n` : "unknown error\n");
  process.stderr.write("auth HTTPS smoke failed\n");
  process.exitCode = 1;
});
