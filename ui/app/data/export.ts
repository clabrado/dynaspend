// CSV and markdown exports for tables and per-cost-center chargeback summaries.
// Amounts are list-price estimates; every file says so in the header.

export function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return [headers.map(csvEscape).join(","), ...rows.map((r) => r.map(csvEscape).join(","))].join("\n") + (rows.length || headers.length ? "\n" : "");
}

const DEFAULT_NOTE = "Amounts are list-price estimates from the public Dynatrace rate card, not a contract or invoice.";
let priceNoteText = DEFAULT_NOTE;
/** The App sets this when a rate card is applied or removed, so every export header says where the prices came from. */
export const setPriceNote = (n: string | null): void => { priceNoteText = n ?? DEFAULT_NOTE; };
export const getPriceNote = (): string => priceNoteText;

export function csvWithNote(title: string, periodLabel: string, from: string, to: string, body: string): string {
  return `# ${title}\n# Period: ${periodLabel} (${from} to ${to} UTC)\n# ${priceNoteText}\n${body}`;
}

export function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function copyText(text: string): Promise<"yes" | "blocked"> {
  try {
    if (!navigator.clipboard?.writeText) return "blocked";
    await navigator.clipboard.writeText(text);
    return "yes";
  } catch {
    return "blocked";
  }
}

export interface ChargebackSummary {
  costcenter: string;
  periodLabel: string;
  from: string;
  to: string;
  currency: string;
  spend: number;
  share: number;
  periodTotal: number;
  products: { name: string; spend: number }[];
  hosts: { name: string; id: string; spend: number }[];
  capabilities: { name: string; spend: number; rateSource?: string }[];
}

export function chargebackCsv(s: ChargebackSummary): string {
  const body = toCsv(
    ["Section", "Name", "Id", "Spend", "Share of cost center", "Rate source"],
    [
      ["Cost center", s.costcenter, "", s.spend, "", ""],
      ["Period total", "", "", s.periodTotal, "", ""],
      ...s.products.map((p) => ["Product", p.name, "", p.spend, s.spend ? p.spend / s.spend : 0, ""]),
      ...s.hosts.map((h) => ["Host", h.name, h.id, h.spend, s.spend ? h.spend / s.spend : 0, ""]),
      ...s.capabilities.map((c) => ["Capability", c.name, "", c.spend, s.spend ? c.spend / s.spend : 0, c.rateSource ?? ""]),
    ],
  );
  return csvWithNote(`DynaSpend chargeback · ${s.costcenter}`, s.periodLabel, s.from, s.to, body);
}

export function chargebackMarkdown(s: ChargebackSummary): string {
  const money = (n: number) => `${s.currency === "USD" ? "$" : s.currency + " "}${n.toFixed(2)}`;
  const rows = (title: string, items: { name: string; spend: number }[]) =>
    items.length ? `\n### ${title}\n\n| Name | Spend |\n| --- | ---: |\n${items.map((i) => `| ${i.name} | ${money(i.spend)} |`).join("\n")}\n` : "";
  return `# Chargeback summary: ${s.costcenter}\n\n- Period: ${s.periodLabel} (${s.from} to ${s.to} UTC)\n- Spend: ${money(s.spend)} (${(s.share * 100).toFixed(1)}% of ${money(s.periodTotal)} this period)\n- ${priceNoteText}\n${rows("Products", s.products)}${rows("Hosts", s.hosts.map((h) => ({ name: h.name, spend: h.spend })))}${rows("Capabilities", s.capabilities)}`;
}
