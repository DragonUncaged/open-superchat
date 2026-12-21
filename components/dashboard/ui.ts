import type { CSSProperties } from "react";
import { formatINR } from "@/lib/tiers";

export const card: CSSProperties = {
  background: "#14171F",
  border: "1px solid #262B36",
  borderRadius: 16,
  padding: 20,
  display: "flex",
  flexDirection: "column",
  gap: 14,
};
export const sectionTitle: CSSProperties = { font: "700 15px/1.2 'Space Grotesk'", color: "#F2F4F8" };
export const sectionSub: CSSProperties = { font: "400 12px/1.5 'Space Grotesk'", color: "#8A93A5" };
export const errorBox: CSSProperties = {
  font: "500 12.5px/1.5 'Space Grotesk'",
  color: "#FF7B7B",
  background: "rgba(255,82,82,.08)",
  border: "1px solid rgba(255,82,82,.3)",
  borderRadius: 10,
  padding: "10px 12px",
};
export const segment = (on: boolean): CSSProperties => ({
  cursor: "pointer",
  border: "none",
  borderRadius: 8,
  padding: "9px 13px",
  font: "600 12.5px/1 'Space Grotesk'",
  background: on ? "#7C5CFF" : "transparent",
  color: on ? "#fff" : "#9AA3B2",
});

export const RANGE_LABELS = { today: "Today", week: "This week", month: "This month", all: "All time" } as const;

// Paise → "₹1,234" / "₹1,234.50".
export function rupees(paise: number): string {
  const v = paise / 100;
  return `₹${Number.isInteger(v) ? formatINR(v) : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
