"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useDashboard } from "@/components/dashboard/api";
import DashboardHeader, { type Me } from "@/components/dashboard/DashboardHeader";
import EarningsChart from "@/components/earnings/EarningsChart";
import { card, errorBox, RANGE_LABELS, rupees, sectionSub, sectionTitle, segment } from "@/components/dashboard/ui";
import { deltaPct, RANGES, type Range, type Stats } from "@/lib/report";
import { formatINR } from "@/lib/tiers";

// Earnings home (design.md §4.3).
const REFRESH_MS = 15_000;
const VERSUS: Record<Range, string> = {
  today: "vs yesterday by this time",
  week: "vs last week by this time",
  month: "vs last month by this time",
  all: "",
};

function Delta({ now, before, range }: { now: number; before?: number; range: Range }) {
  const d = deltaPct(now, before);
  if (d === null) return null;
  const color = d > 0 ? "#00C853" : d < 0 ? "#FF7B7B" : "#8A93A5";
  return (
    <span title={VERSUS[range]} style={{ font: "600 11.5px/1 'Space Grotesk'", color }}>
      {d > 0 ? "▲" : d < 0 ? "▼" : "="} {formatINR(Math.abs(d))}%
    </span>
  );
}

function Tile({ label, value, note, children }: { label: string; value: string; note?: string; children?: React.ReactNode }) {
  return (
    <div style={{ ...card, gap: 8, padding: 16 }}>
      <div style={{ font: "600 11.5px/1 'Space Grotesk'", color: "#9AA3B2" }}>{label}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ font: "700 21px/1.1 'Space Grotesk'", color: "#F2F4F8" }}>{value}</span>
        {children}
      </div>
      {note && <div style={{ ...sectionSub, fontSize: 11 }}>{note}</div>}
    </div>
  );
}

function feeNote(s: Stats): string {
  const { count, feeKnown } = s.totals;
  if (!count) return "";
  if (feeKnown === count) return "From Razorpay's actual fees";
  const est = `estimated at ${s.feePercent}%`;
  return feeKnown ? `Fees ${est} for ${count - feeKnown} of ${count}` : `Fees ${est}`;
}

export default function EarningsClient() {
  const { base, tipHref, accepting, fetch } = useDashboard();
  const [range, setRange] = useState<Range>("month");
  const [stats, setStats] = useState<(Stats & { me: Me }) | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);

  useEffect(() => {
    async function load() {
      const n = ++latest.current; // a slow old reply must not replace a newer one
      try {
        const res = await fetch(`/api/stats?range=${range}`, { cache: "no-store" });
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
        if (n !== latest.current) return;
        setStats(d);
        setError("");
      } catch (e) {
        if (n === latest.current) setError(e instanceof Error ? e.message : "Could not load earnings");
      }
    }
    void load();
    const visible = () => document.visibilityState === "visible" && void load();
    const t = window.setInterval(visible, REFRESH_MS);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [range, fetch]);

  const t = stats?.totals;
  const p = stats?.previous;
  const shown = stats?.range ?? range;
  const avg = (x: { gross: number; count: number }) => (x.count ? Math.round(x.gross / x.count) : 0);
  const tierMax = Math.max(1, ...(stats?.byTier.map((x) => x.amount) ?? []));
  const r = stats?.retention;

  return (
    <div style={{ minHeight: "100dvh", background: "#0B0D12", padding: "0 16px 60px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <DashboardHeader active="earnings" title="Earnings" me={stats?.me ?? null} />
        <div role="group" aria-label="Time range" style={{ display: "flex", flexWrap: "wrap", gap: 4, background: "#14171F", border: "1px solid #262B36", borderRadius: 11, padding: 4, alignSelf: "flex-start" }}>
          {RANGES.map((k) => (
            <button key={k} aria-pressed={k === range} onClick={() => setRange(k)} style={segment(k === range)}>
              {RANGE_LABELS[k]}
            </button>
          ))}
        </div>
        {error && <div style={errorBox}>{error}</div>}
        {!stats && !error && (
          <div aria-label="Loading earnings" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {[110, 90, 280].map((h) => <div key={h} style={{ ...card, height: h, opacity: 0.6 }} />)}
          </div>
        )}
        {stats && t && (
          <div style={{ display: "flex", flexDirection: "column", gap: 18, opacity: stats.range === range ? 1 : 0.5, transition: "opacity .15s" }}>
            <section>
              <div style={sectionSub}>Earned · {RANGE_LABELS[shown].toLowerCase()}</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginTop: 4 }}>
                <span style={{ font: "700 52px/1.1 'Space Grotesk'", letterSpacing: "-0.02em", color: "#F2F4F8" }}>{rupees(t.gross)}</span>
                <Delta now={t.gross} before={p?.gross} range={shown} />
                {p && p.gross > 0 && <span style={sectionSub}>{VERSUS[shown]}</span>}
              </div>
              {r && r.mode !== "unlimited" && (
                <div style={{ ...sectionSub, color: "#E0B84C", marginTop: 6 }}>
                  Counts only the history you keep ({r.mode === "count" ? `last ${formatINR(r.count)} Super Chats` : `last ${r.days} days`}).{" "}
                  <Link href={`${base}/settings`} style={{ color: "inherit" }}>Data retention</Link>
                </div>
              )}
            </section>

            <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
              <Tile label="Net after fees" value={rupees(t.gross - t.fee)} note={feeNote(stats)}>
                <Delta now={t.gross - t.fee} before={p ? p.gross - p.fee : undefined} range={shown} />
              </Tile>
              <Tile label="Super Chats" value={formatINR(t.count)} note={stats.refunded.count ? `${stats.refunded.count} refunded (${rupees(stats.refunded.amount)}), not counted` : ""}>
                <Delta now={t.count} before={p?.count} range={shown} />
              </Tile>
              <Tile label="Average" value={rupees(avg(t))}>
                <Delta now={avg(t)} before={p ? avg(p) : undefined} range={shown} />
              </Tile>
              <Tile label="Highest" value={rupees(t.max)}>
                <Delta now={t.max} before={p?.max} range={shown} />
              </Tile>
              <Tile label="Named supporters" value={formatINR(t.supporters)}>
                <Delta now={t.supporters} before={p?.supporters} range={shown} />
              </Tile>
            </section>

            {t.count === 0 ? (
              <section style={{ ...card, alignItems: "center", padding: "44px 20px", textAlign: "center" }}>
                <div style={sectionTitle}>{shown === "all" ? "No Super Chats yet" : `Nothing earned ${RANGE_LABELS[shown].toLowerCase()} yet`}</div>
                {accepting && (
                  <div style={sectionSub}>
                    Share your <a href={tipHref} target="_blank" rel="noopener" style={{ color: "#DDE2EB" }}>tip page</a> on stream. Payments show up here within seconds.
                  </div>
                )}
              </section>
            ) : (
              <>
                <section style={card}>
                  <div>
                    <div style={sectionTitle}>Earned by {stats.bucket}</div>
                    <div style={sectionSub}>Before fees, India time</div>
                  </div>
                  <EarningsChart series={stats.series} bucket={stats.bucket} />
                </section>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18, alignItems: "start" }}>
                  <section style={card}>
                    <div style={sectionTitle}>By tier</div>
                    {stats.byTier.map((x) => (
                      <div key={x.tier}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, font: "500 12.5px/1.3 'Space Grotesk'", color: "#DDE2EB" }}>
                          <span>{x.tier}</span>
                          <span style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(x.amount)}</span>
                        </div>
                        <div style={{ marginTop: 6, height: 8, width: `${Math.max(1, (x.amount / tierMax) * 100)}%`, background: x.color ?? "#6B7385", borderRadius: "0 4px 4px 0" }} />
                        <div style={{ ...sectionSub, fontSize: 11, marginTop: 4 }}>
                          {Math.round((x.amount / t.gross) * 100)}% of earnings from {Math.round((x.count / t.count) * 100)}% of Super Chats ({x.count})
                        </div>
                      </div>
                    ))}
                  </section>
                  <section style={card}>
                    <div>
                      <div style={sectionTitle}>Top supporters</div>
                      <div style={sectionSub}>Grouped by the name viewers typed</div>
                    </div>
                    {!stats.top.length && <div style={sectionSub}>Everyone was anonymous.</div>}
                    {stats.top.map((x, i) => (
                      <div key={x.name} style={{ display: "flex", alignItems: "baseline", gap: 10, font: "500 13px/1.4 'Space Grotesk'", color: "#DDE2EB" }}>
                        <span style={{ width: 18, color: "#8A93A5", fontVariantNumeric: "tabular-nums" }}>{i + 1}</span>
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.name}</span>
                        <span style={sectionSub}>×{x.count}</span>
                        <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{rupees(x.amount)}</span>
                      </div>
                    ))}
                  </section>
                </div>
                <Link href={`${base}/history`} style={{ ...sectionSub, color: "#B4A3FF" }}>See every Super Chat in History →</Link>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
