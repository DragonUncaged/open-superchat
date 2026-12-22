"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  type Tier,
  tierForAmount,
  tierThatFits,
  messageLength,
  formatINR,
  MAX_AMOUNT,
  SLIDER_MAX,
} from "@/lib/tiers";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      close: () => void;
      on: (event: string, cb: (resp: unknown) => void) => void;
    };
  }
}

export type TipProfile = {
  displayName: string;
  handle: string | null;
  tagline: string | null;
  accent: string;
  presets: number[];
  minAmount: number;
  isLive: boolean;
  platform: boolean; // many creators on this site, vs one self-hosted creator
  verified: boolean;
  accepting: boolean; // false: this creator can't be paid yet
};

// "unconfirmed": Razorpay took the money (Checkout's success handler fired) but
// /api/verify couldn't confirm it. Never shown as "failed": that screen tells
// the viewer nothing was deducted and invites them to pay a second time.
type Status = "idle" | "processing" | "success" | "failed" | "unconfirmed";

function rgba(hex: string, a: number): string {
  const x = hex.replace("#", "");
  const r = parseInt(x.slice(0, 2), 16);
  const g = parseInt(x.slice(2, 4), 16);
  const b = parseInt(x.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// Deterministic confetti field (28 pieces, tier palette)
const CONFETTI_COLORS = ["#2196F3", "#00C853", "#FFC400", "#FF6D00", "#F50057", "#D50000", "#7C5CFF", "#00B8D4"];
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: ((i * 37) % 100) + "%",
  size: 5 + (i % 4) * 2 + "px",
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  radius: i % 3 === 0 ? "50%" : "2px",
  dur: (1.6 + (i % 5) * 0.22).toFixed(2) + "s",
  delay: ((i % 7) * 0.12).toFixed(2) + "s",
}));

let checkoutScript: Promise<boolean> | null = null;
function loadCheckout(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  if (!checkoutScript) {
    checkoutScript = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => resolve(true);
      s.onerror = () => {
        checkoutScript = null;
        resolve(false);
      };
      document.body.appendChild(s);
    });
  }
  return checkoutScript;
}

export default function TipPage({
  profile,
  tiers,
  demoPay,
}: {
  profile: TipProfile;
  tiers: Tier[];
  // /demo only: stands in for the order, Razorpay Checkout and verification.
  demoPay?: (chat: { amount: number; message: string; name: string; anonymous: boolean }) => Promise<{ held: boolean; paymentId: string }>;
}) {
  const [amount, setAmountRaw] = useState(100);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [confirming, setConfirming] = useState(false); // Checkout done, /api/verify in flight
  const [held, setHeld] = useState(false); // paid, waiting for the creator's approval
  const [paymentRef, setPaymentRef] = useState("");
  const [debug, setDebug] = useState(false);
  const completedRef = useRef(false);

  useEffect(() => {
    setDebug(new URLSearchParams(window.location.search).has("debug"));
  }, []);

  const accent = profile.accent;
  const channelInitial = profile.displayName.trim()
    ? profile.displayName.trim()[0].toUpperCase()
    : "★";

  const d = useMemo(() => {
    const tier = tierForAmount(amount, tiers);
    const len = messageLength(message);
    const over = len > tier.max_message;
    const belowMin = amount < profile.minAmount;
    let nudgeText = "";
    if (over) {
      const fit = tierThatFits(len, tiers);
      if (fit) {
        nudgeText = `Add ₹${formatINR(fit.min_amount - amount)} to unlock ${fit.max_message} characters and keep your full message`;
      } else {
        const maxChars = Math.max(...tiers.map((t) => t.max_message));
        nudgeText = `Trim your message — ${maxChars} characters is the maximum`;
      }
    }
    const tc = tier.color;
    return {
      tier,
      len,
      over,
      belowMin,
      nudgeText,
      payDisabled: belowMin || over || !profile.accepting,
      tc,
      tierTint: rgba(tc, 0.14),
      tierTintStrong: rgba(tc, 0.28),
      tierBorder: rgba(tc, 0.5),
      tierGlow: rgba(tc, 0.55),
      isHighTier: tier.min_amount >= 1000,
      previewShadow:
        tier.min_amount >= 1000
          ? `0 0 30px ${rgba(tc, 0.35)}, 0 8px 22px rgba(0,0,0,.45)`
          : "0 6px 18px rgba(0,0,0,.4)",
    };
  }, [amount, message, tiers, profile.minAmount, profile.accepting]);

  const previewName = anonymous ? "Anonymous" : name.trim() || "You";
  const previewInitial = anonymous ? "?" : name.trim() ? name.trim()[0].toUpperCase() : "★";
  const previewMsg = message.trim() || "Your message appears here…";
  const previewMsgColor = message.trim() ? "#DDE2EB" : "#8A93A3";
  const sliderPct =
    Math.max(0, Math.min(100, ((amount - profile.minAmount) / (SLIDER_MAX - profile.minAmount)) * 100)) + "%";
  const counterColor = d.over
    ? "#FF5252"
    : d.len > d.tier.max_message * 0.85
      ? "#FFC400"
      : "#6B7385";
  const payText = !profile.accepting
    ? "Not accepting Super Chats yet"
    : d.belowMin
      ? `Enter at least ₹${formatINR(profile.minAmount)}`
      : d.over
        ? "Message too long for this tier"
        : `Send ₹${formatINR(amount)} Super Chat  →`;

  function setAmount(v: number | string) {
    let n = Math.round(Number(v) || 0);
    if (n < 0) n = 0;
    if (n > MAX_AMOUNT) n = MAX_AMOUNT;
    setAmountRaw(n);
  }

  async function pay() {
    if (d.payDisabled || status === "processing") return;
    completedRef.current = false;
    setConfirming(false);
    setHeld(false);
    setPaymentRef("");
    setStatus("processing");
    if (demoPay) {
      const sent = await demoPay({ amount, message, name, anonymous });
      setHeld(sent.held);
      setPaymentRef(sent.paymentId);
      setStatus("success");
      return;
    }
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          message,
          name: anonymous ? null : name.trim() || null,
          anonymous,
          handle: profile.platform ? profile.handle : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create the order");
      if (!(await loadCheckout()) || !window.Razorpay) {
        throw new Error("Razorpay Checkout failed to load");
      }
      const rzp = new window.Razorpay({
        key: data.keyId,
        order_id: data.orderId,
        name: profile.displayName,
        description: `${data.tierName} Super Chat`,
        prefill: anonymous || !name.trim() ? {} : { name: name.trim() },
        theme: { color: d.tc },
        // Checkout only calls this once Razorpay has the money. From here on a
        // failure means "couldn't confirm yet", never "payment failed".
        handler: (resp: unknown) => {
          completedRef.current = true;
          const pid = (resp as { razorpay_payment_id?: unknown } | null)?.razorpay_payment_id;
          setPaymentRef(typeof pid === "string" ? pid : "");
          setConfirming(true);
          void (async () => {
            try {
              const v = await fetch("/api/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(resp),
              });
              const body = (await v.json().catch(() => ({}))) as { status?: unknown };
              if (v.ok) {
                setHeld(body.status === "paid");
                setStatus("success");
              } else {
                setStatus("unconfirmed");
              }
            } catch {
              setStatus("unconfirmed");
            }
          })();
        },
        modal: {
          ondismiss: () => {
            if (!completedRef.current) setStatus("idle");
          },
        },
      });
      rzp.on("payment.failed", () => {
        completedRef.current = true;
        try {
          rzp.close();
        } catch {}
        setStatus("failed");
      });
      rzp.open();
    } catch {
      setStatus("failed");
    }
  }

  const chips = profile.presets.map((v) => {
    const sel = amount === v;
    return {
      value: v,
      label: "₹" + formatINR(v),
      bg: sel ? d.tierTint : "#1C2029",
      color: sel ? "#fff" : "#9AA3B2",
      border: sel ? d.tc : "#262B36",
    };
  });

  const stateChips: { label: string; s: Status }[] = [
    { label: "Default", s: "idle" },
    { label: "Processing", s: "processing" },
    { label: "Success", s: "success" },
    { label: "Failed", s: "failed" },
    { label: "Unconfirmed", s: "unconfirmed" },
  ];

  // ── shared building blocks ────────────────────────────────────────────────

  const streamCard = (compact: boolean) => (
    <div
      style={{
        position: "absolute",
        left: compact ? 11 : 12,
        bottom: compact ? 11 : 12,
        right: compact ? 11 : 12,
        overflow: "hidden",
        borderRadius: 12,
        padding: compact ? "9px 11px 9px 14px" : "10px 12px 10px 15px",
        background: "linear-gradient(160deg, rgba(23,27,36,.95), rgba(14,17,23,.95))",
        border: `1px solid ${d.tierBorder}`,
        boxShadow: d.previewShadow,
        transition: "all .25s ease",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 4,
          background: d.tc,
          boxShadow: `0 0 24px ${d.tierGlow}`,
          transition: "all .25s ease",
        }}
      />
      {d.isHighTier && (
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: compact ? 42 : 46, pointerEvents: "none" }}>
          <div
            style={{
              position: "absolute",
              top: -18,
              bottom: -18,
              width: "30%",
              background: `linear-gradient(90deg, transparent, ${d.tierTintStrong}, transparent)`,
              animation: "shimmer 3.6s ease-in-out infinite",
            }}
          />
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
        <div
          style={{
            width: compact ? 24 : 26,
            height: compact ? 24 : 26,
            borderRadius: "50%",
            background: "#1C2029",
            border: `2px solid ${d.tc}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            font: `700 ${compact ? 10 : 11}px/1 'Space Grotesk'`,
            color: "#fff",
            flex: "none",
            transition: "border-color .25s ease",
          }}
        >
          {previewInitial}
        </div>
        <span style={{ font: `600 ${compact ? 12 : 12.5}px/1.2 'Space Grotesk'`, color: "#fff", textShadow: "0 1px 4px rgba(0,0,0,.85)" }}>
          {previewName}
        </span>
        <span style={{ marginLeft: "auto", font: `700 ${compact ? 16 : 17}px/1 'JetBrains Mono'`, color: "#fff", textShadow: "0 1px 4px rgba(0,0,0,.85)" }}>
          ₹{formatINR(amount)}
        </span>
      </div>
      <div
        style={{
          marginTop: compact ? 5 : 6,
          font: `400 ${compact ? 11.5 : 12}px/1.4 'Space Grotesk'`,
          color: previewMsgColor,
          textShadow: "0 1px 4px rgba(0,0,0,.85)",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {previewMsg}
      </div>
    </div>
  );

  const gameFrame = (compact: boolean) => (
    <div
      style={{
        position: "relative",
        borderRadius: 16,
        overflow: "hidden",
        border: "1px solid #23262c",
        background: "repeating-linear-gradient(135deg, #15171b 0 22px, #1d2025 22px 44px)",
        // Desktop: fill the column, so no dead space is left under the profile.
        ...(compact ? { aspectRatio: "16 / 9" } : { flex: "1 1 auto", minHeight: 200 }),
      }}
    >
      <span
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          font: "500 10px/1 'JetBrains Mono'",
          color: "#6B7385",
          letterSpacing: ".16em",
        }}
      >
        ON-STREAM PREVIEW
      </span>
      {profile.isLive && (
        <span
          style={{
            position: "absolute",
            top: compact ? 10 : 11,
            left: compact ? 10 : 11,
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            background: "rgba(0,0,0,.55)",
            borderRadius: 999,
            padding: "4px 9px",
            font: "700 9px/1 'JetBrains Mono'",
            color: "#FF5252",
            letterSpacing: ".1em",
          }}
        >
          <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#FF5252", animation: "livePulse 1.6s ease-out infinite" }} />
          LIVE
        </span>
      )}
      {streamCard(compact)}
    </div>
  );

  const avatarBlock = (size: number) => (
    <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
      {profile.isLive && (
        <span
          style={{
            position: "absolute",
            inset: -3,
            borderRadius: "50%",
            border: `2px solid ${accent}`,
            animation: "ringPulse 1.8s ease-out infinite",
          }}
        />
      )}
      <div
        style={{
          position: "relative",
          width: size,
          height: size,
          borderRadius: "50%",
          background: `linear-gradient(150deg, ${accent}, #0E1117)`,
          border: "2px solid #14171F",
          boxShadow: `0 0 ${size >= 50 ? 18 : 16}px ${rgba(accent, 0.5)}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          font: `700 ${size >= 50 ? 20 : 18}px/1 'Space Grotesk'`,
          color: "#fff",
        }}
      >
        {channelInitial}
      </div>
    </div>
  );

  const channelIdentity = (nameSize: number) => (
    <div style={{ minWidth: 0, flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ font: `700 ${nameSize}px/1.1 'Space Grotesk'`, letterSpacing: "-0.01em" }}>{profile.displayName}</span>
        {profile.verified && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: nameSize >= 18 ? 15 : 14,
              height: nameSize >= 18 ? 15 : 14,
              borderRadius: "50%",
              background: accent,
              color: "#0B0D12",
              font: `700 ${nameSize >= 18 ? 10 : 9}px/1 'Space Grotesk'`,
            }}
          >
            ✓
          </span>
        )}
      </div>
      <div
        style={{
          font: `400 ${nameSize >= 18 ? 11.5 : 11}px/1.4 'Space Grotesk'`,
          color: "#6B7385",
          marginTop: nameSize >= 18 ? 3 : 2,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {profile.tagline}
      </div>
    </div>
  );

  const amountHero = (fontSize: number) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div
        style={{
          font: `700 ${fontSize}px/1 'JetBrains Mono'`,
          color: d.tc,
          letterSpacing: "-0.02em",
          transition: "color .25s ease",
          textShadow: `0 0 30px ${d.tierGlow}`,
        }}
      >
        ₹{formatINR(amount)}
      </div>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "5px 12px",
          borderRadius: 999,
          background: d.tierTint,
          border: `1px solid ${d.tierBorder}`,
          font: "700 10.5px/1 'JetBrains Mono'",
          letterSpacing: ".06em",
          textTransform: "uppercase",
          color: d.tc,
          transition: "all .25s ease",
          whiteSpace: "nowrap",
          flex: "none",
        }}
      >
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: d.tc, boxShadow: `0 0 8px ${d.tc}` }} />
        {d.tier.name}
      </span>
    </div>
  );

  const chipsGrid = (padY: number) => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
      {chips.map((c) => (
        <button
          key={c.value}
          onClick={() => setAmount(c.value)}
          style={{
            cursor: "pointer",
            borderRadius: 11,
            padding: `${padY}px 4px`,
            font: "700 14px/1 'JetBrains Mono'",
            background: c.bg,
            color: c.color,
            border: `1px solid ${c.border}`,
            transition: "all .18s ease",
          }}
        >
          {c.label}
        </button>
      ))}
    </div>
  );

  const sliderBlock = (
    <div>
      <input
        type="range"
        min={profile.minAmount}
        max={SLIDER_MAX}
        step={1}
        value={Math.min(amount, SLIDER_MAX)}
        onInput={(e) => setAmount((e.target as HTMLInputElement).value)}
        style={{
          width: "100%",
          margin: "2px 0 5px",
          background: `linear-gradient(to right, ${d.tc} ${sliderPct}, #262B36 ${sliderPct})`,
        }}
      />
      <div style={{ display: "flex", justifyContent: "space-between", font: "500 11px/1 'JetBrains Mono'", color: "#8A93A5" }}>
        <span>₹{formatINR(profile.minAmount)} min</span>
        <span>₹{formatINR(SLIDER_MAX)} max</span>
      </div>
    </div>
  );

  const customAmount = (padY: number) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        background: "#1C2029",
        border: "1px solid #262B36",
        borderRadius: 12,
        padding: "0 14px",
      }}
    >
      <span style={{ font: "700 15px/1 'JetBrains Mono'", color: "#6B7385" }}>₹</span>
      <input
        type="number"
        value={amount || ""}
        onInput={(e) => setAmount((e.target as HTMLInputElement).value)}
        placeholder="Custom amount"
        style={{
          flex: 1,
          border: "none",
          outline: "none",
          background: "transparent",
          color: "#F2F4F8",
          font: "700 15px/1 'JetBrains Mono'",
          padding: `${padY}px 0`,
          minWidth: 0,
        }}
      />
    </div>
  );

  const messageBlock = (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
        <span style={{ font: "600 11.5px/1 'Space Grotesk'", color: "#9AA3B2" }}>Your message</span>
        <span style={{ font: "700 10.5px/1 'JetBrains Mono'", color: counterColor, transition: "color .2s ease" }}>
          {d.len}/{d.tier.max_message}
        </span>
      </div>
      <textarea
        value={message}
        onInput={(e) => setMessage((e.target as HTMLTextAreaElement).value)}
        placeholder={`Say something to ${profile.displayName}…`}
        rows={2}
        style={{
          width: "100%",
          resize: "none",
          background: "#1C2029",
          border: `1px solid ${d.over ? "#FF5252" : "#262B36"}`,
          borderRadius: 12,
          padding: "11px 13px",
          color: "#F2F4F8",
          font: "400 13.5px/1.5 'Space Grotesk'",
          outline: "none",
          transition: "border-color .2s ease",
          display: "block",
        }}
      />
      {!!d.nudgeText && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 7,
            marginTop: 8,
            padding: "8px 11px",
            borderRadius: 10,
            background: "rgba(255,196,0,.1)",
            border: "1px solid rgba(255,196,0,.28)",
          }}
        >
          <span style={{ font: "700 12px/1 'JetBrains Mono'", color: "#FFC400" }}>↑</span>
          <span style={{ font: "500 11.5px/1.4 'Space Grotesk'", color: "#FFD54A" }}>{d.nudgeText}</span>
        </div>
      )}
    </div>
  );

  const nameAnonRow = (padY: number) => (
    <div style={{ display: "flex", gap: 9 }}>
      <input
        type="text"
        value={name}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
        placeholder="Your name"
        disabled={anonymous}
        style={{
          flex: 1,
          minWidth: 0,
          background: "#1C2029",
          border: "1px solid #262B36",
          borderRadius: 12,
          padding: `${padY}px 13px`,
          color: anonymous ? "#4A5262" : "#F2F4F8",
          font: "500 13.5px/1 'Space Grotesk'",
          outline: "none",
        }}
      />
      <button
        onClick={() => setAnonymous(!anonymous)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          cursor: "pointer",
          borderRadius: 12,
          padding: "0 13px",
          border: `1px solid ${anonymous ? accent : "#262B36"}`,
          background: anonymous ? rgba(accent, 0.14) : "#1C2029",
          color: anonymous ? "#fff" : "#9AA3B2",
          font: "600 11.5px/1 'Space Grotesk'",
          transition: "all .18s ease",
          whiteSpace: "nowrap",
        }}
      >
        <span
          style={{
            width: 32,
            height: 19,
            borderRadius: 999,
            background: anonymous ? accent : "#3A414D",
            position: "relative",
            transition: "background .18s ease",
            flex: "none",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: 2,
              left: anonymous ? 15 : 2,
              width: 15,
              height: 15,
              borderRadius: "50%",
              background: "#fff",
              transition: "left .18s ease",
            }}
          />
        </span>
        Anonymous
      </button>
    </div>
  );

  const payButton = (padY: number) => (
    <button
      onClick={pay}
      style={{
        width: "100%",
        cursor: d.payDisabled ? "not-allowed" : "pointer",
        border: "none",
        borderRadius: 14,
        padding: padY,
        font: "700 15px/1 'Space Grotesk'",
        background: d.payDisabled ? "#20242E" : d.tc,
        color: d.payDisabled ? "#545C6B" : "#fff",
        boxShadow: d.payDisabled ? "none" : `0 0 30px ${rgba(d.tc, 0.5)}, 0 8px 22px rgba(0,0,0,.4)`,
        transition: "all .25s ease",
      }}
    >
      {payText}
    </button>
  );

  const stateChipsRow = debug && (
    <div style={{ display: "flex", alignItems: "center", gap: 6, paddingTop: 2 }}>
      <span style={{ font: "500 9px/1 'JetBrains Mono'", color: "#3A414D", textTransform: "uppercase", letterSpacing: ".08em" }}>
        Preview
      </span>
      {stateChips.map((c) => (
        <button
          key={c.s}
          onClick={() => setStatus(c.s)}
          style={{
            border: "none",
            cursor: "pointer",
            borderRadius: 999,
            padding: "4px 9px",
            font: "600 10px/1 'Space Grotesk'",
            background: status === c.s ? "#7C5CFF" : "transparent",
            color: status === c.s ? "#0B0D12" : "#545C6B",
            transition: "all .18s ease",
          }}
        >
          {c.label}
        </button>
      ))}
    </div>
  );

  const brandRow = (label: string) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <span style={{ font: "700 12px/1 'JetBrains Mono'", letterSpacing: ".14em", color: "#7C5CFF", textTransform: "uppercase" }}>
        OpenSuperChat
      </span>
      <span style={{ font: "500 10.5px/1 'JetBrains Mono'", color: "#8A93A5", letterSpacing: ".08em" }}>{label}</span>
    </div>
  );

  const securedNote = (text: string) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        marginTop: 10,
        font: "400 11.5px/1.3 'Space Grotesk'",
        color: "#8A93A5",
      }}
    >
      <span>{demoPay ? "🎮" : "🔒"}</span>
      <span>{demoPay ? "Demo: no payment is taken" : text}</span>
    </div>
  );

  // ── page ─────────────────────────────────────────────────────────────────

  return (
    <div style={{ position: "relative", height: "calc(100dvh - var(--demo-bar, 0px))", overflow: "hidden", background: "#0B0D12" }}>
      {/* ================= DESKTOP ================= */}
      <div className="tp-desktop" style={{ height: "100%", alignItems: "center", justifyContent: "center", padding: "clamp(12px, 2.5vh, 26px) 16px" }}>
        <div
          className="tp-card"
          style={{
            width: "100%",
            maxWidth: 980,
            maxHeight: "calc(100dvh - 32px - var(--demo-bar, 0px))",
            display: "flex",
            borderRadius: 24,
            overflow: "hidden",
            background: "#14171F",
            border: "1px solid #262B36",
            boxShadow: "0 30px 80px rgba(0,0,0,.55)",
          }}
        >
          {/* LEFT: stream context */}
          <div
            style={{
              flex: "1 1 380px",
              minWidth: 300,
              padding: 22,
              display: "flex",
              flexDirection: "column",
              gap: 16,
              background: "linear-gradient(180deg, #12151C, #0D1016)",
            }}
          >
            {brandRow(profile.platform ? "0% FEE" : "SELF-HOSTED · 0% FEE")}
            {gameFrame(false)}
            <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
              {avatarBlock(50)}
              {channelIdentity(18)}
            </div>
            {stateChipsRow}
          </div>

          {/* RIGHT: form */}
          <div
            style={{
              flex: "1 1 400px",
              minWidth: 320,
              maxHeight: "calc(100dvh - 32px - var(--demo-bar, 0px))",
              overflowY: "auto",
              padding: 22,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              borderLeft: "1px solid #20242E",
            }}
          >
            <div style={{ font: "600 13px/1.3 'Space Grotesk'", color: "#9AA3B2" }}>
              Send a Super Chat to <span style={{ color: "#F2F4F8" }}>{profile.displayName}</span>
            </div>
            {amountHero(42)}
            {chipsGrid(11)}
            {sliderBlock}
            {customAmount(12)}
            {messageBlock}
            {nameAnonRow(12)}
            <div style={{ marginTop: "auto", paddingTop: 6 }}>
              {payButton(15)}
              {securedNote(`Secured by Razorpay · goes straight to ${profile.displayName}`)}
            </div>
          </div>
        </div>
      </div>

      {/* ================= MOBILE ================= */}
      <div className="tp-mobile" style={{ height: "100%", flexDirection: "column", background: "linear-gradient(180deg, #12151C, #0D1016)" }}>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
          <div style={{ padding: "15px 16px 11px" }}>{brandRow("0% FEE")}</div>
          <div style={{ padding: "0 16px" }}>{gameFrame(true)}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px 12px" }}>
            {avatarBlock(44)}
            {channelIdentity(17)}
          </div>
          <div style={{ height: 1, background: "#20242E", margin: "0 16px" }} />
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
            {amountHero(40)}
            {chipsGrid(12)}
            {sliderBlock}
            {customAmount(13)}
            {messageBlock}
            {nameAnonRow(13)}
            {stateChipsRow}
          </div>
        </div>

        {/* sticky pay bar */}
        <div
          style={{
            padding: "12px 16px calc(12px + env(safe-area-inset-bottom))",
            borderTop: "1px solid #20242E",
            background: "rgba(14,17,23,.97)",
            backdropFilter: "blur(8px)",
          }}
        >
          {payButton(16)}
          <div style={{ marginTop: -1 }}>{securedNote("Secured by Razorpay · 0% platform fee")}</div>
        </div>
      </div>

      {/* ================= OVERLAYS ================= */}
      {status === "processing" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "rgba(11,13,18,.93)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 18,
            padding: 32,
            textAlign: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: "50%",
              border: "3px solid #262B36",
              borderTopColor: d.tc,
              animation: "spin .8s linear infinite",
            }}
          />
          <div>
            <div style={{ font: "700 18px/1.3 'Space Grotesk'", marginBottom: 6 }}>
              {confirming ? "Confirming your payment…" : "Redirecting to Razorpay…"}
            </div>
            <div style={{ font: "400 13px/1.5 'JetBrains Mono'", color: "#9AA3B2" }}>
              {confirming
                ? "Checking with Razorpay. Keep this page open."
                : `Creating a secure ₹${formatINR(amount)} order`}
            </div>
          </div>
        </div>
      )}

      {status === "success" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            background: "rgba(11,13,18,.96)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            padding: 28,
            textAlign: "center",
            zIndex: 10,
          }}
        >
          {CONFETTI.map((p, i) => (
            <span
              key={i}
              style={{
                position: "absolute",
                top: -30,
                left: p.left,
                width: p.size,
                height: p.size,
                background: p.color,
                borderRadius: p.radius,
                animation: `confettiFall ${p.dur} ease-in ${p.delay} infinite`,
              }}
            />
          ))}
          <div
            style={{
              position: "relative",
              zIndex: 1,
              width: 62,
              height: 62,
              borderRadius: "50%",
              background: d.tierTint,
              border: `2px solid ${d.tc}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: "700 30px/1 'Space Grotesk'",
              color: d.tc,
              boxShadow: `0 0 30px ${d.tierGlow}`,
              animation: "popIn .5s ease-out",
            }}
          >
            ✓
          </div>
          <div style={{ position: "relative", zIndex: 1 }}>
            <div style={{ font: "700 20px/1.3 'Space Grotesk'", marginBottom: 5 }}>Payment received 🎉</div>
            <div style={{ font: "400 13px/1.5 'Space Grotesk'", color: "#9AA3B2", maxWidth: 300 }}>
              {held
                ? `Your message is waiting for ${profile.displayName} to approve it before it goes on stream.`
                : `Your message is flying to the stream — it appears on ${profile.displayName}'s overlay in a few seconds.`}
            </div>
          </div>
          <div
            style={{
              position: "relative",
              zIndex: 1,
              width: "100%",
              maxWidth: 340,
              overflow: "hidden",
              borderRadius: 14,
              padding: "12px 14px 12px 17px",
              background: "linear-gradient(160deg, #171B24, #0E1117)",
              border: `1px solid ${d.tierBorder}`,
              boxShadow: d.previewShadow,
              animation: "popIn .5s ease-out .1s both",
            }}
          >
            <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, background: d.tc, boxShadow: `0 0 24px ${d.tierGlow}` }} />
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: "#1C2029",
                  border: `2px solid ${d.tc}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  font: "700 12px/1 'Space Grotesk'",
                  color: "#fff",
                  flex: "none",
                }}
              >
                {previewInitial}
              </div>
              <span style={{ font: "600 13.5px/1.2 'Space Grotesk'", color: "#F2F4F8" }}>{previewName}</span>
              <span style={{ marginLeft: "auto", font: "700 18px/1 'JetBrains Mono'", color: "#fff" }}>₹{formatINR(amount)}</span>
            </div>
            <div style={{ marginTop: 7, font: "400 13px/1.5 'Space Grotesk'", color: previewMsgColor, textAlign: "left" }}>
              {previewMsg}
            </div>
          </div>
          <button
            onClick={() => {
              setStatus("idle");
              setMessage("");
            }}
            style={{
              position: "relative",
              zIndex: 1,
              marginTop: 4,
              cursor: "pointer",
              border: "none",
              borderRadius: 12,
              padding: "13px 26px",
              font: "700 14px/1 'Space Grotesk'",
              background: d.tc,
              color: "#fff",
              boxShadow: `0 0 26px ${d.tierGlow}`,
            }}
          >
            Send another
          </button>
          {demoPay && (
            <Link href="/demo/feed" style={{ position: "relative", zIndex: 1, font: "600 14px/1 'Space Grotesk'", color: "#B4A3FF", padding: 8 }}>
              {held ? "Approve it as the creator →" : "Watch it on the stream →"}
            </Link>
          )}
        </div>
      )}

      {status === "failed" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "rgba(11,13,18,.96)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            padding: 32,
            textAlign: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              width: 62,
              height: 62,
              borderRadius: "50%",
              background: "rgba(255,82,82,.12)",
              border: "2px solid #FF5252",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: "700 28px/1 'Space Grotesk'",
              color: "#FF5252",
            }}
          >
            ✕
          </div>
          <div>
            <div style={{ font: "700 20px/1.3 'Space Grotesk'", marginBottom: 5 }}>Payment failed</div>
            <div style={{ font: "400 13px/1.5 'Space Grotesk'", color: "#9AA3B2", maxWidth: 280 }}>
              No money was deducted. Your message is saved — give it another shot.
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            <button
              onClick={() => pay()}
              style={{
                cursor: "pointer",
                border: "none",
                borderRadius: 12,
                padding: "13px 24px",
                font: "700 14px/1 'Space Grotesk'",
                background: d.tc,
                color: "#fff",
                boxShadow: `0 0 24px ${d.tierGlow}`,
              }}
            >
              Retry payment
            </button>
            <button
              onClick={() => setStatus("idle")}
              style={{
                cursor: "pointer",
                borderRadius: 12,
                padding: "13px 20px",
                font: "600 14px/1 'Space Grotesk'",
                background: "transparent",
                border: "1px solid #2A303C",
                color: "#9AA3B2",
              }}
            >
              Change amount
            </button>
          </div>
        </div>
      )}

      {status === "unconfirmed" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "rgba(11,13,18,.96)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            padding: 32,
            textAlign: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              width: 62,
              height: 62,
              borderRadius: "50%",
              background: "rgba(255,196,0,.1)",
              border: "2px solid #FFC400",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: "700 28px/1 'Space Grotesk'",
              color: "#FFC400",
            }}
          >
            !
          </div>
          <div>
            <div style={{ font: "700 20px/1.3 'Space Grotesk'", marginBottom: 5 }}>Payment received, still confirming</div>
            <div style={{ font: "400 13px/1.5 'Space Grotesk'", color: "#9AA3B2", maxWidth: 320 }}>
              Razorpay has your payment, but we couldn&apos;t confirm it with the stream yet.{" "}
              <span style={{ color: "#F2F4F8" }}>Please don&apos;t pay again.</span> If your message doesn&apos;t show up,
              send this payment ID to {profile.displayName}:
            </div>
          </div>
          <div
            style={{
              font: "600 13px/1 'JetBrains Mono'",
              color: "#F2F4F8",
              background: "#1C2029",
              border: "1px solid #262B36",
              borderRadius: 10,
              padding: "11px 14px",
              userSelect: "all",
              maxWidth: "100%",
              overflowWrap: "anywhere",
            }}
          >
            {paymentRef || "Check your Razorpay receipt email"}
          </div>
          <button
            onClick={() => {
              setStatus("idle");
              setMessage("");
            }}
            style={{
              marginTop: 4,
              cursor: "pointer",
              borderRadius: 12,
              padding: "13px 24px",
              font: "600 14px/1 'Space Grotesk'",
              background: "transparent",
              border: "1px solid #2A303C",
              color: "#9AA3B2",
            }}
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
