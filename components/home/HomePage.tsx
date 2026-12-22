import type { CSSProperties } from "react";
import Link from "next/link";
import FindCreator from "./FindCreator";
import { alertSeconds } from "@/lib/alert";
import { DEFAULT_TIERS, formatINR } from "@/lib/tiers";

const cell: CSSProperties = { font: "500 13px/1 'JetBrains Mono'", color: "#9AA3B2", textAlign: "right" };
const head: CSSProperties = { font: "500 11.5px/1 'Space Grotesk'", color: "#8A93A5", textAlign: "right" };

const navLink: CSSProperties = {
  font: "600 13px/1 'Space Grotesk'",
  color: "#DDE2EB",
  textDecoration: "none",
  border: "1px solid #2F3542",
  borderRadius: 10,
  padding: 11,
  whiteSpace: "nowrap",
};

// The platform's front page. The tier ladder is the product, so it is the
// picture: what a viewer's money buys, biggest first, as it looks on stream.
export default function HomePage({ open }: { open: boolean }) {
  const tiers = [...DEFAULT_TIERS].sort((a, b) => b.min_amount - a.min_amount);
  return (
    <div style={{ minHeight: "100dvh", background: "#0B0D12", padding: "0 20px" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto", minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "24px 0", gap: 12, flexWrap: "wrap" }}>
          <span style={{ font: "700 13px/1 'JetBrains Mono'", letterSpacing: ".14em", color: "#8F74FF" }}>
            OPENSUPERCHAT
          </span>
          <nav style={{ display: "flex", gap: 8 }}>
            {open && <Link href="/start" style={{ ...navLink, background: "#F2F4F8", color: "#0B0D12" }}>Create your page</Link>}
            <Link href="/login" style={navLink}>{open ? "Sign in" : "Creator sign in"}</Link>
          </nav>
        </header>

        <main className="home-grid" style={{ flex: 1, padding: "24px 0 56px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
            <h1
              style={{
                font: "700 clamp(34px, 5.2vw, 54px)/1.06 'Space Grotesk'",
                letterSpacing: "-0.025em",
                color: "#F2F4F8",
                margin: 0,
                textWrap: "balance",
              }}
            >
              Put your message on the stream
            </h1>
            <p style={{ font: "400 17px/1.6 'Space Grotesk'", color: "#A9B1C0", margin: 0, maxWidth: 460 }}>
              Pay a creator and your message appears live on their stream. The more you send, the
              longer it can be and the longer it stays on screen. We take no cut.
            </p>
            <FindCreator />
            <p style={{ font: "400 14px/1.6 'Space Grotesk'", color: "#8A93A5", margin: 0 }}>
              Want to see how it works first?{" "}
              <Link href="/demo/tip" style={{ color: "#B4A3FF", fontWeight: 600 }}>Try the demo</Link>, as a viewer or a creator.
            </p>
          </div>

          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: "0 6px" }}>
            <caption style={{ captionSide: "bottom", font: "400 13px/1.5 'Space Grotesk'", color: "#8A93A5", textAlign: "left", paddingTop: 8 }}>
              Alerts play one at a time, and a little shorter when several are waiting.
            </caption>
            <thead>
              <tr>
                <th scope="col" style={{ ...head, textAlign: "left", paddingLeft: 16 }}>Send from</th>
                <th scope="col" style={head}>Message</th>
                <th scope="col" style={{ ...head, paddingRight: 16 }}>On screen</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((t) => (
                <tr key={t.name} style={{ background: `linear-gradient(90deg, ${t.color}38, ${t.color}0F)` }}>
                  <th
                    scope="row"
                    style={{
                      font: "700 17px/1 'JetBrains Mono'",
                      color: "#F2F4F8",
                      textAlign: "left",
                      padding: "13px 0 13px 13px",
                      borderLeft: `3px solid ${t.color}`,
                      borderRadius: "8px 0 0 8px",
                    }}
                  >
                    ₹{formatINR(t.min_amount)}
                  </th>
                  <td style={{ ...cell, color: "#C6CCD8" }}>{t.max_message} characters</td>
                  <td style={{ ...cell, color: "#C6CCD8", paddingRight: 16, borderRadius: "0 8px 8px 0" }}>
                    {Math.round(alertSeconds(t.pin_seconds))} sec
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </main>

        <footer style={{ borderTop: "1px solid #20242E", padding: "18px 0 26px", font: "400 13px/1.6 'Space Grotesk'", color: "#8A93A5" }}>
          Payments are handled by Razorpay.{open ? "" : " New creator accounts aren't open yet."}
        </footer>
      </div>
    </div>
  );
}
