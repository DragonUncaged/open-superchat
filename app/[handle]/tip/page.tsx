import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import TipPage from "@/components/tip/TipPage";
import { creatorByHandle } from "@/lib/creators";
import { tipPageProps } from "@/lib/tip-page";
import { platformMode } from "@/lib/mode";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };

// One lookup shared by generateMetadata and the page.
const load = cache(async (raw: string) => (platformMode() ? creatorByHandle(raw) : null));

function decode(s: string): string {
  try {
    return decodeURIComponent(s); // "%40priya" → "@priya"
  } catch {
    return "";
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const creator = await load(decode((await params).handle));
  if (!creator) return {};
  const name = creator.profile.display_name;
  return {
    title: `Send a Super Chat to ${name}`,
    description: creator.profile.tagline || `Send ${name} a message that shows up on stream.`,
  };
}

// Unlike /tip there is no generic fallback: a wrong or failed lookup must never
// put a pay button under a name the viewer didn't ask for.
export default async function CreatorTip({ params }: Props) {
  const raw = decode((await params).handle);
  const creator = await load(raw);
  if (!creator) notFound();
  // Capitals, "@", or a username they have since changed.
  const canonical = creator.profile.handle;
  if (raw !== canonical) redirect(`/${canonical}/tip`);
  return <TipPage {...await tipPageProps(creator)} />;
}
