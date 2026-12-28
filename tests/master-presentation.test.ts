import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { formatMoney } from "../lib/format-money";

describe("master presentation contracts", () => {
  it("formats exact money without crossing the JavaScript safe-integer boundary", () => {
    expect(formatMoney("9999999999999999.99")).toBe("Rp 9.999.999.999.999.999,99");
    expect(formatMoney("-0000123.40")).toBe("Rp -123,40");
    expect(formatMoney(null)).toBe("—");
  });

  it("uses the installed Next.js 16 retry contract for the workspace error boundary", () => {
    const source = readFileSync(join(process.cwd(), "app", "(workspace)", "error.tsx"), "utf8");
    expect(source).toContain("{ error, retry }");
    expect(source).toContain("retry()");
    expect(source).not.toContain("reset()");
  });
});
