"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useDashboard } from "@/components/dashboard/api";
import DashboardHeader, { type Me } from "@/components/dashboard/DashboardHeader";
import { card, errorBox, RANGE_LABELS, rupees, sectionSub, segment } from "@/components/dashboard/ui";
import { HISTORY_STATUSES, RANGES, type HistoryStatus, type Range } from "@/lib/report";
import type { HistoryRow } from "@/lib/history";

const STATUS: Record<HistoryStatus, { label: string; color: string }> = {
  paid: { label: "Held", color: "#FFC400" },
  approved: { label: "Queued", color: "#B4A3FF" },
  shown: { label: "Shown", color: "#00C853" },
  hidden: { label: "Hidden", color: "#FF7B7B" },
  refunded: { label: "Refunded", color: "#FF7B7B" },
};
const control: CSSProperties = {
  background: "#1C2029",
  border: "1px solid #262B36",
  borderRadius: 10,
  padding: "10px 12px",
  color: "#F2F4F8",
  font: "500 12.5px/1.2 'Space Grotesk'",
};
const th: CSSProperties = { textAlign: "left", padding: "8px 10px", font: "600 11.5px/1 'Space Grotesk'", color: "#8A93A5", whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "11px 10px", borderTop: "1px solid #20242E", verticalAlign: "top" };

export default function HistoryClient() {
  const { demo, creatorId, fetch } = useDashboard();
  const [range, setRange] = useState<Range>("all");
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setQ(typed.trim()), 300);
    return () => window.clearTimeout(t);
  }, [typed]);

  const filter = new URLSearchParams({ range, ...(status && { status }), ...(q && { q }) }).toString();

  const load = useCallback(async (cursor: string | null) => {
    const n = ++latest.current;
    setBusy(true);
    try {
      const res = await fetch(`/api/history?${filter}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      if (n !== latest.current) return;
      setRows((old) => (cursor && old ? [...old, ...d.rows] : d.rows));
      setNext(d.next);
      setMe(d.me);
      setError("");
    } catch (e) {
      if (n === latest.current) setError(e instanceof Error ? e.message : "Could not load history");
    } finally {
      if (n === latest.current) setBusy(false);
    }
  }, [filter, fetch]);

  useEffect(() => void load(null), [load]);

  return (
    <div style={{ minHeight: "100dvh", background: "#0B0D12", padding: "0 16px 60px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <DashboardHeader active="history" title="History" me={me} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select aria-label="Time range" value={range} onChange={(e) => setRange(e.target.value as Range)} style={control}>
            {[...RANGES].reverse().map((r) => <option key={r} value={r}>{RANGE_LABELS[r]}</option>)}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} style={control}>
            <option value="">Any status</option>
            {HISTORY_STATUSES.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </select>
          <input type="search" aria-label="Search" placeholder="Name, message or payment ID" maxLength={100} value={typed} onChange={(e) => setTyped(e.target.value)} style={{ ...control, flex: "1 1 200px" }} />
          {!demo && <a href={`/api/history/export?${filter}&creator=${creatorId ?? ""}`} download style={{ ...segment(true), textDecoration: "none", padding: "11px 14px" }}>Export CSV</a>}
        </div>
        {error && <div style={errorBox}>{error}</div>}
        <section style={{ ...card, padding: 10, overflowX: "auto", opacity: busy && rows ? 0.6 : 1 }}>
          {!rows ? (
            !error && <div style={{ ...sectionSub, padding: 20 }}>Loading…</div>
          ) : !rows.length ? (
            <div style={{ ...sectionSub, padding: "30px 20px", textAlign: "center" }}>
              {q || status || range !== "all" ? "Nothing matches these filters." : "No Super Chats yet."}
            </div>
          ) : (
            <table style={{ width: "100%", minWidth: 720, borderCollapse: "collapse", font: "400 13px/1.45 'Space Grotesk'", color: "#DDE2EB" }}>
              <thead>
                <tr>
                  <th style={th}>Date</th><th style={th}>Sender</th><th style={{ ...th, textAlign: "right" }}>Amount</th>
                  <th style={th}>Tier</th><th style={th}>Message</th><th style={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ ...td, whiteSpace: "nowrap", color: "#9AA3B2" }} title={`${r.local_at} India time`}>
                      {new Date(r.at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "2-digit", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                    </td>
                    <td style={{ ...td, fontWeight: 600, maxWidth: 150, overflowWrap: "anywhere" }}>{r.is_anonymous || !r.sender_name ? "Anonymous" : r.sender_name}</td>
                    <td style={{ ...td, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums", textDecoration: r.status === "refunded" ? "line-through" : "none" }}>{rupees(r.amount)}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, marginRight: 7, background: r.tier_color ?? "#6B7385" }} />
                      {r.tier_name ?? "–"}
                    </td>
                    <td style={{ ...td, overflowWrap: "anywhere" }}>
                      {r.message || <span style={{ color: "#6B7385" }}>No message</span>}
                      {r.razorpay_payment_id && <div style={{ marginTop: 4, font: "400 10.5px/1 'JetBrains Mono'", color: "#6B7385", userSelect: "all" }}>{r.razorpay_payment_id}</div>}
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap", color: STATUS[r.status].color }}>{STATUS[r.status].label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {next && (
            <button disabled={busy} onClick={() => load(next)} style={{ ...control, cursor: "pointer", alignSelf: "center" }}>
              {busy ? "Loading…" : "Load more"}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
