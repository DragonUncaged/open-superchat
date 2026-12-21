import type { CSSProperties } from "react";
import { type OverlayAlert, isHighTier, rgba } from "@/lib/alert";
import { formatINR } from "@/lib/tiers";

// One Super Chat as it appears on stream (design.md §2, §5): a solid header
// band in the tier colour (name + amount, white with a shadow so it reads over
// any gameplay), a body tinted ~14% with the colour, the message below. Tiers
// from ₹1,000 up get the shimmer, a glow and a spark burst.
//
// Drawn on a fixed 1920×1080 stage (OverlayStage scales it). Every piece of
// viewer text is a React text node — never innerHTML.

export const EXIT_MS = 380;

const SHADOW = "0 2px 6px rgba(0,0,0,.55)";

// 12 sparks on a fixed ring: deterministic, so it never shifts between renders.
const SPARKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  const dist = 150 + (i % 3) * 45;
  return {
    dx: `${Math.round(Math.cos(angle) * dist * 1.9)}px`,
    dy: `${Math.round(Math.sin(angle) * dist * 0.7)}px`,
    size: 8 + (i % 3) * 4,
    delay: `${(i % 4) * 0.05}s`,
  };
});

export default function AlertCard({
  alert,
  leaving,
}: {
  alert: OverlayAlert;
  leaving: boolean;
}) {
  const c = alert.tierColor;
  const high = isHighTier(alert.amount);
  const name = alert.sender?.trim() || "Anonymous";
  const initial = alert.sender?.trim() ? [...alert.sender.trim()][0].toUpperCase() : "?";
  const message = alert.message.trim();

  const card: CSSProperties = {
    position: "relative",
    width: 860,
    borderRadius: 24,
    overflow: "hidden",
    background: "#14171F",
    border: `2px solid ${rgba(c, 0.85)}`,
    boxShadow: high
      ? `0 0 60px ${rgba(c, 0.6)}, 0 0 4px ${c}, 0 24px 60px rgba(0,0,0,.55)`
      : `0 0 30px ${rgba(c, 0.4)}, 0 18px 44px rgba(0,0,0,.5)`,
    animation: leaving
      ? `alertOut ${EXIT_MS}ms ease-in forwards`
      : `${high ? "alertInBig 520ms" : "alertIn 380ms"} cubic-bezier(.2,.9,.3,1.2) both`,
  };

  return (
    <div style={{ position: "relative" }} data-alert-key={alert.key}>
      {high && !leaving && (
        <div style={{ position: "absolute", left: "50%", top: 56, width: 0, height: 0, pointerEvents: "none" }}>
          {SPARKS.map((s, i) => (
            <span
              key={i}
              style={
                {
                  position: "absolute",
                  width: s.size,
                  height: s.size,
                  marginLeft: -s.size / 2,
                  marginTop: -s.size / 2,
                  borderRadius: i % 2 ? "50%" : 3,
                  background: i % 3 ? c : "#fff",
                  boxShadow: `0 0 12px ${c}`,
                  "--dx": s.dx,
                  "--dy": s.dy,
                  animation: `alertSpark 900ms ease-out ${s.delay} both`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div style={card}>
        {/* header band */}
        <div
          style={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            gap: 18,
            padding: "18px 26px",
            background: c,
            overflow: "hidden",
          }}
        >
          {high && (
            <div
              style={{
                position: "absolute",
                top: -30,
                bottom: -30,
                width: "28%",
                background: "linear-gradient(90deg, transparent, rgba(255,255,255,.35), transparent)",
                animation: "shimmer 3.2s ease-in-out infinite",
                pointerEvents: "none",
              }}
            />
          )}
          <div
            style={{
              position: "relative",
              width: 58,
              height: 58,
              flex: "none",
              borderRadius: "50%",
              background: "rgba(0,0,0,.22)",
              border: "3px solid rgba(255,255,255,.9)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: "700 26px/1 'Space Grotesk'",
              color: "#fff",
              textShadow: SHADOW,
            }}
          >
            {initial}
          </div>
          <div style={{ position: "relative", minWidth: 0, flex: 1 }}>
            <div
              style={{
                font: "700 32px/1.15 'Space Grotesk'",
                color: "#fff",
                textShadow: SHADOW,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {name}
            </div>
            <div
              style={{
                marginTop: 4,
                font: "700 15px/1 'JetBrains Mono'",
                letterSpacing: ".12em",
                textTransform: "uppercase",
                color: "rgba(255,255,255,.88)",
                textShadow: SHADOW,
              }}
            >
              {alert.tierName} Super Chat{alert.test ? " · test" : ""}
            </div>
          </div>
          <div
            style={{
              position: "relative",
              flex: "none",
              padding: "8px 20px",
              borderRadius: 999,
              background: "rgba(0,0,0,.24)",
              font: "700 38px/1 'JetBrains Mono'",
              color: "#fff",
              textShadow: SHADOW,
            }}
          >
            ₹{formatINR(alert.amount / 100)}
          </div>
        </div>

        {/* body: amount-only chats (empty message) are just the band */}
        {message && (
          <div
            style={{
              padding: "20px 28px 24px",
              background: `linear-gradient(${rgba(c, 0.16)}, ${rgba(c, 0.1)})`,
              font: "500 30px/1.4 'Space Grotesk'",
              color: "#fff",
              textShadow: SHADOW,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}
          >
            {message}
          </div>
        )}
      </div>
    </div>
  );
}
