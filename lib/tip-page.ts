import { getTiers } from "./db";
import { DEFAULT_TIERS, type Tier } from "./tiers";
import { acceptsPayments, type Creator } from "./creators";
import { platformMode } from "./mode";
import type { TipProfile } from "@/components/tip/TipPage";

export const DEFAULT_PRESETS = [40, 100, 500, 1000, 2000, 5000];

// Everything the public tip page needs, and nothing else from the row.
export async function tipPageProps(
  creator: Creator
): Promise<{ profile: TipProfile; tiers: Tier[] }> {
  const p = creator.profile;
  const tiers = await getTiers(p.id);
  const accent = p.overlay_settings?.accent;
  return {
    tiers: tiers.length ? tiers : DEFAULT_TIERS,
    profile: {
      displayName: p.display_name,
      handle: p.handle,
      tagline: p.tagline,
      accent: typeof accent === "string" ? accent : "#7C5CFF",
      presets: p.preset_amounts?.length ? p.preset_amounts : DEFAULT_PRESETS,
      minAmount: p.min_amount,
      isLive: Boolean(p.is_live),
      platform: platformMode(),
      // A tick next to every name would vouch for impersonators.
      verified: creator.home,
      accepting: acceptsPayments(creator),
    },
  };
}
