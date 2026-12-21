// Overlay alert model, shared by the server (lib/overlay.ts), the OBS overlay
// page and the dashboard feed. Pure and dependency-free on purpose: it is unit
// tested with `npm test` (lib/alert.test.ts).

export type OverlayAlert = {
  // Identity of ONE showing: `${id}:${shown_at ms}`. A replay gets a new
  // shown_at, so a new key, and is displayed again; a re-delivered poll result
  // has the same key and is ignored.
  key: string;
  id: string;
  sender: string | null; // null → Anonymous
  message: string;
  amount: number; // paise
  currency: string;
  tierName: string;
  tierColor: string; // hex
  pinSeconds: number; // the tier's pin, 0 = until dismissed
  test: boolean;
  ageMs: number; // since it was released to the overlays, on the DB clock
};

export type PollResult = {
  alerts: OverlayAlert[];
  // Ids taken down in the last few minutes (hidden, refunded or skipped). The
  // overlay drops them whether they are on screen or still queued.
  revoked: string[];
};

// Ticker / wall item: here the tier's real pin time applies.
export type BoardItem = OverlayAlert & { remainingMs: number };

// "Until dismissed" still ends with the stream: without a cap, a Deep Red chat
// from last week would reappear on today's wall.
export const BOARD_MAX_SECONDS = 12 * 3600;
export const BOARD_TEST_SECONDS = 60; // test alerts don't linger

export function boardRemainingMs(a: Pick<OverlayAlert, "pinSeconds" | "ageMs" | "test">): number {
  const pin = a.pinSeconds > 0 ? Math.min(a.pinSeconds, BOARD_MAX_SECONDS) : BOARD_MAX_SECONDS;
  return Math.max(0, (a.test ? Math.min(pin, BOARD_TEST_SECONDS) : pin) * 1000 - a.ageMs);
}

// Text colour for a solid tier fill: white, except on light fills (Yellow).
export function inkOn(hex: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "#fff";
  const [r, g, b] = m.slice(1).map((h) => (parseInt(h, 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? "#14171F" : "#fff";
}

// How long a full-screen alert stays up.
//
// The tier ladder's pin runs from 15 seconds to an hour to "until dismissed".
// Those are ticker/pin durations (YouTube pins a chip, not a full alert); in
// alert mode alerts play one at a time, so holding a Red chat for its full
// hour would block every other paid message for an hour. The alert therefore
// keeps the ORDER of the ladder (pay more, stay longer) on a short scale, and
// speeds up when messages are waiting behind it.
export const ALERT_MIN_SECONDS = 6;
export const ALERT_MAX_SECONDS = 20;
export const ALERT_UNTIL_DISMISSED_SECONDS = 24;
const BUSY_BACKLOG = 3; // this many waiting → shorten
const BUSY_FACTOR = 0.6;

export function alertSeconds(pinSeconds: number, backlog = 0): number {
  let secs: number;
  if (!Number.isFinite(pinSeconds) || pinSeconds < 0) {
    secs = ALERT_MIN_SECONDS;
  } else if (pinSeconds === 0) {
    secs = ALERT_UNTIL_DISMISSED_SECONDS;
  } else {
    // Log scale between the ladder's ends (15s → 1h).
    const t = Math.log(Math.max(pinSeconds, 15) / 15) / Math.log(3600 / 15);
    secs = ALERT_MIN_SECONDS + (ALERT_MAX_SECONDS - ALERT_MIN_SECONDS) * Math.min(1, t);
  }
  if (backlog >= BUSY_BACKLOG) secs = Math.max(ALERT_MIN_SECONDS * BUSY_FACTOR, secs * BUSY_FACTOR);
  return Math.round(secs * 10) / 10;
}

// Same threshold the tip page preview uses for the shimmer/glow treatment, so
// what the viewer previewed is what appears on stream.
export function isHighTier(amountPaise: number): boolean {
  return amountPaise >= 1000 * 100;
}

export function rgba(hex: string, a: number): string {
  const x = (hex || "").replace("#", "");
  const r = parseInt(x.slice(0, 2), 16);
  const g = parseInt(x.slice(2, 4), 16);
  const b = parseInt(x.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return `rgba(124,92,255,${a})`; // brand fallback
  return `rgba(${r},${g},${b},${a})`;
}

// ── Client-side queue ───────────────────────────────────────────────────────
//
// The overlay keeps: what is on screen, what is waiting, and every key it has
// already accepted. applyPoll() folds one poll response into that state. Kept
// here (not in the component) so the ordering rules are testable:
//   1. revocations first, so a hidden message never flashes up;
//   2. an alert is accepted once per key, in server order;
//   3. `dismissCurrent` tells the caller to take the on-screen alert down now.

export type QueueState = {
  current: OverlayAlert | null;
  pending: OverlayAlert[];
  seen: string[]; // accepted keys, oldest first, bounded
};

export const EMPTY_QUEUE: QueueState = { current: null, pending: [], seen: [] };
const SEEN_LIMIT = 300;

// An overlay that has just (re)loaded must not replay what it showed a moment
// ago: OBS reloads a browser source on every scene switch by default. Its
// first poll therefore only takes alerts released in the last few seconds and
// marks older ones as seen. Later polls accept anything the server still
// offers (up to 30s), so a dropped poll or two never loses an alert.
export const FIRST_POLL_MAX_AGE_MS = 4_000;

export function applyPoll(
  state: QueueState,
  poll: PollResult,
  opts: { maxAgeMs?: number } = {}
): { state: QueueState; dismissCurrent: boolean } {
  const revoked = new Set(poll.revoked);
  const pending = state.pending.filter((a) => !revoked.has(a.id));
  const dismissCurrent = Boolean(state.current && revoked.has(state.current.id));
  const maxAge = opts.maxAgeMs ?? Infinity;

  const seen = new Set(state.seen);
  const seenOrder = [...state.seen];
  for (const a of poll.alerts) {
    if (seen.has(a.key)) continue;
    seen.add(a.key);
    seenOrder.push(a.key);
    if (!revoked.has(a.id) && a.ageMs <= maxAge) pending.push(a);
  }

  return {
    state: {
      current: state.current,
      pending,
      seen: seenOrder.slice(-SEEN_LIMIT),
    },
    dismissCurrent,
  };
}

// How many new alerts this overlay asks the server to release on its next
// poll. One step of lookahead: ask while nothing is waiting (so the next alert
// follows the current one without a gap), stop as soon as one is. That keeps
// at most one released-but-not-yet-displayed alert in flight, so an OBS reload
// mid-queue loses at most that one (and Replay in the feed brings it back).
export function wantFromServer(state: QueueState): number {
  return state.pending.length === 0 ? 1 : 0;
}

// ── Moderation transitions ──────────────────────────────────────────────────

// One paid row as the dashboard feed sees it (GET /api/superchats).
export type FeedRow = {
  id: string;
  sender_name: string | null;
  is_anonymous: boolean | null;
  message: string | null;
  amount: number; // paise
  currency: string;
  tier_name: string | null;
  tier_color: string | null;
  status: "paid" | "approved" | "shown" | "hidden" | "refunded";
  created_at: string;
  paid_at: string | null;
  shown_at: string | null;
  dismissed_at: string | null;
  razorpay_payment_id: string | null;
};


export type ModerationAction = "approve" | "hide" | "replay" | "skip";
export type PaidStatus = "paid" | "approved" | "shown" | "hidden" | "refunded";

// Which statuses each action may start from. The API enforces this in the
// UPDATE's WHERE clause (so two admins can't race); the feed uses it to decide
// which buttons to offer.
export const MODERATION_FROM: Record<ModerationAction, PaidStatus[]> = {
  approve: ["paid"], // held → release to the overlay
  hide: ["paid", "approved", "shown"], // moderate away (and off screen)
  replay: ["shown", "hidden"], // back into the overlay queue
  skip: ["approved", "shown"], // off screen / never show, but keep in history
};

export function canModerate(action: ModerationAction, status: string): boolean {
  return (MODERATION_FROM[action] as string[]).includes(status);
}

export function isModerationAction(v: unknown): v is ModerationAction {
  return v === "approve" || v === "hide" || v === "replay" || v === "skip";
}
