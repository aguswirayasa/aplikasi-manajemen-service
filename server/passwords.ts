import { pbkdf2, scrypt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

const MAX_PASSWORD_BYTES = 4_096;
const MAX_PBKDF2_ITERATIONS = 1_000_000;
const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const MAX_SCRYPT_N = 262_144;
const MAX_SCRYPT_R = 32;
const MAX_SCRYPT_P = 16;
const MAX_SCRYPT_MEMORY = 64 * 1024 * 1024;
const MAX_SCRYPT_WORK = 1_000_000;
const MAX_BCRYPT_COST = 14;
const MAX_BCRYPT_PASSWORD_BYTES = 72;

/** Hash new application passwords; legacy hashes remain verifiable in place. */
export async function hashPassword(password: string): Promise<string> {
  if (
    typeof password !== "string" ||
    password.trim().length === 0 ||
    Buffer.byteLength(password, "utf8") > MAX_BCRYPT_PASSWORD_BYTES
  ) {
    throw new Error("Password is invalid");
  }
  return bcrypt.hash(password, 12);
}

function decodeHash(value: string): Buffer | null {
  if (/^[0-9a-f]+$/i.test(value) && value.length % 2 === 0) {
    const decoded = Buffer.from(value, "hex");
    return decoded.toString("hex").toLowerCase() === value.toLowerCase() ? decoded : null;
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const normalized = value.replace(/=+$/, "");
  const decoded = Buffer.from(value, "base64");
  if (!decoded.length || decoded.toString("base64").replace(/=+$/, "") !== normalized) return null;
  return decoded;
}

function equalBytes(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && timingSafeEqual(left, right);
}

function verifyPbkdf2(password: string, storedHash: string): Promise<boolean> {
  const match = /^pbkdf2:([a-z0-9-]+)(?::([0-9]+))?\$([^$]{1,128})\$([^$]{1,256})$/i.exec(storedHash);
  if (!match || match[1].toLowerCase() !== "sha256") return Promise.resolve(false);

  const iterations = match[2] ? Number(match[2]) : DEFAULT_PBKDF2_ITERATIONS;
  const expected = decodeHash(match[4]);
  if (
    !expected ||
    expected.length !== 32 ||
    !Number.isSafeInteger(iterations) ||
    iterations < 1 ||
    iterations > MAX_PBKDF2_ITERATIONS
  ) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    pbkdf2(password, match[3], iterations, expected.length, "sha256", (error, derived) => {
      resolve(!error && equalBytes(expected, derived));
    });
  });
}

function verifyScrypt(password: string, storedHash: string): Promise<boolean> {
  const match = /^scrypt:([0-9]+):([0-9]+):([0-9]+)\$([^$]{1,128})\$([^$]{1,256})$/i.exec(storedHash);
  if (!match) return Promise.resolve(false);

  const n = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);
  const expected = decodeHash(match[5]);
  const memory = 128 * n * r;
  const work = n * r * p;
  if (
    !expected ||
    (expected.length !== 32 && expected.length !== 64) ||
    !Number.isSafeInteger(n) ||
    !Number.isSafeInteger(r) ||
    !Number.isSafeInteger(p) ||
    n < 2 ||
    (n & (n - 1)) !== 0 ||
    n > MAX_SCRYPT_N ||
    r < 1 ||
    r > MAX_SCRYPT_R ||
    p < 1 ||
    p > MAX_SCRYPT_P ||
    memory > MAX_SCRYPT_MEMORY ||
    !Number.isSafeInteger(work) ||
    work > MAX_SCRYPT_WORK
  ) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    scrypt(password, match[4], expected.length, { N: n, r, p, maxmem: MAX_SCRYPT_MEMORY }, (error, derived) => {
      resolve(!error && equalBytes(expected, derived));
    });
  });
}

async function verifyBcrypt(password: string, storedHash: string): Promise<boolean> {
  const match = /^\$(2[aby])\$([0-9]{2})\$[./A-Za-z0-9]{53}$/.exec(storedHash);
  const cost = match ? Number(match[2]) : 0;
  if (!match || cost < 4 || cost > MAX_BCRYPT_COST) return false;

  try {
    return await bcrypt.compare(password, storedHash);
  } catch {
    return false;
  }
}

/** Verify the legacy formats without exposing hash values or password data. */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (
    typeof password !== "string" ||
    typeof storedHash !== "string" ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    return false;
  }

  try {
    if (storedHash.startsWith("pbkdf2:")) return await verifyPbkdf2(password, storedHash);
    if (storedHash.startsWith("scrypt:")) return await verifyScrypt(password, storedHash);
    if (storedHash.startsWith("$2")) return await verifyBcrypt(password, storedHash);
  } catch {
    return false;
  }
  return false;
}
