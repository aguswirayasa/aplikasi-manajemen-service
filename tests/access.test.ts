import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";

const { getServerSessionMock, findUserMock } = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  findUserMock: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("../lib/server/db", () => ({
  prisma: { user: { findUnique: findUserMock } },
}));

import {
  AccessDeniedError,
  AuthenticationError,
  NotFoundError,
  assertObjectBranch,
  isRole,
  readScope,
  requireActor,
  requireRole,
  type Actor,
  type AuthUserRecord,
  writeBranch,
} from "../server/access";

const admin: Actor = { id: 1, role: "admin", branchId: null };
const cashier: Actor = { id: 2, role: "teknisi", branchId: 1 };
const technician: Actor = { id: 3, role: "teknisi", branchId: 2 };

function sessionFor(id: number, authVersion: number): Session {
  return {
    expires: "2099-01-01T00:00:00.000Z",
    user: { id: String(id), authVersion },
  };
}

function userRecord(overrides: Partial<AuthUserRecord> = {}): AuthUserRecord {
  return {
    id: 2,
    username: "cashier",
    password: "synthetic-not-used",
    namaLengkap: "Cashier",
    role: "teknisi",
    cabangId: 1,
    aktif: true,
    authVersion: 4,
    ...overrides,
  };
}

beforeEach(() => {
  process.env.AUTH_SECRET = "a".repeat(32);
  process.env.NEXTAUTH_URL = "http://service.test";
  delete process.env.AUTH_ORIGIN;
  getServerSessionMock.mockReset();
  findUserMock.mockReset();
  getServerSessionMock.mockResolvedValue(sessionFor(2, 4));
  findUserMock.mockResolvedValue(userRecord());
});

describe("branch scopes", () => {
  it("allows an admin aggregate read and selected branch read", () => {
    expect(readScope(admin)).toEqual({ branchId: null });
    expect(readScope(admin, 2)).toEqual({ branchId: 2 });
    expect(() => readScope(admin, null as never)).toThrow(AccessDeniedError);
  });

  it("fixes non-admin reads to their assigned branch", () => {
    expect(readScope(cashier)).toEqual({ branchId: 1 });
    expect(readScope(cashier, 1)).toEqual({ branchId: 1 });
    expect(() => readScope(cashier, 2)).toThrow(AccessDeniedError);
    expect(() => readScope({ ...technician, branchId: null })).toThrow(AccessDeniedError);
  });

  it("requires an explicit branch for admin writes", () => {
    expect(writeBranch(admin, 2)).toBe(2);
    expect(() => writeBranch(admin)).toThrow(AccessDeniedError);
    expect(() => writeBranch(admin, null as never)).toThrow(AccessDeniedError);
  });

  it("prevents non-admin writes outside their assigned branch", () => {
    expect(writeBranch(cashier)).toBe(1);
    expect(writeBranch(cashier, 1)).toBe(1);
    expect(() => writeBranch(cashier, 2)).toThrow(AccessDeniedError);
    expect(() => writeBranch({ ...cashier, branchId: null }, 1)).toThrow(AccessDeniedError);
  });

  it("returns 404 for foreign-branch object IDs", () => {
    expect(() => assertObjectBranch(cashier, 2)).toThrow(NotFoundError);
    expect(() => assertObjectBranch(cashier, 2)).toThrow(/not found/i);
    expect(() => assertObjectBranch(cashier, 1)).not.toThrow();
    expect(() => assertObjectBranch(admin, 2)).not.toThrow();
  });

  it("enforces the supplied role matrix", () => {
    expect(() => requireRole(admin, ["admin"])).not.toThrow();
    expect(() => requireRole(cashier, ["admin"])).toThrow(AccessDeniedError);
    expect(() => requireRole(technician, ["teknisi"])).not.toThrow();
  });

  it("only knows the admin and teknisi roles", () => {
    expect(isRole("admin")).toBe(true);
    expect(isRole("teknisi")).toBe(true);
    expect(isRole("kasir")).toBe(false);
  });
});

describe("fresh actor reads", () => {
  it("exposes a production boundary with no injectable options", () => {
    expect(requireActor).toHaveLength(0);
  });

  it("re-reads current role and branch rather than trusting stale JWT claims", async () => {
    findUserMock.mockResolvedValue(userRecord({ role: "teknisi", cabangId: 3 }));
    const actor = await requireActor();

    expect(actor).toEqual({ id: 2, role: "teknisi", branchId: 3 });
  });

  it("rejects an anonymous session with 401", async () => {
    getServerSessionMock.mockResolvedValue(null);
    await expect(requireActor()).rejects.toBeInstanceOf(AuthenticationError);
  });

  it.each([
    ["authVersion mismatch", { authVersion: 5 }],
    ["inactive user", { aktif: false }],
    ["malformed role", { role: "owner" }],
    ["missing non-admin branch", { cabangId: null }],
  ])("rejects %s as an authentication failure", async (_label, changes) => {
    findUserMock.mockResolvedValue(userRecord(changes));
    await expect(requireActor()).rejects.toMatchObject({ status: 401 });
  });

  it("rejects malformed session IDs without querying a forged user", async () => {
    let queried = false;
    getServerSessionMock.mockResolvedValue(sessionFor(Number.NaN, 4));
    findUserMock.mockImplementation(async () => {
      queried = true;
      return userRecord();
    });
    await expect(requireActor()).rejects.toMatchObject({ status: 401 });
    expect(queried).toBe(false);
  });

  it("preserves current-user database failures for the framework error path", async () => {
    findUserMock.mockRejectedValue(new Error("database unavailable"));
    await expect(requireActor()).rejects.toThrow("database unavailable");
    await expect(requireActor()).rejects.not.toBeInstanceOf(AuthenticationError);
  });
});
