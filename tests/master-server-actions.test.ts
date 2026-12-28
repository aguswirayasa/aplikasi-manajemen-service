import { describe, expect, it, vi } from "vitest";

const { requireActorMock } = vi.hoisted(() => ({
  requireActorMock: vi.fn(async () => ({ id: 1, role: "admin" as const, branchId: null })),
}));

vi.mock("../server/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/access")>();
  return { ...actual, requireActor: requireActorMock };
});

import { saveMasterAction } from "../lib/server/actions/master";
import type { MasterKind } from "../lib/server/master";

describe("master Server Actions", () => {
  it("rejects an unknown runtime kind instead of falling through to a wallet mutation", async () => {
    const result = await saveMasterAction("forged" as MasterKind, {} as never);

    expect(result).toEqual({
      ok: false,
      code: "VALIDATION",
      message: "Periksa kembali data yang diisi.",
    });
    expect(requireActorMock).toHaveBeenCalledOnce();
  });
});
