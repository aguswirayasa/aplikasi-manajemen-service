import { describe, expect, it, vi } from "vitest";

const { redirectMock, requireActorMock, MockAuthenticationError } = vi.hoisted(() => {
  class AuthenticationFailure extends Error {
    readonly status = 401;
  }
  return {
    redirectMock: vi.fn(),
    requireActorMock: vi.fn(),
    MockAuthenticationError: AuthenticationFailure,
  };
});

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("../server/access", () => ({
  AuthenticationError: MockAuthenticationError,
  requireActor: requireActorMock,
}));

import WorkspaceLayout from "../app/(workspace)/layout";

describe("protected workspace layout failures", () => {
  it("does not redirect to login when the current-user database is unavailable", async () => {
    requireActorMock.mockRejectedValue(new Error("database unavailable"));

    await expect(WorkspaceLayout({ children: null })).rejects.toThrow("database unavailable");
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("redirects only the typed authentication failure", async () => {
    redirectMock.mockImplementation(() => {
      throw new Error("redirected");
    });
    requireActorMock.mockRejectedValue(new MockAuthenticationError());

    await expect(WorkspaceLayout({ children: null })).rejects.toThrow("redirected");
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });
});
