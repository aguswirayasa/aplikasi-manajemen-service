import { describe, expect, it, vi } from "vitest";

const { nextAuthHandlerMock, validateAuthEnvironmentMock } = vi.hoisted(() => ({
  nextAuthHandlerMock: vi.fn(),
  validateAuthEnvironmentMock: vi.fn(),
}));

vi.mock("next-auth", () => ({ default: vi.fn(() => nextAuthHandlerMock) }));
vi.mock("../auth", () => ({
  authOptions: {},
  validateAuthEnvironment: validateAuthEnvironmentMock,
}));

import { POST } from "../app/api/auth/[...nextauth]/route";

describe("NextAuth route origin boundary", () => {
  it("rejects a foreign browser origin before NextAuth handles a state-changing request", async () => {
    validateAuthEnvironmentMock.mockReturnValue({
      secret: "a".repeat(32),
      origin: new URL("https://service.test"),
    });
    nextAuthHandlerMock.mockResolvedValue(new Response("handled", { status: 200 }));

    const response = await POST(
      new Request("https://service.test/api/auth/callback/credentials", {
        method: "POST",
        headers: { origin: "https://evil.example.test" },
      }),
      { params: Promise.resolve({ nextauth: ["callback", "credentials"] }) },
    );

    expect(response.status).toBe(403);
    expect(nextAuthHandlerMock).not.toHaveBeenCalled();
  });

  it("passes a canonical same-origin request to the v4 handler", async () => {
    validateAuthEnvironmentMock.mockReturnValue({
      secret: "a".repeat(32),
      origin: new URL("https://service.test"),
    });
    nextAuthHandlerMock.mockResolvedValue(new Response("handled", { status: 200 }));

    const response = await POST(
      new Request("https://service.test/api/auth/callback/credentials", {
        method: "POST",
        headers: { origin: "https://service.test" },
      }),
      { params: Promise.resolve({ nextauth: ["callback", "credentials"] }) },
    );

    expect(response.status).toBe(200);
    expect(nextAuthHandlerMock).toHaveBeenCalledTimes(1);
  });
});
