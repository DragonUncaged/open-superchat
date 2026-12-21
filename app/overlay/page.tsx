import type { Metadata } from "next";
import OverlayClient, { type OverlayPosition } from "@/components/overlay/OverlayClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "OpenSuperChat overlay",
  robots: { index: false, follow: false },
};

// OBS Browser Source (design.md §5): add it at 1920×1080. Only the alert card
// draws; the page itself is transparent.
//
//   /overlay?token=…                 alerts at the top centre, with sound
//   &position=top|center|bottom
//   &sound=0                         silence (use OBS's own audio instead)
//   &debug=1                         show connection problems on screen
//
// The page is public. It holds no data: everything comes from
// /api/overlay/poll, which checks the token.
export default async function OverlayPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const position: OverlayPosition = (["top", "center", "bottom"] as const).includes(
    one("position") as OverlayPosition
  )
    ? (one("position") as OverlayPosition)
    : "top";

  return (
    <>
      <style>{"html,body{background:transparent!important;overflow:hidden}"}</style>
      <div style={{ position: "fixed", inset: 0 }}>
        <OverlayClient
          token={one("token")}
          position={position}
          sound={one("sound") !== "0"}
          showStatus={one("debug") === "1"}
        />
      </div>
    </>
  );
}
