export type LoginThrottlePolicy = {
  windowSeconds: number;
  maxAccountFailures: number;
  maxClientFailures: number;
  enforcement: "single-host-ingress";
};

export const LOGIN_THROTTLE_POLICY: LoginThrottlePolicy = {
  windowSeconds: 60,
  maxAccountFailures: 5,
  maxClientFailures: 20,
  enforcement: "single-host-ingress",
};

export const MAX_THROTTLE_BUCKETS = 4_096;
type HeaderSource = Headers | Record<string, string | string[] | undefined>;
type Bucket = { failures: number; resetAt: number };

function headerValue(headers: HeaderSource, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  const value = key ? headers[key] : undefined;
  return Array.isArray(value) ? value[0] : value;
}

function bounded(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 128) : undefined;
}

/** Client-wide throttling activates only behind an explicitly configured trusted single-host ingress. */
export function trustedClientKey(headers: HeaderSource = {}): string | undefined {
  if (process.env.TRUST_PROXY_HEADERS !== "true") return undefined;
  const forwarded = headerValue(headers, "x-forwarded-for")?.split(",")[0];
  return bounded(forwarded ?? headerValue(headers, "x-real-ip"));
}

export class LoginThrottle {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly policy: LoginThrottlePolicy = LOGIN_THROTTLE_POLICY,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get size(): number {
    return this.buckets.size;
  }

  check(accountKey: string, headers: HeaderSource = {}): boolean {
    const now = this.now();
    this.expire(now);
    const account = this.buckets.get(this.accountBucketKey(accountKey));
    const clientKey = trustedClientKey(headers);
    const client = clientKey ? this.buckets.get(this.clientBucketKey(clientKey)) : undefined;
    return (!account || account.failures < this.policy.maxAccountFailures) &&
      (!client || client.failures < this.policy.maxClientFailures);
  }

  recordFailure(accountKey: string, headers: HeaderSource = {}): void {
    const now = this.now();
    this.expire(now);
    this.increment(this.accountBucketKey(accountKey), this.policy.maxAccountFailures, now);
    const clientKey = trustedClientKey(headers);
    if (clientKey) this.increment(this.clientBucketKey(clientKey), this.policy.maxClientFailures, now);
  }

  clear(accountKey: string): void {
    this.expire(this.now());
    this.buckets.delete(this.accountBucketKey(accountKey));
  }

  private accountBucketKey(accountKey: string): string {
    return `account:${bounded(accountKey) ?? "unknown"}`;
  }

  private clientBucketKey(clientKey: string): string {
    return `client:${clientKey}`;
  }

  private increment(key: string, limit: number, now: number): void {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= MAX_THROTTLE_BUCKETS) {
        const oldest = this.buckets.keys().next().value;
        if (oldest !== undefined) this.buckets.delete(oldest);
      }
      bucket = { failures: 0, resetAt: now + this.policy.windowSeconds * 1_000 };
      this.buckets.set(key, bucket);
    }
    bucket.failures = Math.min(limit, bucket.failures + 1);
  }

  private expire(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}

// ponytail: this bounded map is intentionally a single-process ceiling. If deployment grows beyond one Node process,
// move the same account/client window counters to the trusted ingress or a shared rate-limit service (for example Redis).
export const loginThrottle = new LoginThrottle();
