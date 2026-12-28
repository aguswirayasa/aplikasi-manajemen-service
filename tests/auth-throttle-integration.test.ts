import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUserMock, verifyPasswordMock } = vi.hoisted(() => ({
  findUserMock: vi.fn(),
  verifyPasswordMock: vi.fn(),
}));

vi.mock("../lib/server/db", () => ({
  prisma: { user: { findUnique: findUserMock } },
}));
vi.mock("../server/passwords", () => ({ verifyPassword: verifyPasswordMock }));

import { authOptions, type AuthUserRecord } from "../auth";

const user: AuthUserRecord = {
  id: 81,
  username: "throttle-boundary-user",
  password: "synthetic-not-used",
  namaLengkap: "Throttle Boundary",
  role: "admin",
  cabangId: null,
  aktif: true,
  authVersion: 0,
};

describe("Credentials provider login boundary", () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = "a".repeat(32);
    process.env.NEXTAUTH_URL = "http://service.test";
    delete process.env.AUTH_ORIGIN;
    delete process.env.TRUST_PROXY_HEADERS;
    findUserMock.mockReset();
    verifyPasswordMock.mockReset();
    findUserMock.mockResolvedValue(user);
    verifyPasswordMock.mockResolvedValue(false);
  });

  it("throttles repeated account failures before invoking password verification again", async () => {
    const provider = authOptions.providers[0] as typeof authOptions.providers[0] & {
      options?: { authorize?: (credentials: Record<string, string>, request: never) => Promise<unknown> };
    };
    const authorize = provider.options?.authorize;
    if (!authorize) throw new Error("Credentials provider authorize callback is missing");
    const request = { headers: { "x-forwarded-for": "198.51.100.50" } } as never;
    const credentials = { username: user.username, password: "not-the-password" };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await authorize(credentials, request)).toBeNull();
    }
    expect(verifyPasswordMock).toHaveBeenCalledTimes(5);

    expect(await authorize(credentials, request)).toBeNull();
    expect(verifyPasswordMock).toHaveBeenCalledTimes(5);
  });
});
