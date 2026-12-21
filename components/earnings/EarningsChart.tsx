"use client";

import { useState } from "react";
import { rupees } from "@/components/dashboard/ui";
import { niceCeil, type Bucket, type Stats } from "@/lib/report";

const PLOT_H = 190;
const MUTED = "#8A93A5";

// `at` is already the creator's wall clock, so format it as UTC to stop the
// browser shifting it into the viewer's own zone.
function label(at: string, bucket: Bucket, long = false): string {
  const d = new Date(`${at}:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-IN", { ...o, timeZone: "UTC" });
  if (bucket === "hour") return f({ hour: "numeric", hour12: true });
  if (bucket === "month") return f({ month: long ? "long" : "short", year: long ? "numeric" : "2-digit" });
  const day = f(long ? { weekday: "short", day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });
  return bucket === "week" && long ? `Week of ${day}` : day;
}
const axis = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { notation: paise >= 1_000_000 ? "compact" : "standard", maximumFractionDigits: 1 })}`;

export default function EarningsChart({ series, bucket }: { series: Stats["series"]; bucket: Bucket }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceCeil(Math.max(...series.map((s) => s.amount), 100));
  const every = Math.max(1, Math.ceil(series.length / 5)); // 5 labels still fit a 390px phone
  const h = hover === null ? null : series[hover];

  return (
    <div>
      <div style={{ display: "flex", gap: 10 }}>
        <div aria-hidden style={{ position: "relative", width: 50, height: PLOT_H, flex: "none", font: "500 10.5px/1 'JetBrains Mono'", color: MUTED }}>
          {[1, 0.5, 0].map((k) => (
            <span key={k} style={{ position: "absolute", right: 0, top: (1 - k) * PLOT_H - 5 }}>{axis(top * k)}</span>
          ))}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ position: "relative", height: PLOT_H }} onPointerLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((k) => (
              <div key={k} style={{ position: "absolute", left: 0, right: 0, top: k * PLOT_H, height: 1, background: "#262B36" }} />
            ))}
            <div style={{ position: "absolute", inset: 0, display: "flex" }}>
              {series.map((s, i) => (
                <div
                  key={s.at}
                  role="img"
                  tabIndex={s.amount ? 0 : -1}
                  aria-label={`${label(s.at, bucket, true)}: ${rupees(s.amount)}, ${s.count} Super Chats`}
                  onPointerEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "flex-end", justifyContent: "center", padding: "0 1px", outline: "none" }}
                >
                  <div
                    style={{
                      width: "100%",
                      maxWidth: 24,
                      height: s.amount ? Math.max(2, (s.amount / top) * PLOT_H) : 0,
                      background: hover === i ? "#9B82FF" : "#7C5CFF",
                      borderRadius: "4px 4px 0 0",
                    }}
                  />
                </div>
              ))}
            </div>
            {h && hover !== null && (
              <div
                style={{
                  position: "absolute",
                  top: 4,
                  left: `${((hover + 0.5) / series.length) * 100}%`,
                  transform: `translateX(${hover < series.length / 2 ? "14px" : "calc(-100% - 14px)"})`,
                  pointerEvents: "none",
                  background: "#1C2029",
                  border: "1px solid #343B49",
                  borderRadius: 10,
                  padding: "9px 11px",
                  whiteSpace: "nowrap",
                  zIndex: 2,
                }}
              >
                <div style={{ font: "700 14px/1.2 'Space Grotesk'", color: "#F2F4F8" }}>{rupees(h.amount)}</div>
                <div style={{ marginTop: 4, font: "400 11.5px/1.4 'Space Grotesk'", color: "#9AA3B2" }}>
                  {label(h.at, bucket, true)} · {h.count} Super Chat{h.count === 1 ? "" : "s"}
                </div>
              </div>
            )}
          </div>
          <div aria-hidden style={{ display: "flex", marginTop: 8, height: 12 }}>
            {series.map((s, i) => (
              <div key={s.at} style={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center" }}>
                {i % every === 0 && (
                  <span style={{ font: "500 10.5px/1 'JetBrains Mono'", color: MUTED, whiteSpace: "nowrap" }}>{label(s.at, bucket)}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <details style={{ marginTop: 14, font: "500 12px/1.6 'Space Grotesk'", color: MUTED }}>
        <summary style={{ cursor: "pointer" }}>Show as table</summary>
        <table style={{ marginTop: 8, borderCollapse: "collapse", fontVariantNumeric: "tabular-nums", color: "#DDE2EB" }}>
          <thead>
            <tr style={{ textAlign: "left", color: MUTED }}>
              <th style={{ paddingRight: 28 }}>Period</th><th style={{ paddingRight: 28 }}>Earned</th><th>Super Chats</th>
            </tr>
          </thead>
          <tbody>
            {series.filter((s) => s.count).map((s) => (
              <tr key={s.at}>
                <td style={{ paddingRight: 28 }}>{label(s.at, bucket, true)}</td><td>{rupees(s.amount)}</td><td>{s.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
