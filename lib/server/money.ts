const MAX_INT64 = 9223372036854775807n;
const MIN_INT64 = -9223372036854775808n;

export type MoneyOptions = {
  allowNegative?: boolean;
  allowRounding?: boolean;
  field?: string;
};

function invalid(value: unknown, field?: string): Error {
  return new Error(`${field ?? "Money"} must be a finite decimal with at most two decimal places`);
}

function decimalToMinor(value: unknown, options: MoneyOptions = {}): bigint {
  if (typeof value !== "string" && typeof value !== "number") throw invalid(value, options.field);
  if (typeof value === "number" && !Number.isFinite(value)) throw invalid(value, options.field);

  const text = String(value).trim();
  const match = /^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match) throw invalid(value, options.field);

  const negative = match[1] === "-";
  if (negative && !options.allowNegative) throw invalid(value, options.field);

  const exponent = Number(match[4] ?? 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 10000) {
    throw invalid(value, options.field);
  }

  let digits = `${match[2]}${match[3] ?? ""}`;
  let decimalPlaces = (match[3] ?? "").length - exponent;

  // Strict form inputs must not hide extra precision behind trailing zeroes.
  // The legacy import path is the only caller allowed to inspect discarded
  // digits and apply the documented half-up conversion.
  if (!options.allowRounding && (match[3] ?? "").length > 2) {
    throw invalid(value, options.field);
  }

  if (decimalPlaces < 0) {
    digits += "0".repeat(-decimalPlaces);
    decimalPlaces = 0;
  }

  if (decimalPlaces > digits.length) {
    digits = digits.padStart(decimalPlaces + 1, "0");
  }

  if (!options.allowRounding && decimalPlaces > 2) {
    throw invalid(value, options.field);
  }

  const integerDigits = decimalPlaces === 0 ? digits : digits.slice(0, -decimalPlaces) || "0";
  const fractionDigits = decimalPlaces === 0 ? "" : digits.slice(-decimalPlaces);
  const wholeDigits = integerDigits.replace(/^0+(?=\d)/, "");
  const centsDigits = `${wholeDigits}${fractionDigits.slice(0, 2).padEnd(2, "0")}`;
  let minor = BigInt(centsDigits || "0");
  const discarded = fractionDigits.slice(2);
  if (discarded && /[1-9]/.test(discarded)) {
    if (!options.allowRounding) throw invalid(value, options.field);
    if (discarded[0] >= "5") minor += 1n;
  }

  if (negative) minor = -minor;
  if (minor > MAX_INT64 || minor < MIN_INT64) {
    throw new RangeError(`${options.field ?? "Money"} is outside SQLite INTEGER range`);
  }
  return minor;
}

export function parseMoney(value: string, options: MoneyOptions = {}): bigint {
  return decimalToMinor(value, options);
}

export function parseProfit(value: string): bigint {
  return parseMoney(value, { allowNegative: true, field: "Profit" });
}

export function parseLegacyMoney(value: string | number, options: MoneyOptions = {}): bigint {
  return decimalToMinor(value, { allowRounding: true, ...options });
}

export function formatMoney(value: bigint): string {
  if (typeof value !== "bigint") throw new TypeError("Money must be a bigint");
  if (value > MAX_INT64 || value < MIN_INT64) {
    throw new RangeError("Money is outside SQLite INTEGER range");
  }
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100n;
  const cents = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${cents}`;
}

export { MAX_INT64, MIN_INT64 };
