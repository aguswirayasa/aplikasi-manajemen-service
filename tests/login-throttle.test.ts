import { afterEach, describe, expect, it } from "vitest";

import {
  LOGIN_THROTTLE_POLICY,
  LoginThrottle,
  MAX_THROTTLE_BUCKETS,
  trustedClientKey,
} from "../server/login-throttle";

describe("single-host login throttle", () => {
  it("blocks an account before another password verification while allowing a different account", () => {
    const throttle = new LoginThrottle({
      ...LOGIN_THROTTLE_POLICY,
      maxAccountFailures: 2,
      maxClientFailures: 20,
    });
    const headers = { "x-forwarded-for": "198.51.100.10" };

    expect(throttle.check("alice", headers)).toBe(true);
    throttle.recordFailure("alice", headers);
    throttle.recordFailure("alice", headers);

    expect(throttle.check("alice", headers)).toBe(false);
    expect(throttle.check("bob", headers)).toBe(true);
  });

  it("expires failures and keeps bucket storage bounded", () => {
    let now = 1_000;
    const throttle = new LoginThrottle({ ...LOGIN_THROTTLE_POLICY, maxAccountFailures: 1 }, () => now);
    const headers = { "x-client-id": "synthetic-client" };

    throttle.recordFailure("expiring", headers);
    expect(throttle.check("expiring", headers)).toBe(false);
    now += (LOGIN_THROTTLE_POLICY.windowSeconds + 1) * 1_000;
    expect(throttle.check("expiring", headers)).toBe(true);

    for (let index = 0; index < MAX_THROTTLE_BUCKETS + 100; index += 1) {
      throttle.recordFailure(`account-${index}`, headers);
    }
    expect(throttle.size).toBeLessThanOrEqual(MAX_THROTTLE_BUCKETS);
  });

  it("does not trust forwarding headers unless explicitly configured", () => {
    const first = { "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2" };
    const second = { "x-forwarded-for": "198.51.100.3", "x-real-ip": "198.51.100.4" };

    delete process.env.TRUST_PROXY_HEADERS;
    expect(trustedClientKey(first)).toBeUndefined();
    expect(trustedClientKey(second)).toBeUndefined();

    process.env.TRUST_PROXY_HEADERS = "true";
    expect(trustedClientKey(first)).toBe("198.51.100.1");
    expect(trustedClientKey(first)).not.toBe(trustedClientKey(second));
  });

  it("does not let a successful account reset the trusted client spray limit", () => {
    process.env.TRUST_PROXY_HEADERS = "true";
    const throttle = new LoginThrottle({
      ...LOGIN_THROTTLE_POLICY,
      maxAccountFailures: 5,
      maxClientFailures: 2,
    });
    const headers = { "x-forwarded-for": "198.51.100.20" };

    throttle.recordFailure("alice", headers);
    throttle.recordFailure("bob", headers);
    expect(throttle.check("carol", headers)).toBe(false);

    throttle.clear("alice");
    expect(throttle.check("carol", headers)).toBe(false);
  });

  it("does not globally lock other accounts when no trusted client identity exists", () => {
    delete process.env.TRUST_PROXY_HEADERS;
    const throttle = new LoginThrottle({
      ...LOGIN_THROTTLE_POLICY,
      maxAccountFailures: 1,
      maxClientFailures: 1,
    });
    const headers = { "x-forwarded-for": "198.51.100.21" };

    throttle.recordFailure("alice", headers);
    expect(throttle.check("alice", headers)).toBe(false);
    expect(throttle.check("bob", headers)).toBe(true);
    throttle.recordFailure("bob", headers);
    expect(throttle.check("carol", headers)).toBe(true);
  });
});

afterEach(() => {
  delete process.env.TRUST_PROXY_HEADERS;
});
