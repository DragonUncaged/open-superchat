"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Conn } from "./poll";

const STAGE_W = 1920;
const STAGE_H = 1080;

// The 1920×1080 canvas every overlay mode draws on, letterboxed into whatever
// box it's given (OBS source, browser window, dashboard preview), plus the
// "something is wrong" banner.
export default function OverlayStage({ conn, showStatus, children }: { conn: Conn; showStatus: boolean; children: ReactNode }) {
  const [scale, setScale] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / STAGE_W, el.clientHeight / STAGE_H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Misconfiguration is shown even on stream: an invisible overlay that never
  // fires is worse than a visible "fix me". Transient blips stay invisible
  // unless asked for (preview / ?debug=1).
  const blocking = conn.state === "unauthorized" || conn.state === "unavailable";
  const color = blocking ? "#FF5252" : "#FFC400";

  return (
    <div ref={rootRef} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: STAGE_W,
          height: STAGE_H,
          marginLeft: -STAGE_W / 2,
          marginTop: -STAGE_H / 2,
          transform: `scale(${scale})`,
          transformOrigin: "50% 50%",
          visibility: scale ? "visible" : "hidden",
        }}
      >
        {children}
        {(blocking || (showStatus && conn.state !== "ok")) && (
          <div
            role="status"
            style={{
              position: "absolute",
              left: "50%",
              bottom: 40,
              transform: "translateX(-50%)",
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "14px 22px",
              borderRadius: 14,
              background: "rgba(11,13,18,.88)",
              border: `2px solid ${color}`,
              font: "600 24px/1.3 'Space Grotesk'",
              color: "#F2F4F8",
              maxWidth: 1500,
            }}
          >
            <span style={{ width: 14, height: 14, borderRadius: "50%", flex: "none", background: color }} />
            {conn.msg}
          </div>
        )}
      </div>
    </div>
  );
}
