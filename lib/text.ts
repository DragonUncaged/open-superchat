// One-line user text: no control characters, trimmed, capped. Always rendered
// as text, never as HTML, so nothing is escaped here.
export function cleanText(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x08\x0B-\x1F\x7F]/g, "").trim().slice(0, max);
}
