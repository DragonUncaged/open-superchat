import { redirect } from "next/navigation";
import TipPage, { type TipProfile } from "@/components/tip/TipPage";
import { homeCreator, type Creator } from "@/lib/creators";
import { DEFAULT_PRESETS, tipPageProps } from "@/lib/tip-page";
import { platformMode } from "@/lib/mode";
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
  presets: DEFAULT_PRESETS,
  minAmount: MIN_AMOUNT,
  isLive: false,
  platform: false,
  verified: true,
  accepting: true,
};

export default async function Tip({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let creator: Creator | null = null;
  let props: { profile: TipProfile; tiers: Tier[] } = { profile: FALLBACK, tiers: DEFAULT_TIERS };
  try {
    creator = await homeCreator();
    if (creator) props = await tipPageProps(creator);
  } catch (e) {
    console.error("tip page: falling back to defaults —", e);
  }
  // Links shared before platform mode was switched on keep working. Outside the
  // try: redirect() works by throwing.
  if (platformMode() && creator?.profile.handle) {
    const debug = (await searchParams).debug !== undefined ? "?debug=1" : "";
    redirect(`/${creator.profile.handle}/tip${debug}`);
  }
  return <TipPage {...props} />;
}
