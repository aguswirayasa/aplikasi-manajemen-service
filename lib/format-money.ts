export function formatMoney(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";

  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) return String(value);

  const [, sign, digits, decimal] = match;
  const whole = digits.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `Rp ${sign}${whole}${decimal ? `,${decimal}` : ""}`;
}
