import TipPage, { type TipProfile } from "@/components/tip/TipPage";
import { getProfile, getTiers } from "@/lib/db";
import { DEFAULT_TIERS, MIN_AMOUNT, type Tier } from "@/lib/tiers";

export const dynamic = "force-dynamic";

// Shown only when the profile row is missing or the DB read fails. Kept
// generic: a self-hosted install must never render someone else's name, handle
// or "live" badge to its visitors.
const FALLBACK: TipProfile = {
  displayName: "Creator",
  handle: null,
  tagline: null,
  accent: "#7C5CFF",
  presets: [40, 100, 500, 1000, 2000, 5000],
  minAmount: MIN_AMOUNT,
  isLive: false,
};

export default async function Tip() {
  let profile = FALLBACK;
  let tiers: Tier[] = DEFAULT_TIERS;
  try {
    const p = await getProfile();
    if (p) {
      const t = await getTiers(p.id);
      if (t.length) tiers = t;
      profile = {
        displayName: p.display_name,
        handle: p.handle,
        tagline: p.tagline,
        accent:
          typeof p.overlay_settings?.accent === "string"
            ? (p.overlay_settings.accent as string)
            : "#7C5CFF",
        presets: p.preset_amounts?.length ? p.preset_amounts : FALLBACK.presets,
        minAmount: p.min_amount,
        isLive: Boolean(p.is_live),
      };
    }
  } catch (e) {
    console.error("tip page: falling back to defaults —", e);
  }
  return <TipPage profile={profile} tiers={tiers} />;
}
