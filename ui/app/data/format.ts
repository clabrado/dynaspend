const nf = new Intl.NumberFormat("en-US");
export const fmtInt = (n: number): string => nf.format(Math.round(n));
export function fmtCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (a >= 100) return fmtInt(n);
  return n.toFixed(a >= 10 ? 1 : 2).replace(/\.?0+$/, "") || "0";
}
export const fmtPct = (x: number, d = 1): string => `${(x * 100).toFixed(d)}%`;

const CUR_SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CAD: "CA$", AUD: "A$" };
/** Money with a currency symbol when one is known, otherwise the ISO code as a prefix. Never rounds a non-zero amount to "0". */
export function fmtMoney(n: number, currency = "USD", opts: { compact?: boolean } = {}): string {
  const sym = CUR_SYMBOL[currency] ?? `${currency} `;
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  let body: string;
  if (opts.compact && a >= 10000) body = `${(a / 1000).toFixed(1)}k`;
  else if (a >= 1000) body = nf.format(Math.round(a));
  else if (a >= 1) body = a.toFixed(2);
  else if (a === 0) body = "0.00";
  else body = a < 0.01 ? "<0.01" : a.toFixed(2);
  return `${sign}${sym}${body}`;
}

export function fmtDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toISOString().slice(0, 10);
}
export function fmtDateTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** A finite number, or undefined. Never turns a missing value into 0. */
export const numOrUndef = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};
export const str = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v);
  return JSON.stringify(v);
};
