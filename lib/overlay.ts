import crypto from "crypto";
import { sql, getProfile, getTiers } from "./db";
import { DEFAULT_TIERS, clampMessage, tierForAmount, type Tier } from "./tiers";
import { BOARD_MAX_SECONDS, boardRemainingMs, type BoardItem, type OverlayAlert, type PollResult } from "./alert";

// OBS overlay delivery (technical-design.md §7, implemented as a pull queue).
//
// The spec called for a Supabase Realtime broadcast pushed by the webhook. Two
// things make that the wrong transport to depend on:
//   - it is fire-and-forget. If the OBS browser source is reloading, or its
//     socket is reconnecting, when the payment lands, the alert is gone and
//     the viewer paid for nothing. A queue in Postgres survives that;
//   - it needs the service-role key and a configured webhook. /api/verify, not
//     the webhook, is what approves almost every payment (see CLAUDE.md), so a
//     webhook-only broadcast would stay silent on a working install.
// So `superchats.status` IS the queue: 'approved' = waiting for the overlay,
// 'shown' = released to it. An overlay polls; the poll releases the oldest
// waiting row and returns everything released in the last few seconds, so any
// number of overlays (two OBS scenes, a preview tab) all show every alert
// instead of stealing them from each other. Realtime can still be added later
// as a "poll now" nudge; the queue stays the source of truth.

// ── Token ───────────────────────────────────────────────────────────────────

// `openssl rand -hex 24` is 48 chars. Anything short is refused outright: this
// token is the only thing between the internet and the creator's message feed.
const MIN_TOKEN_LENGTH = 24;

export function overlayToken(): string | null {
  const t = (process.env.OVERLAY_TOKEN ?? "").trim();
  return t.length >= MIN_TOKEN_LENGTH ? t : null;
}

// Hash both sides so the comparison is constant-time regardless of length.
export function checkOverlayToken(presented: string | null | undefined): boolean {
  const expected = overlayToken();
  if (!expected || typeof presented !== "string" || !presented) return false;
  const a = crypto.createHash("sha256").update(presented).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// ── Schema guard ────────────────────────────────────────────────────────────

// 42703 undefined_column / 42P01 undefined_table: the code is newer than the
// database. Callers turn this into a 503 that names the migration instead of
// an anonymous 500.
export function isMissingSchema(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "42703" || code === "42P01";
}
export const MIGRATION_HINT =
  "The database is missing the overlay migration — apply supabase/migrations/0007_overlay.sql";

// ── Poll ────────────────────────────────────────────────────────────────────

// Profile id + tier ladder change rarely; every open overlay polls every two
// seconds. Cache them briefly per server instance.
const CONTEXT_TTL_MS = 20_000;
let contextCache: { at: number; profileId: string; tiers: Tier[] } | null = null;

async function overlayContext(): Promise<{ profileId: string; tiers: Tier[] } | null> {
  const now = Date.now();
  if (contextCache && now - contextCache.at < CONTEXT_TTL_MS) return contextCache;
  const profile = await getProfile();
  if (!profile) return null;
  const tiers = await getTiers(profile.id);
  contextCache = { at: now, profileId: profile.id, tiers: tiers.length ? tiers : DEFAULT_TIERS };
  return contextCache;
}

type Row = {
  id: string;
  sender_name: string | null;
  is_anonymous: boolean | null;
  message: string | null;
  amount: number;
  currency: string | null;
  tier_name: string | null;
  tier_color: string | null;
  status: string;
  shown_at: Date;
  dismissed_at: Date | null;
  fresh: boolean;
  is_test: boolean;
  age_ms: number;
};

function toAlert(row: Row, tiers: Tier[]): OverlayAlert {
  // lib/tiers.ts stays the single source of truth for amount → tier.
  const tier = tierForAmount(row.amount / 100, tiers);
  const id = row.is_test ? `test:${row.id}` : row.id;
  return {
    key: row.is_test ? id : `${row.id}:${new Date(row.shown_at).getTime()}`,
    id,
    sender: row.is_anonymous ? null : row.sender_name,
    message: row.message ?? "",
    amount: row.amount,
    currency: row.currency || "INR",
    tierName: row.tier_name || tier.name,
    tierColor: row.tier_color || tier.color,
    pinSeconds: tier.pin_seconds,
    test: row.is_test,
    ageMs: Math.max(0, Math.round(Number(row.age_ms) || 0)),
  };
}

// The oldest waiting rows, locked so that two overlays polling at the same
// instant never block each other or release the same row twice.
const nextApproved = (profileId: string, limit: number) => sql`
  select id from superchats
  where profile_id = ${profileId} and status = 'approved'
  order by paid_at asc nulls last, created_at asc, id asc
  limit ${limit}
  for update skip locked
`;

// One statement, one round trip:
//   1. release up to `release` waiting rows ('approved' → 'shown'), oldest
//      payment first;
//   2. everything shown in the last 15 minutes. The last 30 seconds of it is
//      what other overlays (and a just-reloaded one) still need to display;
//      the rest is only inspected for take-downs;
//   3. test alerts fired in the last 30 seconds.
// The data-modifying CTE and the outer SELECT share a snapshot, so a row
// released in (1) is not also returned by (2).
//
// `release` is 0 for preview overlays: they watch, they never consume.
export async function pollOverlay(release: number): Promise<PollResult | null> {
  const ctx = await overlayContext();
  if (!ctx) return null;
  const { profileId, tiers } = ctx;
  const limit = Math.max(0, Math.min(2, Math.floor(release) || 0));

  const rows = await sql<Row[]>`
    with released as (
      update superchats s
      set status = 'shown', shown_at = now(), dismissed_at = null
      where s.id in (${nextApproved(profileId, limit)})
      returning s.id, s.sender_name, s.is_anonymous, s.message, s.amount, s.currency,
                s.tier_name, s.tier_color, s.status, s.shown_at, s.dismissed_at
    )
    select id, sender_name, is_anonymous, message, amount, currency, tier_name, tier_color,
           status, shown_at, dismissed_at, true as fresh, false as is_test,
           0::float8 as age_ms
    from released
    union all
    select id, sender_name, is_anonymous, message, amount, currency, tier_name, tier_color,
           status, shown_at, dismissed_at,
           shown_at > now() - interval '30 seconds' as fresh, false as is_test,
           (extract(epoch from now() - shown_at) * 1000)::float8 as age_ms
    from superchats
    where profile_id = ${profileId}
      and shown_at > now() - interval '15 minutes'
    union all
    select id, sender_name, false, message, amount, currency, tier_name, tier_color,
           'shown', created_at, null::timestamptz, true, true,
           (extract(epoch from now() - created_at) * 1000)::float8
    from overlay_test_alerts
    where profile_id = ${profileId}
      and created_at > now() - interval '30 seconds'
    order by shown_at asc, id asc
  `;

  const alerts = new Map<string, OverlayAlert>();
  const revoked = new Set<string>();
  for (const row of rows) {
    const live = row.status === "shown" && !row.dismissed_at;
    if (!row.is_test && !live) {
      revoked.add(row.id);
      continue;
    }
    if (!row.fresh) continue;
    const alert = toAlert(row, tiers);
    alerts.set(alert.key, alert);
  }
  return { alerts: [...alerts.values()], revoked: [...revoked] };
}

// ── Board (ticker / wall) ───────────────────────────────────────────────────

const BOARD_LIMIT = 40;

// Everything still pinned, newest first. A snapshot, not a queue: a hidden,
// skipped, refunded or expired chat is simply absent from the next one.
//
// Read-only unless `release`. A board normally sits next to an alert overlay;
// if it consumed the queue, a ticker open on every scene would use up alerts
// while the alert source is off. `release` is for creators with no alert
// overlay (?solo=1), whose chats would otherwise stay 'approved' forever.
export async function pollBoard(release: boolean): Promise<{ items: BoardItem[] } | null> {
  const ctx = await overlayContext();
  if (!ctx) return null;
  const { profileId, tiers } = ctx;
  if (release) {
    await sql`
      update superchats set status = 'shown', shown_at = now(), dismissed_at = null
      where id in (${nextApproved(profileId, 5)})
    `;
  }
  const rows = await sql<Row[]>`
    select id, sender_name, is_anonymous, message, amount, currency, tier_name, tier_color,
           status, shown_at, dismissed_at, true as fresh, false as is_test,
           (extract(epoch from now() - shown_at) * 1000)::float8 as age_ms
    from superchats
    where profile_id = ${profileId} and status = 'shown' and dismissed_at is null
      and shown_at > now() - make_interval(secs => ${BOARD_MAX_SECONDS})
    union all
    select id, sender_name, false, message, amount, currency, tier_name, tier_color,
           'shown', created_at, null::timestamptz, true, true,
           (extract(epoch from now() - created_at) * 1000)::float8
    from overlay_test_alerts
    where profile_id = ${profileId} and created_at > now() - interval '1 minute'
    order by shown_at desc, id desc
  `;
  const items = rows
    .map((row) => {
      const alert = toAlert(row, tiers);
      return { ...alert, remainingMs: boardRemainingMs(alert) };
    })
    .filter((i) => i.remainingMs > 0)
    .slice(0, BOARD_LIMIT);
  return { items };
}

// ── Test alerts ─────────────────────────────────────────────────────────────

const TEST_MESSAGES = [
  "This is a test Super Chat — if you can read this on stream, the overlay works!",
  "Testing, testing… GG, love the stream ❤️",
  "Test alert from the dashboard. Looking good!",
];

// Goes through the same tier rules as a real payment (lib/tiers.ts), so the
// test shows exactly what a paying viewer at that amount would get.
export async function fireTestAlert(input: {
  amount: number; // ₹
  message?: string;
  name?: string | null;
}): Promise<OverlayAlert | null> {
  const profile = await getProfile();
  if (!profile) return null;
  const tierRows = await getTiers(profile.id);
  const tiers = tierRows.length ? tierRows : DEFAULT_TIERS;
  const tier = tierForAmount(input.amount, tiers);
  const message = clampMessage(
    input.message?.trim() || TEST_MESSAGES[Math.floor(Math.random() * TEST_MESSAGES.length)],
    tier
  );

  // An hour-old test alert is dead weight; clear as we go.
  await sql`
    delete from overlay_test_alerts
    where profile_id = ${profile.id} and created_at < now() - interval '1 hour'
  `;
  const [row] = await sql<Row[]>`
    insert into overlay_test_alerts
      (profile_id, sender_name, message, amount, currency, tier_name, tier_color)
    values
      (${profile.id}, ${input.name ?? "Test viewer"}, ${message}, ${input.amount * 100},
       ${profile.currency || "INR"}, ${tier.name}, ${tier.color})
    returning id, sender_name, false as is_anonymous, message, amount, currency, tier_name,
              tier_color, 'shown' as status, created_at as shown_at,
              null::timestamptz as dismissed_at, true as fresh, true as is_test,
              0::float8 as age_ms
  `;
  return row ? toAlert(row, tiers) : null;
}
