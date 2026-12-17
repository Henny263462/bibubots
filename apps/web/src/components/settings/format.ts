/** German number formats for the storage and usage settings. */

const nf = (digits: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits });

/** 1536 → "1,5 KB", 3.2e9 → "3 GB". */
export function formatSize(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = Math.max(0, n);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${nf(i === 0 || v >= 10 ? 0 : 1).format(v)} ${units[i]}`;
}

/** 1234567 → "1,2 Mio.", 12345 → "12.345". */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${nf(1).format(n / 1_000_000)} Mio.`;
  return nf(0).format(n);
}

export function formatUsd(n: number): string {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 2 : 0 }).format(n);
}

/** Box path → display path with ~ for the home. */
export const homePath = (p: string) => p.replace(/^\/home\/bibu(?=\/|$)/, "~");
