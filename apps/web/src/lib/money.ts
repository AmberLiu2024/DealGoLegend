import type { Money } from "@deal-go-legend/shared";

export function formatMoney(value: Money, currency: "USD" | "CNY" = "USD"): string {
  return new Intl.NumberFormat(currency === "USD" ? "en-US" : "zh-CN", {
    style: "currency",
    currency,
    minimumFractionDigits: value % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(value / 100);
}

export function parseMoneyToCents(input: string): Money | null {
  const trimmed = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [whole, fraction = ""] = trimmed.split(".");
  const dollars = Number(whole);
  if (!Number.isSafeInteger(dollars)) {
    return null;
  }
  return dollars * 100 + Number(fraction.padEnd(2, "0"));
}

export function stats(values: Money[]) {
  if (values.length === 0) {
    return { min: 0, max: 0, avg: 0, median: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2)
      : sorted[middle] ?? 0;
  return {
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    avg: Math.round(total / sorted.length),
    median
  };
}
