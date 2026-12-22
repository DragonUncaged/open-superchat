"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useDashboard } from "@/components/dashboard/api";
import DashboardHeader, { type Me } from "@/components/dashboard/DashboardHeader";
import BoardClient from "@/components/overlay/BoardClient";
import OverlayClient from "@/components/overlay/OverlayClient";
import { OVERLAY_MODES, POSITIONS, overlayQuery, parseOverlayOptions, type OverlayMode, type OverlayOptions, type OverlayPosition } from "@/lib/overlay-options";
import { type FeedRow, type ModerationAction, canModerate, rgba } from "@/lib/alert";
import { formatINR } from "@/lib/tiers";

// Live feed + moderation (design.md §4.4): incoming Super Chats as tier-coloured
// rows with Approve / Skip / Hide / Replay, a "held for approval" section, the
// overlay URL, a test-alert button and a live preview of the overlay.

type Feed = {
  items: FeedRow[];
  held: FeedRow[];
  queued: number;
  moderation: { mode: "auto" | "approve" | "hold_below"; holdBelow: number | null };
  me: Me;
};
type OverlayInfo = { token: string; path: string; resettable: boolean };

const REFRESH_MS = 4000;
const TEST_AMOUNTS = [29, 200, 1000, 10000];

const card: CSSProperties = {
  background: "#14171F",
  border: "1px solid #262B36",
  borderRadius: 16,
  padding: 20,
  display: "flex",
  flexDirection: "column",
  gap: 14,
};
const sectionTitle: CSSProperties = { font: "700 15px/1.2 'Space Grotesk'", color: "#F2F4F8" };
const sectionSub: CSSProperties = { font: "400 12px/1.5 'Space Grotesk'", color: "#6B7385" };
const smallBtn: CSSProperties = {
  cursor: "pointer",
  borderRadius: 9,
  padding: "7px 11px",
  font: "600 11.5px/1 'Space Grotesk'",
  background: "transparent",
  border: "1px solid #2A303C",
  color: "#9AA3B2",
  whiteSpace: "nowrap",
};

const MODE_INFO: Record<OverlayMode, { label: string; help: string }> = {
  alert: { label: "Alert", help: "One big card at a time, with sound. Bigger tiers stay longer." },
  ticker: { label: "Ticker", help: "A slim strip of recent Super Chats, each pinned for its tier's full time. Use it alongside the alert overlay." },
  wall: { label: "Wall", help: "A column of pinned Super Chats, each up for its tier's full time. Use it alongside the alert overlay." },
};

const ACTIONS: { action: ModerationAction; label: string; tone: string }[] = [
  { action: "approve", label: "Approve", tone: "#00C853" },
  { action: "skip", label: "Skip", tone: "#9AA3B2" },
  { action: "replay", label: "Replay", tone: "#B4A3FF" },
  { action: "hide", label: "Hide", tone: "#FF7B7B" },
];

function statusBadge(r: FeedRow): { label: string; color: string } {
  switch (r.status) {
    case "paid":
      return { label: "Held", color: "#FFC400" };
    case "approved":
      return { label: "Queued", color: "#B4A3FF" };
    case "shown":
      if (r.dismissed_at && !r.shown_at) return { label: "Skipped", color: "#6B7385" };
      if (r.dismissed_at) return { label: "Taken down", color: "#6B7385" };
      return { label: "Shown", color: "#00C853" };
    case "hidden":
      return { label: "Hidden", color: "#FF7B7B" };
    case "refunded":
      return { label: "Refunded", color: "#FF7B7B" };
  }
}

// Offer only what the server will accept (same table as /api/moderate), and
// don't offer Skip for something already off screen.
function actionsFor(r: FeedRow) {
  return ACTIONS.filter(
    (a) => canModerate(a.action, r.status) && !(a.action === "skip" && r.dismissed_at)
  );
}

function ago(iso: string | null): string {
  if (!iso) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function modeLabel(m: Feed["moderation"]): string {
  if (m.mode === "approve") return "Approve first — every Super Chat waits for you here";
  if (m.mode === "hold_below") return `Hold below ₹${formatINR(m.holdBelow ?? 0)} — smaller ones wait here`;
  return "Auto-show — paid Super Chats go straight to the overlay";
}

function FeedItem({
  row,
  canAct,
  busy,
  onAction,
}: {
  row: FeedRow;
  canAct: boolean;
  busy: boolean;
  onAction: (row: FeedRow, action: ModerationAction) => void;
}) {
  const c = row.tier_color || "#7C5CFF";
  const badge = statusBadge(row);
  const name = row.is_anonymous || !row.sender_name ? "Anonymous" : row.sender_name;
  const muted = row.status === "hidden" || row.status === "refunded";
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        gap: 12,
        padding: "12px 14px 12px 18px",
        borderRadius: 12,
        background: `linear-gradient(90deg, ${rgba(c, 0.1)}, #1C2029 40%)`,
        border: `1px solid ${rgba(c, 0.32)}`,
        opacity: muted ? 0.55 : 1,
        animation: "feedIn .2s ease-out",
      }}
    >
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, borderRadius: "12px 0 0 12px", background: c, boxShadow: `0 0 16px ${rgba(c, 0.6)}` }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ font: "600 13.5px/1.2 'Space Grotesk'", color: "#F2F4F8" }}>{name}</span>
          <span style={{ font: "700 13px/1 'JetBrains Mono'", color: "#fff", background: rgba(c, 0.85), borderRadius: 999, padding: "4px 9px" }}>
            ₹{formatINR(row.amount / 100)}
          </span>
          <span style={{ font: "700 9.5px/1 'JetBrains Mono'", letterSpacing: ".08em", textTransform: "uppercase", color: badge.color, border: `1px solid ${rgba(badge.color, 0.45)}`, borderRadius: 999, padding: "3px 8px" }}>
            {badge.label}
          </span>
          <span style={{ font: "500 11px/1 'JetBrains Mono'", color: "#545C6B" }} title={row.paid_at ?? row.created_at}>
            {ago(row.paid_at ?? row.created_at)}
          </span>
        </div>
        {row.message ? (
          <div style={{ marginTop: 6, font: "400 13.5px/1.5 'Space Grotesk'", color: "#DDE2EB", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {row.message}
          </div>
        ) : (
          <div style={{ marginTop: 6, font: "italic 400 12.5px/1.5 'Space Grotesk'", color: "#545C6B" }}>No message</div>
        )}
        {row.razorpay_payment_id && (
          <div style={{ marginTop: 6, font: "400 10.5px/1 'JetBrains Mono'", color: "#454C5A", userSelect: "all" }}>
            {row.razorpay_payment_id}
          </div>
        )}
      </div>
      {canAct && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: "none" }}>
          {actionsFor(row).map((a) => (
            <button
              key={a.action}
              disabled={busy}
              onClick={() => onAction(row, a.action)}
              style={{ ...smallBtn, color: a.tone, borderColor: rgba(a.tone, 0.35), opacity: busy ? 0.5 : 1 }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FeedClient() {
  const { demo, base, tipHref, accepting, fetch } = useDashboard();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<OverlayInfo | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [overlayError, setOverlayError] = useState("");
  const [resetStep, setResetStep] = useState<"idle" | "sure" | "busy">("idle");
  const [opts, setOpts] = useState<OverlayOptions>(() => parseOverlayOptions(() => null));
  const [testState, setTestState] = useState<{ busy: boolean; msg: string }>({ busy: false, msg: "" });

  const isAdmin = feed?.me.role === "admin";

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/superchats", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setFeed(d);
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load the feed");
    }
  }, [fetch]);

  // Poll while the tab is visible; catch up immediately when it comes back.
  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    const onVis = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/overlay/url", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (r.ok) setOverlay(d);
        else setOverlayError(d.error || "Could not load the overlay link");
      })
      .catch(() => setOverlayError("Could not load the overlay link"));
  }, [isAdmin, fetch]);

  async function resetLink() {
    if (resetStep === "idle") return setResetStep("sure");
    setResetStep("busy");
    setOverlayError("");
    try {
      const res = await fetch("/api/overlay/url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not reset the link");
      setOverlay(d);
    } catch (e) {
      setOverlayError(e instanceof Error ? e.message : "Could not reset the link");
    } finally {
      setResetStep("idle");
    }
  }

  async function moderate(row: FeedRow, action: ModerationAction) {
    setBusyId(row.id);
    setActionError("");
    try {
      const res = await fetch("/api/moderate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, action }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not update that Super Chat");
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not update that Super Chat");
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function fireTest(amount: number) {
    setTestState({ busy: true, msg: "" });
    try {
      const res = await fetch("/api/test-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not fire the test alert");
      setTestState({ busy: false, msg: `${d.alert?.tierName ?? "Test"} test alert sent — watch your overlay` });
    } catch (e) {
      setTestState({ busy: false, msg: e instanceof Error ? e.message : "Could not fire the test alert" });
    }
  }

  async function copyUrl() {
    if (!overlay?.path) return;
    try {
      await navigator.clipboard.writeText(origin + overlay.path + overlayQuery(opts));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy the overlay URL", origin + overlay.path + overlayQuery(opts));
    }
  }

  const maskedUrl =
    overlay?.path && overlay.token
      ? `${origin}/overlay?token=${overlay.token.slice(0, 4)}…${overlay.token.slice(-4)}${overlayQuery(opts)}`
      : "";
  const held = feed?.held ?? [];
  const items = (feed?.items ?? []).filter((r) => r.status !== "paid"); // held ones live above

  return (
    <div style={{ minHeight: "100dvh", background: "#0B0D12", padding: "0 16px 60px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <DashboardHeader active="feed" title="Live feed" me={feed?.me ?? null} />

        {/* Overlay: URL, test alert, live preview */}
        <section style={card}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div>
              <div style={sectionTitle}>OBS overlay</div>
              <div style={sectionSub}>
                Add the URL as a Browser Source at 1920×1080. {MODE_INFO[opts.mode].help}
              </div>
            </div>
            {feed && (
              <span style={{ font: "600 10.5px/1 'JetBrains Mono'", color: feed.queued ? "#B4A3FF" : "#545C6B" }}>
                {feed.queued} queued for the overlay
              </span>
            )}
          </div>

          {!feed ? null : !isAdmin ? (
            <div style={sectionSub}>The overlay URL and test alerts are admin-only.</div>
          ) : !overlay && overlayError ? (
            <div style={{ ...sectionSub, color: "#FFC400" }}>{overlayError}</div>
          ) : (
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {OVERLAY_MODES.map((m) => (
                    <button
                      key={m}
                      aria-pressed={opts.mode === m}
                      onClick={() => setOpts(parseOverlayOptions((k) => (k === "mode" ? m : null)))}
                      style={{ ...smallBtn, ...(opts.mode === m ? { background: "rgba(124,92,255,.18)", border: "1px solid #7C5CFF", color: "#F2F4F8" } : {}) }}
                    >
                      {MODE_INFO[m].label}
                    </button>
                  ))}
                  <select
                    aria-label="Position"
                    value={opts.position}
                    onChange={(e) => setOpts({ ...opts, position: e.target.value as OverlayPosition })}
                    style={{ ...smallBtn, background: "#1C2029", color: "#F2F4F8" }}
                  >
                    {POSITIONS[opts.mode].map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", font: "500 12px/1.4 'Space Grotesk'", color: "#9AA3B2" }}>
                  {opts.mode === "alert" ? (
                    <>
                      <label><input type="checkbox" checked={opts.sound} onChange={(e) => setOpts({ ...opts, sound: e.target.checked })} /> Sound</label>
                      <label>
                        Only alert from ₹{" "}
                        <input
                          type="number" min={0} step={1} value={opts.min || ""} placeholder="any"
                          onChange={(e) => setOpts({ ...opts, min: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          style={{ width: 76, background: "#1C2029", border: "1px solid #262B36", borderRadius: 8, padding: "6px 8px", color: "#F2F4F8" }}
                        />
                      </label>
                    </>
                  ) : (
                    <label>
                      <input type="checkbox" checked={opts.solo} onChange={(e) => setOpts({ ...opts, solo: e.target.checked })} /> I don&apos;t use the alert overlay
                    </label>
                  )}
                </div>
                {demo ? (
                  <div style={sectionSub}>
                    A real account has a private link here to paste into OBS. In the demo, the preview is your stream:{" "}
                    <Link href={tipHref} style={{ color: "#B4A3FF" }}>send yourself a Super Chat</Link> and watch it arrive.
                  </div>
                ) : (<>
                <div style={{ display: "flex", gap: 8 }}>
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: "#1C2029",
                      border: "1px solid #262B36",
                      borderRadius: 10,
                      padding: "10px 12px",
                      font: "500 12px/1.2 'JetBrains Mono'",
                      color: "#9AA3B2",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title="The token is hidden here; Copy gives you the full URL"
                  >
                    {maskedUrl || "Loading…"}
                  </div>
                  <button
                    onClick={copyUrl}
                    disabled={!overlay?.path}
                    style={{ ...smallBtn, padding: "10px 14px", background: copied ? "rgba(0,200,83,.12)" : "#7C5CFF", border: "none", color: "#fff", font: "700 12px/1 'Space Grotesk'" }}
                  >
                    {copied ? "Copied ✓" : "Copy overlay URL"}
                  </button>
                </div>
                <div style={sectionSub}>
                  Treat it like a password: anyone with this URL can watch and trigger your alerts.{" "}
                  {!overlay ? null : !overlay.resettable ? (
                    <>If it leaks, change <code>OVERLAY_TOKEN</code>.</>
                  ) : (
                    <>
                      If it leaks,{" "}
                      <button
                        onClick={resetLink}
                        onBlur={() => resetStep === "sure" && setResetStep("idle")}
                        disabled={resetStep === "busy"}
                        style={{ background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit", textDecoration: "underline", color: resetStep === "sure" ? "#FF7B7B" : "#B4A3FF" }}
                      >
                        {resetStep === "sure" ? "yes, reset it (OBS needs the new link)" : resetStep === "busy" ? "resetting…" : "reset the link"}
                      </button>
                      .
                    </>
                  )}
                  {overlayError && <div style={{ color: "#FF7B7B" }}>{overlayError}</div>}
                </div>
                </>)}
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ font: "600 11.5px/1 'Space Grotesk'", color: "#9AA3B2" }}>Fire a test alert:</span>
                  {TEST_AMOUNTS.map((a) => (
                    <button key={a} disabled={testState.busy} onClick={() => fireTest(a)} style={{ ...smallBtn, font: "700 12px/1 'JetBrains Mono'", color: "#F2F4F8" }}>
                      ₹{formatINR(a)}
                    </button>
                  ))}
                </div>
                {testState.msg && <div style={{ ...sectionSub, color: "#9AA3B2" }}>{testState.msg}</div>}
              </div>
              <div
                style={{
                  flex: "1 1 360px",
                  aspectRatio: "16 / 9",
                  borderRadius: 12,
                  overflow: "hidden",
                  border: "1px solid #262B36",
                  backgroundColor: "#11141A",
                  backgroundImage:
                    "linear-gradient(45deg, #171A21 25%, transparent 25%), linear-gradient(-45deg, #171A21 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #171A21 75%), linear-gradient(-45deg, transparent 75%, #171A21 75%)",
                  backgroundSize: "20px 20px",
                  backgroundPosition: "0 0, 0 10px, 10px -10px, -10px 0",
                  position: "relative",
                }}
              >
                {overlay?.token && (opts.mode === "alert" ? (
                  <OverlayClient token={overlay.token} preview={!demo} sound={demo && opts.sound} position={opts.position} min={opts.min} showStatus />
                ) : (
                  <BoardClient token={overlay.token} mode={opts.mode} position={opts.position} solo={demo} showStatus />
                ))}
                <span style={{ position: "absolute", top: 8, left: 10, font: "600 9px/1 'JetBrains Mono'", letterSpacing: ".12em", color: "#454C5A" }}>
                  LIVE PREVIEW
                </span>
              </div>
            </div>
          )}
        </section>

        {loadError && (
          <div style={{ font: "500 12.5px/1.5 'Space Grotesk'", color: "#FF7B7B", background: "rgba(255,82,82,.08)", border: "1px solid rgba(255,82,82,.3)", borderRadius: 10, padding: "10px 12px" }}>
            {loadError}
          </div>
        )}
        {actionError && <div style={{ font: "500 12px/1.4 'Space Grotesk'", color: "#FF7B7B" }}>{actionError}</div>}

        {/* Held for approval */}
        {feed && (feed.moderation.mode !== "auto" || held.length > 0) && (
          <section style={{ ...card, borderColor: held.length ? "rgba(255,196,0,.35)" : "#262B36" }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div>
                <div style={sectionTitle}>Held for approval {held.length ? `(${held.length})` : ""}</div>
                <div style={sectionSub}>
                  {modeLabel(feed.moderation)} · <Link href={`${base}/settings`} style={{ color: "#9AA3B2" }}>change</Link>
                </div>
              </div>
            </div>
            {held.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {held.map((r) => (
                  <FeedItem key={r.id} row={r} canAct={isAdmin} busy={busyId === r.id} onAction={moderate} />
                ))}
              </div>
            ) : (
              <div style={sectionSub}>Nothing waiting.</div>
            )}
          </section>
        )}

        {/* Feed */}
        <section style={card}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
            <div style={sectionTitle}>Recent Super Chats</div>
            <span style={{ font: "600 10.5px/1 'JetBrains Mono'", color: "#545C6B" }}>live · refreshes every {REFRESH_MS / 1000}s</span>
          </div>
          {!feed && !loadError && <div style={sectionSub}>Loading…</div>}
          {feed && !items.length && (
            <div style={{ ...sectionSub, padding: "18px 0", textAlign: "center" }}>
              No Super Chats yet.
              {accepting && (
                <> Share your <a href={tipHref} target="_blank" rel="noopener" style={{ color: "#9AA3B2" }}>tip page</a>.</>
              )}
              {isAdmin && " Fire a test alert above to check the overlay."}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {items.map((r) => (
              <FeedItem key={r.id} row={r} canAct={isAdmin} busy={busyId === r.id} onAction={moderate} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
