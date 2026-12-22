# technical-design.md — OpenSuperChat

> **Handoff spec for Claude Code.** A self-hostable, open-source "Super Chat" for creators. Viewers pay + attach a message through the creator's **own Razorpay account** (money moves directly to them — 0% platform cut vs YouTube's 30%, only Razorpay's standard MDR). Verified payments push a message to a real-time **OBS overlay** shown on stream. **Amount decides color, max message length, and pin duration** (YouTube's Super Chat logic). Backed by **Supabase** (Postgres + Auth + Realtime), UI with **Next.js + shadcn/ui**. Reference product: **carryislive.com/tip**.

---

## 1. Goals & non-goals

**Goals**
- Clone → deploy → run in ~10 minutes with your own Razorpay keys + a Supabase project.
- Direct-to-creator payments (no marketplace/Route, no escrow) → creator keeps everything minus Razorpay MDR.
- Verified payment → message on an OBS overlay in near-real-time.
- **Amount-tiered messaging**: pay more → brighter color, longer message, longer pin (§6).
- **Earnings dashboard**: total earned, net-after-fees, trends, per-tier and per-supporter breakdowns.
- Moderation (approve / hide / skip). **Single-tenant self-host is primary**; multi-tenant is a documented stretch.

**Non-goals (v1):** not a payment aggregator; hold no funds; no Route/splits; no native mobile app (tip page is responsive web); no built-in video (we ride alongside OBS/YouTube).

---

## 2. Architecture

```mermaid
flowchart LR
    subgraph Viewer[Viewer phone/desktop]
      TP[Public tip page]
    end
    subgraph App[Next.js app - self-hosted / Vercel]
      TP -->|create order| API[/API routes/]
      DASH[Creator dashboard + earnings]
      OV[OBS overlay page]
    end
    subgraph SB[Supabase project]
      PG[(Postgres)]
      AUTH[Auth]
      RT[Realtime]
    end
    RZP[[Razorpay - creator's account]]

    API -->|Orders API| RZP
    TP -->|Checkout modal| RZP
    RZP -->|webhook: payment.captured| API
    API -->|insert superchat, service role| PG
    API -->|broadcast| RT
    OV -->|subscribe authorized channel| RT
    DASH -->|read / moderate / aggregate stats| PG
    DASH --> AUTH
```

**Components:** public tip page (collect + create order + Checkout), API route handlers (orders, verify, webhook, overlay-token, moderate, stats, settings), creator dashboard (auth-gated earnings + feed + moderation + settings + history), overlay page (transparent, Realtime-driven, queued animations), Supabase (data/auth/realtime), Razorpay (the creator's own account = the money rail).

---

## 3. Deployment models

**A. Single-tenant self-host (primary).** One deploy = one creator. Razorpay Key ID + **Key Secret in env vars** (never DB, never browser). The `settings` row holds only non-secret config. Auth + an `admins` allowlist protect the 1–3 owners who may log in (§9.2).

**B. Multi-tenant (stretch).** One deploy, many creators → Key Secrets **encrypted at rest** (Supabase Vault / app-level) + strict RLS isolation per `profile_id`. Real added complexity — document, don't build first.

> **Decision:** ship A first; keep `profile_id` on every row so B stays possible.

---

## 4. Data model (Postgres / Supabase)

```sql
create table profiles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id),
  handle        text unique,
  display_name  text not null,
  tagline       text,
  avatar_url    text,
  currency      text not null default 'INR',
  razorpay_key_id text,                                -- publishable, safe on client
  preset_amounts int[] default '{49,99,199,499,999,2000}',
  min_amount    int not null default 29,               -- major units (₹)
  moderation_mode text not null default 'auto'
    check (moderation_mode in ('auto','approve','hold_below')),
  hold_below_amount int default 0,
  fee_percent   numeric not null default 2.0,           -- for net-after-fee estimate in dashboard
  is_live       boolean default false,
  overlay_settings jsonb default '{}'::jsonb,
  created_at    timestamptz default now()
);

-- Dashboard access allowlist: the 1-3 people who may ever log in (single-tenant)
create table admins (
  email text primary key
);
-- seed: insert into admins values ('you@gmail.com'), ('cofounder@gmail.com');

-- Amount -> tier (seed with the 8 defaults from §6; editable per creator)
create table tiers (
  id          serial primary key,
  profile_id  uuid references profiles(id) on delete cascade,
  name        text not null,          -- 'Blue' ... 'Deep Red'
  color       text not null,          -- hex
  min_amount  int not null,           -- inclusive lower bound (₹)
  max_message int not null,           -- char limit
  pin_seconds int not null            -- 0 = ticker-only / not pinned
);

create table superchats (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid references profiles(id) on delete cascade,
  sender_name   text,                 -- null => Anonymous
  message       text,
  amount        int not null,         -- MINOR units (paise) — store what Razorpay uses
  currency      text not null default 'INR',
  tier_name     text,
  tier_color    text,
  razorpay_order_id   text,
  razorpay_payment_id text unique,    -- unique => webhook idempotency
  razorpay_fee  int,                  -- paise, from webhook if available (real net)
  status        text not null default 'created'
    check (status in ('created','paid','approved','shown','hidden','refunded','failed')),
  is_anonymous  boolean default false,
  created_at    timestamptz default now(),
  paid_at       timestamptz,
  shown_at      timestamptz
);
create index on superchats (profile_id, created_at desc);
create index on superchats (profile_id, status, paid_at);

create table goals (               -- optional/stretch
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references profiles(id) on delete cascade,
  title text not null,
  target_amount int not null,       -- ₹
  current_amount int not null default 0,
  color text, is_active boolean default true,
  created_at timestamptz default now()
);
```

**Status lifecycle:** `created` → `paid` → `approved` (auto in `auto` mode) → `shown`. `hidden` / `refunded` / `failed` are side-states.

**RLS:** enable it. Dashboard reads/writes are gated by the `admins` allowlist, not merely "is logged in" (see §9.2 for the policy + why). The **overlay never reads the table directly** — it gets pushed via Realtime Broadcast (§7), so no anon read policy on `superchats` is needed. Server-side inserts use the **service role key** (bypasses RLS) only after payment verification. Multi-tenant: every policy filters `profile_id` by `auth.uid()`.

---

## 5. Payment flow (critical path)

Razorpay **Orders API + Checkout**, verified **server-side**, with a **webhook as source of truth** (the browser can close, so never trust the client callback alone).

```mermaid
sequenceDiagram
    participant V as Viewer
    participant A as Next.js API
    participant R as Razorpay
    participant DB as Supabase
    participant O as Overlay
    V->>A: POST /api/orders {amount, name, message}
    A->>A: tierForAmount(amount): derive color/maxChars/pin; TRUNCATE message to maxChars
    A->>R: orders.create(amount, currency, receipt) [key_secret]
    R-->>A: order_id
    A->>DB: insert superchat (status='created', tier, truncated message)
    A-->>V: {order_id, key_id, prefill}
    V->>R: Checkout modal, pay (UPI/card/wallet)
    R-->>V: {payment_id, order_id, signature}
    V->>A: POST /api/verify {payment_id, order_id, signature}
    A->>A: HMAC_SHA256(order_id|payment_id, key_secret) == signature ?
    A->>DB: update status='paid' (fast-path UX)
    Note over R,A: Authoritative path
    R->>A: POST /api/webhook (payment.captured)
    A->>A: verify X-Razorpay-Signature with WEBHOOK_SECRET (raw body)
    A->>DB: upsert status paid/approved (idempotent on payment_id), store fee
    A->>O: Realtime broadcast: approved superchat
    O->>O: enqueue + animate + sound
```

**Two signatures, two secrets — don't mix:**
- **Checkout verify:** `HMAC_SHA256(order_id + "|" + payment_id, RAZORPAY_KEY_SECRET)` vs client `razorpay_signature`.
- **Webhook verify:** `HMAC_SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)` vs `X-Razorpay-Signature` header. **Use the raw body** (disable body parsing/mutation before hashing).

**Idempotency:** upsert on unique `razorpay_payment_id`; only broadcast on the first transition into `approved`.
**Moderation gate before broadcast:** `auto` → approve+broadcast now · `approve` → stay `paid` until a dashboard action flips to `approved` · `hold_below` → auto-approve if `amount >= hold_below_amount` else hold.
**Edge cases:** browser closed after paying → webhook still saves+shows (why webhook is authoritative) · dismissed modal → stays `created`, sweep stale rows · refund (`payment.refunded`) → mark `refunded` · duplicate webhook → idempotent, no double broadcast · **amount/limit tampering → always re-derive tier + re-truncate message server-side; never trust client amounts or lengths.**

---

## 6. Tier logic (clone-the-YouTube-rule) — client + server

The rule Ankit asked for: **the paid amount caps the message length** (and sets color + pin time). Character limits + pin durations below mirror YouTube's real Super Chat ladder; INR bands are our editable defaults.

**Seed data for `tiers`:**

| Tier | min ₹ | color | hex | max_message | pin_seconds |
|------|-------|-------|-----|-------------|-------------|
| Blue | 29 | Blue | `#2196F3` | 50 | 15 (ticker only) |
| Light Blue | 80 | Light Blue | `#00B8D4` | 100 | 30 (ticker only) |
| Green | 200 | Green | `#00C853` | 150 | 120 |
| Yellow | 450 | Yellow | `#FFC400` | 200 | 300 |
| Orange | 1000 | Orange | `#FF6D00` | 225 | 600 |
| Magenta | 2000 | Magenta | `#F50057` | 250 | 1800 |
| Red | 5000 | Red | `#D50000` | 270 | 3600 |
| Deep Red | 10000 | Deep Red | `#B71C1C` | 350 | 0 (until dismissed) |

> YouTube's true bottom tier = 0 chars (amount only). We default to 50 so ₹29 can still write something. Configurable.

**Single source of truth** (`/lib/tiers.ts`) used by BOTH the tip page (live) and the API (authoritative):

```ts
// amount in MAJOR units (₹). Returns the matching tier.
export function tierForAmount(amount: number, tiers: Tier[]): Tier {
  // tiers sorted ascending by min_amount; pick the highest whose min_amount <= amount
  return [...tiers].reverse().find(t => amount >= t.min_amount) ?? tiers[0];
}

export function clampMessage(message: string, tier: Tier): string {
  return message.slice(0, tier.max_message);
}
```

- **Client (tip page):** on every amount change, call `tierForAmount` → retint the card, show tier name, and set the message field's live counter/maxLength to `tier.max_message`. If the fan lowers the amount below their current message length, warn them.
- **Server (`/api/orders`):** re-derive `tierForAmount` from the requested amount and **truncate** the message to `tier.max_message` before creating the order + row. This is the enforcement that matters — client limits are UX only.

---

## 7. Realtime → overlay

**Supabase Realtime *Broadcast* from the server** (not raw Postgres Changes), because the overlay URL is effectively public and we don't want to expose `superchats` via an anon read policy.

1. On the **first** transition to `approved`, the server (service role) broadcasts on a per-creator private channel `overlay:{profile_id}`.
2. The overlay page first calls `GET /api/overlay-token?token={OVERLAY_TOKEN}`; the server validates the shared `OVERLAY_TOKEN` and returns a **short-lived channel authorization**.
3. Overlay subscribes with that token; receives `{sender, message, amount, tier_color, pin_seconds}`; animates. No DB read access.

**Overlay client:** maintain a **queue**, one alert at a time (never overlap), honor each tier's `pin_seconds`; preload + play per-tier sound; optional Web Speech API TTS above a threshold; modes `alert|ticker|wall` via `?mode=`; transparent, render at 1920×1080; reconnect on drop; **never `innerHTML` raw input** (XSS).

> Simpler fallback: Postgres Changes on `superchats where status='approved'` + a restrictive token-gated RLS policy. Broadcast is cleaner — prefer it.

> **As built (Dec 2026): a pull queue, not Broadcast.** `status='approved'` *is* the queue; the overlay polls `POST /api/overlay/poll` (token in the `X-Overlay-Token` header) every ~2s, and the poll moves the oldest approved row to `shown` (`FOR UPDATE SKIP LOCKED`) and returns everything released in the last 30s, so every open overlay shows every alert. Reasons: Broadcast is fire-and-forget, so an alert landing while OBS reloads or reconnects is lost although the viewer paid; and `/api/verify`, not the webhook, approves most payments, so a webhook-side broadcast would miss them. Realtime can be added later as a "poll now" nudge with the queue staying the source of truth. Test alerts live in `overlay_test_alerts`, never in `superchats`. See `lib/overlay.ts` and CLAUDE.md.

---

## 8. Earnings / analytics (the dashboard back-end)

> **As built (Dec 2026):** `hidden` rows count as earned (the creator keeps that money), days are IST, amounts of refunded chats are reported separately, and "live" is a 15s refetch. See `lib/stats.ts` and CLAUDE.md.

The dashboard is **read-only aggregates** over `superchats` where `status in ('paid','approved','shown')`. For MVP, compute on the fly with SQL (add a materialized view later if it gets heavy).

**`GET /api/stats?range=today|week|month|all`** returns:

```jsonc
{
  "gross": 4820000,          // paise
  "net_est": 4723600,        // gross - fee (razorpay_fee if present, else gross*fee_percent)
  "count": 137,
  "avg": 35182,              // paise
  "max": 1000000,            // paise (highest single)
  "unique_supporters": 89,
  "series": [{ "date": "2026-07-01", "amount": 210000, "count": 6 }, ...],
  "by_tier": [{ "tier": "Red", "amount": 3000000, "count": 5 }, ...],
  "top_supporters": [{ "name": "rahul_op", "amount": 250000, "count": 3 }, ...]
}
```

**Example aggregate queries** (parameterize `:pid` and the range):

```sql
-- headline totals
select
  coalesce(sum(amount),0)                             as gross,
  coalesce(sum(coalesce(razorpay_fee, amount*fee_percent/100)),0) as fee_est,
  count(*)                                            as count,
  coalesce(avg(amount),0)::int                        as avg,
  coalesce(max(amount),0)                             as max,
  count(distinct sender_name)                         as unique_supporters
from superchats
where profile_id = :pid and status in ('paid','approved','shown')
  and paid_at >= :range_start;

-- earnings over time (by day)
select date_trunc('day', paid_at)::date as date,
       sum(amount) as amount, count(*) as count
from superchats
where profile_id = :pid and status in ('paid','approved','shown')
  and paid_at >= :range_start
group by 1 order by 1;

-- by tier
select tier_name as tier, sum(amount) as amount, count(*) as count
from superchats
where profile_id = :pid and status in ('paid','approved','shown')
  and paid_at >= :range_start
group by 1 order by 2 desc;

-- top supporters (named only)
select sender_name as name, sum(amount) as amount, count(*) as count
from superchats
where profile_id = :pid and status in ('paid','approved','shown')
  and sender_name is not null and paid_at >= :range_start
group by 1 order by 2 desc limit 10;
```

**Live "today so far":** the dashboard subscribes to the same broadcast (or Postgres Changes on its own authed session) and increments the running total/count without refetching. **Net is an estimate** — real Razorpay fees vary by method (UPI is often ~0, cards ~2%); prefer the actual `razorpay_fee` from the webhook when present, fall back to `fee_percent`. State clearly in the UI that it's an estimate.

---

## 9. Security & access control

### 9.1 Secrets
- `RAZORPAY_KEY_ID` → server + safe on client (Checkout). `RAZORPAY_KEY_SECRET` → **server only**, env, never DB/repo/client. `RAZORPAY_WEBHOOK_SECRET` → server only. `SUPABASE_SERVICE_ROLE_KEY` → server only (post-verification inserts/broadcasts). `OVERLAY_TOKEN` → gates the overlay channel; unguessable; regenerable.

### 9.2 Dashboard access — allowlist, not open signup
> **As built (0008):** access is per creator, in `members`, checked by the server on every request (`lib/access.ts`). RLS is on with **no** policies: the Data API gets nothing. The `admins` policies below were instance-wide, so with several creators any member could have read everyone's rows. Sign-up can be opened with `CREATOR_SIGNUP=true`.

Only 1–3 known people may ever reach `/dashboard`. **Do not build a signup/user system** — use an **allowlist**. The real security boundary is the `admins` table + RLS, **not** the login page: even if a stranger authenticates, they get nothing unless their email is listed. Use two layers.

**Layer 1 — Supabase Auth allowlist (the built-in default; portable for anyone who self-hosts).** Handles Google login *and* email/password equally.

1. **Disable public sign-ups** in Supabase → Authentication → settings (strangers can't create accounts).
2. Seed the `admins` table (§4) with the allowed emails.
3. **RLS keys off `admins`** — this is what actually protects the money data:
```sql
create policy "admins read superchats" on superchats for select
  using ((auth.jwt() ->> 'email') in (select email from admins));
-- repeat the same using(...) for selects on profiles / tiers / goals,
-- and for any dashboard-side writes (update/insert/delete).
```
4. **`middleware.ts`** bounces non-admins off `/dashboard` — this is UX only; RLS is the guard:
```ts
// middleware.ts
import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

export async function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const supabase = createServerClient(/* url, anon key, cookie adapter over req/res */);
  const { data: { session } } = await supabase.auth.getSession();
  const admins = (process.env.ADMIN_EMAILS ?? '').toLowerCase().split(',').map(s => s.trim());
  const email = session?.user?.email?.toLowerCase();
  if (req.nextUrl.pathname.startsWith('/dashboard') && (!email || !admins.includes(email))) {
    return NextResponse.redirect(new URL('/login', req.url)); // or return a 404
  }
  return res;
}
export const config = { matcher: ['/dashboard/:path*'] };
```
> Verify current Supabase behavior on whether disabling signups also blocks a *first-time* Google login — the `admins` allowlist + RLS make it moot either way, which is exactly why we lean on the allowlist rather than the toggle.

**Layer 2 — Cloudflare Access in front of `/dashboard` (the "IAP" wall; strongest option, on your own deploy).** Cloudflare Access (Zero Trust, free tier) runs Google login *before the request ever reaches the app*, so the public literally cannot load the dashboard while `/tip` stays wide open — with **zero app code**. Run it **on top of** Layer 1 (defense in depth: Layer 1 still guards the origin if someone finds the direct URL).
- Cloudflare → Zero Trust → Access → Applications → **Add a self-hosted application**.
- Path: `dash.yourdomain.com` (or `yourdomain.com/dashboard*`).
- Policy: **Allow** → Include → **Emails** → your 2–3 addresses (or an Access group).
- Identity: Google (or the built-in one-time-PIN email).

**Why not Clerk here:** Clerk is good and *does* have a native Allowlist that restricts sign-ups to specific emails, so it would solve this alone. But you're already on Supabase for the DB; adding Clerk means running a second auth service and wiring its JWT into Supabase RLS — more moving parts than 2-3 users justify. Choose Clerk only if you weren't already using Supabase Auth or specifically want its polished prebuilt login UI.

**Recommended:** Supabase Auth + `admins` + RLS + signups disabled (built-in default), and Cloudflare Access in front of `/dashboard` on your own instance (hard wall). Result: `abc.com/tip` public, `abc.com/dashboard` loadable only by allowlisted emails. Single-tenant → no per-user data separation; every admin sees the one profile's earnings, so `admins` is the entire access model.

### 9.3 Abuse / hardening
**Rate-limit** `/api/orders` + `/api/verify` per IP. **Sanitize** name/message (strip HTML; enforce tier length server-side) before store + render. Optional profanity filter/blocklist at insert. Lock API CORS to app origin.

## 10. API surface (Next.js Route Handlers)

| Method | Route | Auth | Purpose |
|-------|-------|------|---------|
| `POST` | `/api/orders` | public + rate-limit | tierForAmount, truncate message, create Razorpay order, insert `created` |
| `POST` | `/api/verify` | public | Verify Checkout signature, mark `paid` (UX fast-path) |
| `POST` | `/api/webhook` | Razorpay sig | **Authoritative** — verify, upsert, store fee, moderation-gate, broadcast |
| `GET`  | `/api/overlay-token` | `OVERLAY_TOKEN` | Mint scoped Realtime channel authorization |
| `GET`  | `/api/stats` | dashboard session | Earnings aggregates (range param) for the dashboard |
| `POST` | `/api/moderate` | dashboard session | approve / hide / skip / replay |
| `GET`  | `/api/superchats` | dashboard session | Feed + history (paginated, filterable) |
| `POST` | `/api/settings` | dashboard session | Update profile / tiers / overlay settings |
| `POST` | `/api/test-alert` | dashboard session | Fire a fake broadcast to test the overlay |
| `GET`  | `/api/health` | public | Config check (is Razorpay configured?) for setup wizard |

> Every `dashboard session` route additionally requires the caller's email to be in `admins` — enforced by `middleware.ts` (page access) **and** RLS (data access). See §9.2.

## 11. Tech stack
Next.js (App Router) + TypeScript · Tailwind + shadcn/ui · Supabase JS v2 (`@supabase/ssr` for auth) · official `razorpay` Node SDK + Node `crypto` for signatures · **Recharts** (or Chart.js) for the dashboard charts · **Framer Motion** for overlay + feed animations · deploy on Vercel *or* `Dockerfile` + `docker-compose.yml` for self-host · Supabase Cloud free tier by default (self-hosted Supabase optional) · Node 20+.

## 12. Vibe-coding workflow with Claude Code (+ shadcn MCP + Supabase MCP)

**MCPs.** *Supabase MCP* → create tables/migrations, generate TS types, run read queries; use a **project-scoped token**, keep it **read-only** for exploration and only enable writes to apply **reviewed** migrations; never point it at prod with the service role casually. *shadcn/ui MCP* → browse the registry and install components (`button input dialog sonner table tabs switch card badge slider chart skeleton avatar`) instead of hand-copying. Grab each MCP's current install snippet from its docs (they change); in Claude Code it's roughly `claude mcp add ...`, tokens in shell env not the repo.

**Guardrails.** Forbid committing `.env` (agent writes only `.env.example`). One reviewed migration per change via the Supabase MCP. Feature branch per milestone so you can diff the agent's work.

**Build order (feed one milestone at a time):**
1. **Scaffold** — Next.js + TS + Tailwind + shadcn init; env plumbing; `.env.example`; `/api/health`.
2. **Schema** — via Supabase MCP: tables (§4) + seed the 8 tiers (§6) + RLS; generate types.
3. **Tier logic** — `/lib/tiers.ts` (`tierForAmount`, `clampMessage`) with unit tests; this underpins tip page + orders.
4. **Tip page** — the bold viewer FE (amount ↔ slider ↔ presets, live retint + glow, live char counter bound to tier), `/api/orders`, Checkout, `/api/verify` (Razorpay **test** keys).
5. **Webhook** — `/api/webhook` (raw-body signature verify, idempotent upsert, store fee, moderation gate). Test with Razorpay test webhooks + a tunnel.
6. **Realtime + overlay** — server Broadcast; overlay page (queue + Framer Motion + sound); `/api/overlay-token`; `/api/test-alert`.
7. **Auth + access control, then earnings dashboard** — first wire Supabase Auth (Google + email/pw), seed `admins`, disable public signups, add the `/dashboard` `middleware.ts` gate + allowlist RLS policies (§9.2), and a `/login` + access-denied screen. Then `/api/stats` + the aggregate queries (§8); hero stat, stat cards, chart, tier breakdown, leaderboard, live "today so far", skeletons/empty states.
8. **Live feed + moderation + settings + history/CSV.**
9. **Setup wizard** — first-run flow; "test connection" + "fire test alert".
10. **Stretch** — Goals; ticker/wall overlay modes; Docker packaging; README with the 10-minute setup.

**Prompt hygiene:** point Claude Code at *this file* + `design.md` as source of truth; keep a running `CLAUDE.md` of decisions so context survives sessions.

## 13. Project structure
```
/app
  /(public)/tip/page.tsx          # viewer tip page (bold FE)
  /(public)/overlay/page.tsx      # OBS browser source (transparent)
  /(dash)/dashboard/page.tsx      # EARNINGS home
  /(dash)/dashboard/{feed,history,overlay,goals,settings}/...
  /login/page.tsx                 # allowlisted login (Google + email/pw); access-denied state
  /setup/page.tsx                 # first-run wizard
  /api/{orders,verify,webhook,overlay-token,stats,moderate,superchats,settings,test-alert,health}/route.ts
middleware.ts                     # gates /dashboard against ADMIN_EMAILS (§9.2)
/lib
  tiers.ts                        # tierForAmount + clampMessage (shared)
  razorpay.ts                     # SDK client + signature helpers
  supabase/{server,client,admin}.ts
  realtime.ts                     # broadcast + subscribe helpers
  stats.ts                        # aggregate query builders
/components/ui/...                # shadcn
/supabase/migrations/...
.env.example  ·  Dockerfile  ·  docker-compose.yml
```

## 14. `.env.example`
```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=          # server only

# Razorpay (the CREATOR's own account)
NEXT_PUBLIC_RAZORPAY_KEY_ID=        # publishable, used by Checkout
RAZORPAY_KEY_SECRET=                # server only — NEVER commit
RAZORPAY_WEBHOOK_SECRET=            # server only

# Overlay
OVERLAY_TOKEN=                      # unguessable; gates the overlay channel

# Dashboard access (comma-separated allowlist — the 1-3 people who may log in)
ADMIN_EMAILS=you@gmail.com,cofounder@gmail.com

# App
NEXT_PUBLIC_APP_URL=https://tips.yourdomain.com
```

## 15. Open decisions / notes
- **Amounts in paise** (minor units) to match Razorpay + avoid float bugs; format to ₹ in UI.
- **UPI** is auto-surfaced by Razorpay Checkout (no separate integration) — the key India unlock; ensure it's enabled.
- **Net-after-fee is an estimate** unless you read the real `razorpay_fee` from the webhook; UPI ≈ 0, cards ≈ 2%. Label it as an estimate in the dashboard.
- **Anonymous** allowed, but still store `payment_id` for reconciliation; anonymous senders are excluded from the top-supporters leaderboard.
- **Legal/tax:** the creator's Razorpay account needs KYC and received money may have GST/income-tax implications. README should state the project handles no funds and is not legal/tax advice — the creator is the merchant of record. (Note: YouTube explicitly frames Super Chat as *not* a donation tool; if you market this for fundraising, get the framing/compliance right.)
- **Multi-tenant later:** encrypted secret storage (Vault) + strict RLS + per-creator webhook routing.
