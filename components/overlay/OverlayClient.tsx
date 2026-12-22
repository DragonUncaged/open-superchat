"use client";

import { useEffect, useState } from "react";
import AlertCard, { EXIT_MS } from "./AlertCard";
import OverlayStage from "./OverlayStage";
import { useDashboard } from "@/components/dashboard/api";
import { CONNECTING, startPolling, type Conn } from "./poll";
import type { OverlayPosition } from "@/lib/overlay-options";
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
  min = 0,
  showStatus = false,
}: {
  token: string;
  preview?: boolean;
  position?: OverlayPosition;
  sound?: boolean;
  min?: number; // ₹; smaller chats don't get a full alert
  showStatus?: boolean;
}) {
  const { fetch } = useDashboard();
  const [current, setCurrent] = useState<OverlayAlert | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [conn, setConn] = useState<Conn>(CONNECTING);

  useEffect(() => {
    let stopped = false;
    let queue: QueueState = EMPTY_QUEUE;
    let firstPoll = true;
    let showing = false;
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

    const stopPolling = startPolling<PollResult>({
      fetch,
      token,
      body: () => ({ want: preview ? 0 : wantFromServer(queue) }),
      onConn: setConn,
      onData(data) {
        // Too small for a full alert: still released, so still on the ticker/wall.
        const alerts = min ? data.alerts.filter((x) => x.amount >= min * 100) : data.alerts;
        const r = applyPoll(queue, { ...data, alerts }, firstPoll ? { maxAgeMs: FIRST_POLL_MAX_AGE_MS } : {});
        firstPoll = false;
        queue = r.state;
        if (r.dismissCurrent) endCurrent();
        showNext();
      },
    });
    return () => {
      stopped = true;
      stopPolling();
      window.clearTimeout(endTimer);
      window.clearTimeout(exitTimer);
    };
  }, [token, preview, sound, min, fetch]);

  const anchor =
    position === "bottom"
      ? { bottom: 80, justifyContent: "flex-end" }
      : position === "center"
        ? { top: 0, bottom: 0, justifyContent: "center" }
        : { top: 64, justifyContent: "flex-start" };

  return (
    <OverlayStage conn={conn} showStatus={showStatus}>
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
    </OverlayStage>
  );
}
