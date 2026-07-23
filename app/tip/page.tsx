import TipPage, { type TipProfile } from "@/components/tip/TipPage";
import { getProfile, getTiers } from "@/lib/db";
import { DEFAULT_TIERS, MIN_AMOUNT, type Tier } from "@/lib/tiers";

export const dynamic = "force-dynamic";

const FALLBACK: TipProfile = {
  displayName: "CarryZone",
  handle: "carryzone",
  tagline: "Daily BGMI grind • Rank pushes • Custom rooms every Friday",
  accent: "#7C5CFF",
  presets: [40, 100, 500, 1000, 2000, 5000],
  minAmount: MIN_AMOUNT,
  isLive: true,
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
