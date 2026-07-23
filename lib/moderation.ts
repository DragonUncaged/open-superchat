import type { ProfileRow } from "./db";

// Moderation gate (technical-design.md §5): decides whether a captured payment
// is immediately approved for the overlay or held for the dashboard.
export function gatedStatus(
  profile: Pick<ProfileRow, "moderation_mode" | "hold_below_amount">,
  amountPaise: number
): "approved" | "paid" {
  if (profile.moderation_mode === "auto") return "approved";
  if (profile.moderation_mode === "hold_below") {
    const threshold = (profile.hold_below_amount ?? 0) * 100; // ₹ → paise
    return amountPaise >= threshold ? "approved" : "paid";
  }
  return "paid"; // 'approve' mode: wait for a dashboard action
}
