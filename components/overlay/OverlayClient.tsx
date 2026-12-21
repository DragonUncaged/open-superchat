"use client";

import { useEffect, useRef, useState } from "react";
import AlertCard, { EXIT_MS } from "./AlertCard";
import {
  type OverlayAlert,
  type PollResult,
  type QueueState,
  EMPTY_QUEUE,
  FIRST_POLL_MAX_AGE_MS,
  alertSeconds,
  applyPoll,
  isHighTier,
  wantFromServer,
} from "@/lib/alert";

// The overlay engine (design.md §5): poll → queue → one alert at a time.
//
// `preview` mode is for the dashboard: it shows what real overlays release but
// never asks the server to release anything itself, plays no sound, and
// reports connection state instead of staying invisible.

export type OverlayPosition = "top" | "center" | "bottom";
type Conn = "connecting" | "ok" | "retrying" | "unauthorized" | "unavailable";

const STAGE_W = 1920;
const STAGE_H = 1080;
const POLL_MS = 2000;
const MAX_BACKOFF_MS = 15_000;

// ── sound ───────────────────────────────────────────────────────────────────
// A synthesized chime: no audio asset to host, and higher tiers get a richer
// chord (design.md §6). OBS browser sources may autoplay; a normal browser tab
// blocks audio until a click, in which case this is silently a no-op.

let audio: AudioContext | null = null;
function chime(amountPaise: number) {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === "suspended") void audio.resume().catch(() => {});
    const notes = isHighTier(amountPaise) ? [659.25, 830.61, 987.77, 1318.51] : [880, 1318.51];
    const t0 = audio.currentTime + 0.02;
    notes.forEach((freq, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = t0 + i * 0.09;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      osc.connect(gain).connect(audio!.destination);
      osc.start(start);
      osc.stop(start + 0.95);
    });
  } catch {
    // never let sound take the overlay down
  }
}

// ── component ───────────────────────────────────────────────────────────────

export default function OverlayClient({
  token,
  preview = false,
  position = "top",
  sound = true,
  showStatus = false,
}: {
  token: string;
  preview?: boolean;
  position?: OverlayPosition;
  sound?: boolean;
  showStatus?: boolean;
}) {
  const [current, setCurrent] = useState<OverlayAlert | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [conn, setConn] = useState<Conn>("connecting");
  const [connMsg, setConnMsg] = useState("");
  const [scale, setScale] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  // Fit the 1920×1080 stage into whatever box we're given (OBS source,
  // browser window, dashboard preview), letterboxed.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / STAGE_W, el.clientHeight / STAGE_H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!token) {
      setConn("unauthorized");
      setConnMsg("This overlay URL has no token");
      return;
    }

    let stopped = false;
    let queue: QueueState = EMPTY_QUEUE;
    let firstPoll = true;
    let showing = false;
    let failures = 0;
    let pollTimer: number | undefined;
    let endTimer: number | undefined;
    let exitTimer: number | undefined;

    function showNext() {
      if (stopped || showing || !queue.pending.length) return;
      const next = queue.pending[0];
      queue = { ...queue, current: next, pending: queue.pending.slice(1) };
      showing = true;
      setLeaving(false);
      setCurrent(next);
      if (sound && !preview) chime(next.amount);
      endTimer = window.setTimeout(endCurrent, alertSeconds(next.pinSeconds, queue.pending.length) * 1000);
    }

    function endCurrent() {
      window.clearTimeout(endTimer);
      if (!showing) return;
      setLeaving(true);
      window.clearTimeout(exitTimer);
      exitTimer = window.setTimeout(() => {
        queue = { ...queue, current: null };
        showing = false;
        setCurrent(null);
        setLeaving(false);
        showNext();
      }, EXIT_MS);
    }

    function schedule(ms: number) {
      if (!stopped) pollTimer = window.setTimeout(poll, ms);
    }

    async function poll() {
      try {
        const res = await fetch("/api/overlay/poll", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Overlay-Token": token },
          body: JSON.stringify({ want: preview ? 0 : wantFromServer(queue) }),
          cache: "no-store",
        });
        if (stopped) return;
        if (res.status === 401) {
          setConn("unauthorized");
          setConnMsg("Overlay token rejected — copy the overlay URL again from the dashboard");
          schedule(10_000);
          return;
        }
        if (!res.ok) {
          const d = (await res.json().catch(() => ({}))) as { error?: string };
          failures++;
          setConn(res.status === 503 ? "unavailable" : "retrying");
          setConnMsg(d.error || `Server answered ${res.status}`);
          schedule(Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** failures));
          return;
        }
        const data = (await res.json()) as PollResult;
        failures = 0;
        setConn("ok");
        setConnMsg("");
        const r = applyPoll(queue, data, firstPoll ? { maxAgeMs: FIRST_POLL_MAX_AGE_MS } : {});
        firstPoll = false;
        queue = r.state;
        if (r.dismissCurrent) endCurrent();
        showNext();
        schedule(POLL_MS);
      } catch {
        if (stopped) return;
        failures++;
        setConn("retrying");
        setConnMsg("Can't reach the server — retrying");
        schedule(Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** failures));
      }
    }

    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(pollTimer);
      window.clearTimeout(endTimer);
      window.clearTimeout(exitTimer);
    };
  }, [token, preview, sound]);

  const anchor =
    position === "bottom"
      ? { bottom: 80, justifyContent: "flex-end" }
      : position === "center"
        ? { top: 0, bottom: 0, justifyContent: "center" }
        : { top: 64, justifyContent: "flex-start" };

  // Misconfiguration is shown even on stream: an invisible overlay that never
  // fires is worse than a visible "fix me". Transient blips stay invisible
  // unless asked for (preview / ?debug=1).
  const blocking = conn === "unauthorized" || conn === "unavailable";
  const statusVisible = blocking || (showStatus && conn !== "ok");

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
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            ...anchor,
          }}
        >
          {current && <AlertCard key={current.key} alert={current} leaving={leaving} />}
        </div>

        {statusVisible && (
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
              border: `2px solid ${blocking ? "#FF5252" : "#FFC400"}`,
              font: "600 24px/1.3 'Space Grotesk'",
              color: "#F2F4F8",
              maxWidth: 1500,
            }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                flex: "none",
                background: blocking ? "#FF5252" : "#FFC400",
              }}
            />
            {connMsg || (conn === "connecting" ? "Connecting…" : "Overlay offline")}
          </div>
        )}
      </div>
    </div>
  );
}
