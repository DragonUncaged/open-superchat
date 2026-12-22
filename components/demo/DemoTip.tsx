"use client";

import { useEffect, useState } from "react";
import TipPage from "@/components/tip/TipPage";
import { DEFAULT_TIERS, MIN_AMOUNT } from "@/lib/tiers";
import { payDemo, readDemo } from "./store";

// The real tip page with the payment step swapped out. Name, tagline and LIVE
// follow what the visitor set in the demo's Settings.
export default function DemoTip({ presets }: { presets: number[] }) {
  const [saved, setSaved] = useState<{ name: string; tagline: string; live: boolean } | null>(null);
  useEffect(() => {
    const p = readDemo().profile;
    setSaved({ name: p.display_name, tagline: p.tagline, live: p.is_live });
  }, []);
  if (!saved) return null;
  return (
    <TipPage
      tiers={DEFAULT_TIERS}
      demoPay={payDemo}
      profile={{
        displayName: saved.name,
        handle: "demo",
        tagline: saved.tagline,
        accent: "#7C5CFF",
        presets,
        minAmount: MIN_AMOUNT,
        isLive: saved.live,
        platform: true,
        verified: false,
        accepting: true,
      }}
    />
  );
}
