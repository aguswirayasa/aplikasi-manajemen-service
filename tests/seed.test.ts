import { describe, expect, it } from "vitest";

import { getAdminSeedConfig } from "../prisma/seed";

describe("admin seed configuration", () => {
  it("uses safe defaults while taking the password from the environment", () => {
    expect(getAdminSeedConfig({ ADMIN_PASSWORD: "change-me" })).toEqual({
      username: "admin",
      password: "change-me",
      name: "Administrator",
    });
  });

  it("requires an explicit admin password", () => {
    expect(() => getAdminSeedConfig({})).toThrow(/ADMIN_PASSWORD/);
  });
});
