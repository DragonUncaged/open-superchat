import type { Metadata } from "next";
import BoardClient from "@/components/overlay/BoardClient";
import OverlayClient from "@/components/overlay/OverlayClient";
import { parseOverlayOptions } from "@/lib/overlay-options";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "OpenSuperChat overlay",
  robots: { index: false, follow: false },
};

// OBS Browser Source (design.md §5): add it at 1920×1080. Only the cards draw;
// the page itself is transparent. Options are listed in lib/overlay-options.ts.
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
  const o = parseOverlayOptions(one);

  return (
    <>
      <style>{"html,body{background:transparent!important;overflow:hidden}"}</style>
      <div style={{ position: "fixed", inset: 0 }}>
        {o.mode === "alert" ? (
          <OverlayClient token={one("token")} position={o.position} sound={o.sound} min={o.min} showStatus={o.debug} />
        ) : (
          <BoardClient token={one("token")} mode={o.mode} position={o.position} solo={o.solo} showStatus={o.debug} />
        )}
      </div>
    </>
  );
}
