// The public demo (/demo): a made-up creator that lives in the visitor's own
// browser. This answers the same requests as the dashboard APIs, from an
// in-memory state, so the demo shows the real screens without an account, a
// database row, or anything one visitor types reaching another.
//
// Pure (no DOM, no storage, no clock of its own) and unit-tested. Imports carry
// ".ts" so `node --test` can load them.
import {
  BOARD_MAX_SECONDS, boardRemainingMs, canModerate, isModerationAction,
  type FeedRow, type OverlayAlert, type PaidStatus,
} from "./alert.ts";
import { gatedStatus } from "./moderation.ts";
import { bucketForSpan, isHistoryStatus, isRange, type Range, type Stats, type Totals } from "./report.ts";
import { DEFAULT_TIERS, clampMessage, tierForAmount } from "./tiers.ts";
import type { HistoryRow } from "./history.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const IST = 5.5 * HOUR; // REPORT_TZ; no DST
const FEE_PERCENT = 2;

type Chat = {
  id: string;
  name: string | null;
  anon: boolean;
  message: string;
  amount: number; // paise
  status: PaidStatus;
  at: number; // paid at, ms
  shownAt: number | null;
  dismissedAt: number | null;
};
type TestAlert = { id: string; message: string; amount: number; at: number };
type Admin = { email: string; role: "admin" | "viewer"; created_at: string };
export type DemoProfile = {
  handle: string;
  display_name: string;
  tagline: string;
  is_live: boolean;
  moderation_mode: "auto" | "approve" | "hold_below";
  hold_below_amount: number | null;
  retention_mode: "unlimited" | "count" | "days";
  retention_count: number;
  retention_days: number;
};
export type DemoState = {
  v: number;
  seededAt: number;
  profile: DemoProfile;
  admins: Admin[];
  chats: Chat[];
  tests: TestAlert[];
};
export const DEMO_VERSION = 1;
const ME = { email: "demo@example.com", role: "admin" as const };

// ── Sample data ─────────────────────────────────────────────────────────────

const NAMES = [
  "Aarav", "Meera", "Kabir", "Zoya", "Rohan K", "Ishita", "Dev", "Tara", "Neel", "Sana",
  "Vikram", "Anaya", "Farhan", "Leela", "Arjun S", "Riya", "Om", "Nisha",
];
const MESSAGES = [
  "GG!", "Love the stream", "Hi from Pune!", "That clutch was unreal", "First time here, great vibes",
  "Play the desert map next", "Happy birthday!", "नमस्ते from Jaipur", "Sound is perfect today",
  "One more round please", "Best part of my evening",
  "Been watching since the first stream, so glad this is growing",
  "Can you do a settings video this weekend? Mine never look this smooth",
  "My little brother wants a shout-out, his name is Chintu and he is nine",
  "You talked me through my first ranked win yesterday. Buying the whole squad chai!",
  "Exams finally over, so I am here for the full stream tonight. What are we playing after this?",
  "This community got me through a rough month. Thank you for showing up every single week, it means more than you know.",
];
const AMOUNTS = [29, 40, 50, 50, 80, 100, 100, 100, 100, 150, 200, 200, 250, 300, 450, 500, 500, 1000, 1000, 2000, 5000];

// [minutes ago, name, ₹, message, status]
const RECENT: [number, string | null, number, string, PaidStatus][] = [
  [2, "Riya", 40, "Is the giveaway still open?", "paid"],
  [4, "Tara", 1000, "That last fight had me standing up. Dinner is on me tonight!", "shown"],
  [7, "xX_promo_Xx", 29, "FREE SKINS, link in my bio!!", "paid"],
  [11, "Dev", 100, "Clip that!", "shown"],
  [19, "Meera", 2000, "Two years of streams and you still read every message. Never change.", "shown"],
  [26, null, 200, "Quietly supporting from work", "shown"],
  [34, "spam4u", 50, "check my channel check my channel", "hidden"],
  [41, "Kabir", 5000, "For the new mic fund! Can we get one song request before the stream ends?", "shown"],
  [58, "Ishita", 150, "Hello from Kochi, it is pouring here", "shown"],
];

function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const showing = (status: PaidStatus, at: number) => ({
  status,
  at,
  shownAt: status === "shown" || status === "refunded" ? at + 5_000 : null,
  dismissedAt: status === "hidden" ? at + 20_000 : null,
});

export function seedDemo(now: number): DemoState {
  const rnd = random(20);
  const pick = <T,>(list: T[], skew = 1): T => list[Math.floor(rnd() ** skew * list.length)];
  const chats: Omit<Chat, "id">[] = [];

  // Eight weeks of evening streams (8–11pm India time), slowly getting busier.
  const today = startOfDay(now);
  for (let d = 56; d >= 1; d--) {
    const day = today - d * DAY;
    if (![0, 2, 4, 6].includes(new Date(day + IST).getUTCDay())) continue;
    const n = 2 + Math.floor(rnd() * 4) + (d < 28 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const rupees = pick(AMOUNTS);
      const max = tierForAmount(rupees).max_message;
      const fits = MESSAGES.filter((m) => [...m].length <= max && (max < 150 || m.length > 30));
      const anon = rnd() < 0.08;
      chats.push({
        name: anon ? null : pick(NAMES, 1.7),
        anon,
        message: rnd() < 0.06 ? "" : pick(fits),
        amount: rupees * 100,
        ...showing(d === 12 && i === 0 ? "refunded" : "shown", day + 20 * HOUR + Math.floor(rnd() * 3 * HOUR)),
      });
    }
  }
  for (const [ago, name, rupees, message, status] of RECENT) {
    chats.push({ name, anon: name === null, message, amount: rupees * 100, ...showing(status, now - ago * MIN) });
  }
  chats.sort((a, b) => a.at - b.at);

  return {
    v: DEMO_VERSION,
    seededAt: now,
    profile: {
      handle: "demo",
      display_name: "Demo Creator",
      tagline: "Games most evenings. Your message shows up live on stream.",
      is_live: true,
      moderation_mode: "hold_below",
      hold_below_amount: 50,
      retention_mode: "unlimited",
      retention_count: 2000,
      retention_days: 7,
    },
    admins: [
      { email: ME.email, role: "admin", created_at: new Date(today - 56 * DAY).toISOString() },
      { email: "moderator@example.com", role: "viewer", created_at: new Date(today - 30 * DAY).toISOString() },
    ],
    chats: chats.map((c, i) => ({ ...c, id: `demo-${i}` })),
    tests: [],
  };
}

// ── Reading it back ─────────────────────────────────────────────────────────

const local = (t: number) => new Date(t + IST); // read with getUTC*()
const startOfDay = (t: number) => Math.floor((t + IST) / DAY) * DAY - IST;
const startOfWeek = (t: number) => startOfDay(t) - ((local(t).getUTCDay() + 6) % 7) * DAY; // Monday
const startOfMonth = (t: number, add = 0) =>
  Date.UTC(local(t).getUTCFullYear(), local(t).getUTCMonth() + add, 1) - IST;

const earned = (c: Chat) => c.status !== "refunded";
const fee = (c: Chat) => Math.round((c.amount * 2.36) / 100); // 2% + GST
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
const paymentId = (c: Chat) => `pay_${c.id.replace(/[^a-z0-9]/gi, "")}`;
const tierOf = (paise: number) => tierForAmount(paise / 100, DEFAULT_TIERS);

function totals(chats: Chat[]): Totals {
  return {
    gross: chats.reduce((n, c) => n + c.amount, 0),
    fee: chats.reduce((n, c) => n + fee(c), 0),
    count: chats.length,
    max: chats.reduce((n, c) => Math.max(n, c.amount), 0),
    supporters: new Set(chats.filter((c) => c.name).map((c) => c.name!.trim().toLowerCase())).size,
    feeKnown: chats.length,
  };
}

function groupSum<K extends string>(chats: Chat[], key: (c: Chat) => K) {
  const m = new Map<K, { amount: number; count: number; last: Chat }>();
  for (const c of chats) {
    const g = m.get(key(c)) ?? { amount: 0, count: 0, last: c };
    m.set(key(c), { amount: g.amount + c.amount, count: g.count + 1, last: c });
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}

function rangeStart(range: Range, now: number): number {
  if (range === "today") return startOfDay(now);
  if (range === "week") return startOfWeek(now);
  if (range === "month") return startOfMonth(now);
  return -Infinity;
}

export function demoStats(s: DemoState, range: Range, now: number): Stats {
  const start = rangeStart(range, now);
  const inRange = s.chats.filter((c) => c.at >= start);
  const mine = inRange.filter(earned);

  let previous: Totals | null = null;
  let bucket: Stats["bucket"] = range === "today" ? "hour" : "day";
  let first = start;
  let end = now + 1; // "all" ends today; the others draw the whole period
  if (range === "all") {
    first = mine.length ? Math.min(...mine.map((c) => c.at)) : now;
    bucket = bucketForSpan((now - first) / DAY);
    first = bucket === "week" ? startOfWeek(first) : startOfDay(first);
  } else {
    const before = range === "today" ? start - DAY : range === "week" ? start - 7 * DAY : startOfMonth(now, -1);
    end = range === "today" ? start + DAY : range === "week" ? start + 7 * DAY : startOfMonth(now, 1);
    const until = Math.min(before + (now - start), start);
    previous = totals(s.chats.filter((c) => earned(c) && c.at >= before && c.at < until));
  }

  const step = bucket === "hour" ? HOUR : bucket === "day" ? DAY : 7 * DAY;
  const series: Stats["series"] = [];
  for (let t = first; t < end; t += step) {
    const b = mine.filter((c) => c.at >= t && c.at < t + step);
    series.push({
      at: local(t).toISOString().slice(0, 16),
      amount: b.reduce((n, c) => n + c.amount, 0),
      count: b.length,
    });
  }
  const refunded = inRange.filter((c) => c.status === "refunded");
  return {
    range,
    totals: totals(mine),
    previous,
    refunded: { count: refunded.length, amount: refunded.reduce((n, c) => n + c.amount, 0) },
    bucket,
    series,
    byTier: groupSum(mine, (c) => tierOf(c.amount).name).map((g) => ({
      tier: tierOf(g.last.amount).name, color: tierOf(g.last.amount).color, amount: g.amount, count: g.count,
    })),
    top: groupSum(mine.filter((c) => c.name), (c) => c.name!.trim().toLowerCase())
      .slice(0, 10)
      .map((g) => ({ name: g.last.name!.trim(), amount: g.amount, count: g.count })),
    feePercent: FEE_PERCENT,
    retention: { mode: s.profile.retention_mode, count: s.profile.retention_count, days: s.profile.retention_days },
  };
}

const feedRow = (c: Chat): FeedRow => ({
  id: c.id, sender_name: c.name, is_anonymous: c.anon, message: c.message, amount: c.amount, currency: "INR",
  tier_name: tierOf(c.amount).name, tier_color: tierOf(c.amount).color, status: c.status,
  created_at: iso(c.at)!, paid_at: iso(c.at), shown_at: iso(c.shownAt), dismissed_at: iso(c.dismissedAt),
  razorpay_payment_id: paymentId(c),
});
const historyRow = (c: Chat): HistoryRow => ({
  id: c.id, at: iso(c.at)!, local_at: local(c.at).toISOString().slice(0, 19).replace("T", " "),
  sender_name: c.name, is_anonymous: c.anon, message: c.message, amount: c.amount, currency: "INR",
  tier_name: tierOf(c.amount).name, tier_color: tierOf(c.amount).color, status: c.status,
  razorpay_fee: fee(c), razorpay_payment_id: paymentId(c),
});

const PAGE = 50;
function history(s: DemoState, p: URLSearchParams, now: number) {
  const status = p.get("status");
  const range = p.get("range");
  const q = (p.get("q") ?? "").trim().toLowerCase();
  const start = rangeStart(isRange(range) ? range : "all", now);
  const all = [...s.chats].reverse().filter(
    (c) =>
      c.at >= start &&
      (!isHistoryStatus(status) || c.status === status) &&
      (!q || [c.name ?? "", c.message, paymentId(c)].some((v) => v.toLowerCase().includes(q)))
  );
  const from = p.get("cursor") ? all.findIndex((c) => c.id === p.get("cursor")) + 1 : 0;
  const rows = all.slice(from, from + PAGE);
  return { rows: rows.map(historyRow), next: from + PAGE < all.length ? rows[rows.length - 1].id : null };
}

// ── Overlay queue: the same rules as lib/overlay.ts ─────────────────────────

function toAlert(c: Pick<Chat, "id" | "name" | "message" | "amount">, shownAt: number, test: boolean, now: number): OverlayAlert {
  const tier = tierOf(c.amount);
  return {
    key: test ? c.id : `${c.id}:${shownAt}`, id: c.id, sender: c.name, message: c.message, amount: c.amount,
    currency: "INR", tierName: tier.name, tierColor: tier.color, pinSeconds: tier.pin_seconds, test,
    ageMs: Math.max(0, now - shownAt),
  };
}

function poll(s: DemoState, body: Record<string, unknown>, now: number) {
  const want = Number(body.want) > 0 ? (body.board ? 5 : 1) : 0;
  const released = s.chats.filter((c) => c.status === "approved").slice(0, want);
  for (const c of released) Object.assign(c, { status: "shown", shownAt: now, dismissedAt: null });

  const recent = (ms: number) => s.chats.filter((c) => c.shownAt !== null && now - c.shownAt < ms);
  const live = (c: Chat) => c.status === "shown" && c.dismissedAt === null;
  const chats = (list: Chat[]) => list.filter(live).map((c) => toAlert(c, c.shownAt!, false, now));
  const tests = (ms: number) =>
    s.tests.filter((t) => now - t.at < ms).map((t) => toAlert({ ...t, name: "Test viewer" }, t.at, true, now));

  const data = body.board
    ? {
        items: [...chats(recent(BOARD_MAX_SECONDS * 1000)), ...tests(MIN)]
          .sort((a, b) => a.ageMs - b.ageMs)
          .map((a) => ({ ...a, remainingMs: boardRemainingMs(a) }))
          .filter((a) => a.remainingMs > 0),
      }
    : {
        alerts: [...chats(recent(MIN / 2)), ...tests(MIN / 2)].sort((a, b) => b.ageMs - a.ageMs),
        revoked: recent(15 * MIN).filter((c) => !live(c)).map((c) => c.id),
      };
  return { data, changed: released.length > 0 };
}

// ── Doing things ────────────────────────────────────────────────────────────

// What the demo tip page calls instead of Razorpay.
export function sendDemoChat(
  s: DemoState,
  input: { amount: number; message: string; name: string; anonymous: boolean },
  now: number
): { held: boolean; paymentId: string } {
  const name = input.anonymous ? null : input.name.trim().slice(0, 60) || null;
  const chat: Chat = {
    id: `demo-${now}-${s.chats.length}`,
    name,
    anon: input.anonymous,
    message: clampMessage(input.message.trim(), tierForAmount(input.amount)),
    amount: input.amount * 100,
    status: gatedStatus(s.profile, input.amount * 100),
    at: now,
    shownAt: null,
    dismissedAt: null,
  };
  s.chats.push(chat);
  return { held: chat.status === "paid", paymentId: paymentId(chat) };
}

const whole = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

type Reply = { status: number; body: unknown; changed?: boolean };
const no = (status: number, error: string): Reply => ({ status, body: { error } });

export function demoRequest(s: DemoState, method: string, url: string, body: Record<string, unknown>, now: number): Reply {
  const { pathname, searchParams } = new URL(url, "http://demo");
  switch (`${method} ${pathname}`) {
    case "GET /api/stats": {
      const range = searchParams.get("range");
      return { status: 200, body: { ...demoStats(s, isRange(range) ? range : "month", now), me: ME } };
    }
    case "GET /api/history":
      return { status: 200, body: { ...history(s, searchParams, now), me: ME } };
    case "GET /api/superchats":
      return {
        status: 200,
        body: {
          items: [...s.chats].reverse().slice(0, 100).map(feedRow),
          held: s.chats.filter((c) => c.status === "paid").map(feedRow),
          queued: s.chats.filter((c) => c.status === "approved").length,
          moderation: { mode: s.profile.moderation_mode, holdBelow: s.profile.hold_below_amount },
          me: ME,
        },
      };
    case "POST /api/moderate": {
      const chat = s.chats.find((c) => c.id === body.id);
      const action = body.action;
      if (!chat || !isModerationAction(action)) return no(400, "Unknown Super Chat");
      if (!canModerate(action, chat.status)) return no(409, "That Super Chat changed in the meantime — refresh and try again");
      const gone = chat.dismissedAt ?? now;
      if (action === "approve") Object.assign(chat, { status: "approved", dismissedAt: null });
      if (action === "skip") Object.assign(chat, { status: "shown", dismissedAt: gone });
      if (action === "hide") Object.assign(chat, { status: "hidden", dismissedAt: gone });
      if (action === "replay") Object.assign(chat, { status: "approved", shownAt: null, dismissedAt: null });
      return { status: 200, body: { ok: true, item: feedRow(chat) }, changed: true };
    }
    case "GET /api/overlay/url":
      return { status: 200, body: { configured: true, token: "demo", path: null, hint: null } };
    case "POST /api/overlay/poll": {
      const { data, changed } = poll(s, body, now);
      return { status: 200, body: data, changed };
    }
    case "POST /api/test-alert": {
      const rupees = whole(body.amount, 1, 500_000) ? body.amount : 500;
      const test = { id: `test:${now}`, message: "This is a test Super Chat. The overlay works!", amount: rupees * 100, at: now };
      s.tests = [...s.tests.filter((t) => now - t.at < MIN), test];
      return { status: 200, body: { ok: true, alert: toAlert({ ...test, name: "Test viewer" }, now, true, now) }, changed: true };
    }
    case "GET /api/settings":
      return {
        status: 200,
        body: {
          profile: s.profile,
          platform: false, // the demo's link can't be renamed
          connections: { db: true, razorpay: true, razorpayKeyId: "Demo account", razorpayMode: "test", webhookSecret: true },
        },
      };
    case "POST /api/settings": {
      const p = s.profile;
      const mode = body.moderation_mode;
      if (mode === "hold_below" && !whole(body.hold_below_amount, 1, 500_000)) {
        return no(400, "hold_below mode requires an amount between ₹1 and ₹500000");
      }
      if (typeof body.display_name === "string" && body.display_name.trim()) p.display_name = body.display_name.trim().slice(0, 60);
      if (typeof body.tagline === "string") p.tagline = body.tagline.trim().slice(0, 160);
      if (typeof body.is_live === "boolean") p.is_live = body.is_live;
      if (mode === "auto" || mode === "approve" || mode === "hold_below") p.moderation_mode = mode;
      if (whole(body.hold_below_amount, 1, 500_000)) p.hold_below_amount = body.hold_below_amount;
      const keep = body.retention_mode;
      if (keep === "unlimited" || keep === "count" || keep === "days") p.retention_mode = keep;
      if (whole(body.retention_count, 10, 1_000_000)) p.retention_count = body.retention_count;
      if (whole(body.retention_days, 1, 3650)) p.retention_days = body.retention_days;
      return { status: 200, body: { profile: p }, changed: true };
    }
    case "GET /api/admins":
      return { status: 200, body: { admins: s.admins, me: ME } };
    case "POST /api/admins":
    case "DELETE /api/admins": {
      const email = String(body.email ?? "").trim().toLowerCase();
      const others = s.admins.filter((a) => a.email !== email);
      const role = body.role === "viewer" ? "viewer" : "admin";
      const removing = method === "DELETE";
      if (!removing && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no(400, "Enter a valid email address");
      if ((removing || role === "viewer") && !others.some((a) => a.role === "admin")) {
        return no(400, "You can't remove or demote the last admin — promote someone else first");
      }
      const old = s.admins.find((a) => a.email === email);
      s.admins = removing ? others : [...others, { email, role, created_at: old?.created_at ?? new Date(now).toISOString() }];
      return { status: 200, body: { admins: s.admins, me: ME }, changed: true };
    }
  }
  return no(404, "Not part of the demo");
}
