// Pure helpers for earnings + history. Import-free so `node --test` can load it.

// Day / week / month boundaries are the creator's, not the database's (UTC):
// in UTC, a 2am IST stream would land on the previous day. Razorpay + INR
// means India, which has one zone and no DST.
export const REPORT_TZ = "Asia/Kolkata";

export const RANGES = ["today", "week", "month", "all"] as const;
export type Range = (typeof RANGES)[number];
export const isRange = (v: unknown): v is Range => RANGES.includes(v as Range);

export const HISTORY_STATUSES = ["paid", "approved", "shown", "hidden", "refunded"] as const;
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];
export const isHistoryStatus = (v: unknown): v is HistoryStatus =>
  HISTORY_STATUSES.includes(v as HistoryStatus);

export type Bucket = "hour" | "day" | "week" | "month";
export type Totals = {
  gross: number; // paise
  fee: number; // paise; real where the webhook recorded it, else estimated
  count: number;
  max: number;
  supporters: number;
  feeKnown: number; // how many of `count` carry a real fee
};
export type Stats = {
  range: Range;
  totals: Totals;
  previous: Totals | null; // same elapsed slice of the previous period
  refunded: { count: number; amount: number };
  bucket: Bucket;
  series: { at: string; amount: number; count: number }[];
  byTier: { tier: string; color: string | null; amount: number; count: number }[];
  top: { name: string; amount: number; count: number }[];
  feePercent: number;
  retention: { mode: "unlimited" | "count" | "days"; count: number; days: number };
};

// % change, or null when there is nothing to compare with.
export function deltaPct(now: number, before: number | null | undefined): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

export function bucketForSpan(days: number): Bucket {
  if (days <= 45) return "day";
  if (days <= 300) return "week";
  return "month";
}

// Smallest 1/2/5×10ⁿ value ≥ v, for the chart's top gridline.
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = [1, 2, 5, 10].find((k) => v <= k * p) ?? 10;
  return m * p;
}

// `%`, `_` and `\` in a search box mean themselves, not LIKE wildcards.
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, "\\$&")}%`;
}

// Names and messages are typed by strangers, and Excel / Sheets run any cell
// starting with one of these as a formula, quoted or not. A leading ' makes it
// text. (OWASP "CSV injection".)
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  const safe = /^\s*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export const csvRow = (cells: (string | number | null | undefined)[]): string =>
  cells.map(csvCell).join(",") + "\r\n";

// Keyset cursor: "<UTC timestamp, microseconds>_<uuid>". Text all the way, as
// a JS Date would drop the microseconds and skip or repeat rows.
export type Cursor = { at: string; id: string };
export function parseCursor(s: string | null): Cursor | null {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z)_([0-9a-f-]{36})$/.exec(s ?? "");
  return m ? { at: m[1], id: m[2] } : null;
}
export const formatCursor = (c: Cursor): string => `${c.at}_${c.id}`;
