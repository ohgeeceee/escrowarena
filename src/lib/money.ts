/** Money helpers. Everything is integer cents (bigint); nothing here uses floats. */

export function formatUsd(cents: bigint | number | string): string {
  const n = BigInt(cents);
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const dollars = abs / 100n;
  const remainder = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}$${dollars.toLocaleString("en-US")}.${remainder}`;
}

/** Parses "12", "12.5", "12.50" into cents. Throws on anything else. */
export function parseDollarsToCents(input: string): bigint {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`Invalid dollar amount: "${input}"`);
  }
  const [whole, fraction = ""] = trimmed.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
