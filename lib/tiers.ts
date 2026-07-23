// Single source of truth for the Super Chat ladder (technical-design.md §6).
// Used by BOTH the tip page (live UX) and the API (authoritative enforcement).

export type Tier = {
  name: string;
  color: string; // hex
  min_amount: number; // inclusive lower bound, major units (₹)
  max_message: number; // char limit
  pin_seconds: number; // 0 = until dismissed
};

// Fallback when the DB is unreachable — mirrors the seeded `tiers` rows.
export const DEFAULT_TIERS: Tier[] = [
  { name: "Blue", color: "#2196F3", min_amount: 29, max_message: 50, pin_seconds: 15 },
  { name: "Light Blue", color: "#00B8D4", min_amount: 80, max_message: 100, pin_seconds: 30 },
  { name: "Green", color: "#00C853", min_amount: 200, max_message: 150, pin_seconds: 120 },
  { name: "Yellow", color: "#FFC400", min_amount: 450, max_message: 200, pin_seconds: 300 },
  { name: "Orange", color: "#FF6D00", min_amount: 1000, max_message: 225, pin_seconds: 600 },
  { name: "Magenta", color: "#F50057", min_amount: 2000, max_message: 250, pin_seconds: 1800 },
  { name: "Red", color: "#D50000", min_amount: 5000, max_message: 270, pin_seconds: 3600 },
  { name: "Deep Red", color: "#B71C1C", min_amount: 10000, max_message: 350, pin_seconds: 0 },
];

export const MIN_AMOUNT = 29;
export const MAX_AMOUNT = 500000;
export const SLIDER_MAX = 10000;

// amount in MAJOR units (₹). Picks the highest tier whose min_amount <= amount.
export function tierForAmount(amount: number, tiers: Tier[] = DEFAULT_TIERS): Tier {
  const sorted = [...tiers].sort((a, b) => a.min_amount - b.min_amount);
  return [...sorted].reverse().find((t) => amount >= t.min_amount) ?? sorted[0];
}

export function clampMessage(message: string, tier: Tier): string {
  return [...message].slice(0, tier.max_message).join("");
}

// Grapheme-aware length so emoji count the same on client and server.
export function messageLength(message: string): number {
  return [...message].length;
}

// Cheapest tier that fits a message of `len` chars, or null if none does.
export function tierThatFits(len: number, tiers: Tier[] = DEFAULT_TIERS): Tier | null {
  const sorted = [...tiers].sort((a, b) => a.min_amount - b.min_amount);
  return sorted.find((t) => t.max_message >= len) ?? null;
}

export function formatINR(n: number): string {
  return Number(n || 0).toLocaleString("en-IN");
}
