# OpenSuperChat

A self-hostable, open-source **Super Chat** for creators. Viewers pay + attach a message through
the creator's **own Razorpay account** — money goes straight to you (0% platform cut, only
Razorpay's standard fees). Paid messages animate on a real-time **OBS overlay** during the stream.
**The amount decides the color, max message length, and pin duration** — YouTube's Super Chat
ladder, without YouTube's 30%.

Built with **Next.js (App Router) + TypeScript**, **Supabase** (Postgres + Auth + Realtime),
**Razorpay** (Orders + Checkout + webhooks).

> Full specs: [`docs/technical-design.md`](docs/technical-design.md) (architecture) and
> [`docs/design.md`](docs/design.md) (visual/UX brief). Working notes: [`CLAUDE.md`](CLAUDE.md).

## Screenshots

### Public tip page — the amount ignites the whole card into its tier color

| Desktop | Mobile (Red tier) |
|---------|-------------------|
| ![Tip page, desktop](docs/screenshots/tip-desktop.png) | ![Tip page on a phone, Red tier](docs/screenshots/tip-mobile.png) |

### Allowlisted login &amp; role-based dashboard access

| Login (allowlist only) | Settings → Dashboard access (admin vs view-only) |
|------------------------|--------------------------------------------------|
| ![Login](docs/screenshots/login.png) | ![Settings, dashboard access](docs/screenshots/settings.png) |

More: [the whole Settings page](docs/screenshots/settings-retention.png), with moderation, data
retention and connections.

## Features (current state)

- **One creator or many** — self-host for yourself with the tip page at `/tip` (default), or set
  `PLATFORM_MODE=true` for a page per creator at `/<username>/tip`. With
  `CREATOR_SIGNUP=true` anyone can make a page. Work in progress: only the first creator can be
  paid so far.
- **Try it without an account** — in platform mode, `/demo` is a playground with made-up data: send
  a Super Chat as a viewer, then watch it arrive on the stream as the creator. It runs entirely in
  the visitor's browser.
- **Public tip page** (`/tip`) — mobile-first, tier colors ignite as the amount rises, live
  character counter bound to the tier, "add ₹X to keep your full message" nudge, live on-stream
  preview, anonymous mode, confetti success state. Desktop + mobile layouts.
- **Payments** — Razorpay Orders + Checkout. Tier and message length are re-derived and enforced
  **server-side**; the webhook is the authoritative source of truth and is idempotent.
- **Login & access control** — invited emails only by default, email/password + magic link,
  **admin vs view-only roles** per creator, access-denied screen. Every dashboard request looks up
  the account's membership of that creator; Supabase's Data API gets no access to any table.
- **OBS overlay** (`/overlay?token=…`) — transparent 1920×1080 Browser Source. Alerts play one
  at a time in the tier colour, longer for bigger tiers, with a chime and a bigger entrance from
  ₹1,000. Backed by a queue in Postgres, so an alert paid while OBS is closed or reconnecting
  still plays when it comes back.
- **Earnings** (`/dashboard`) — today / week / month / all time: earned, net after Razorpay fees,
  change vs the same point of the previous period, chart, tier breakdown, top supporters.
- **History** (`/dashboard/history`) — every paid Super Chat, filter and search, **CSV export**.
- **Ticker and wall overlays** (`&mode=ticker`, `&mode=wall`) — recent Super Chats pinned for
  their tier's full time, next to the alert overlay or instead of it.
- **Live feed + moderation** (`/dashboard/feed`) — incoming Super Chats, a "held for approval"
  section, Approve / Skip / Hide / Replay (hiding an alert takes it off stream within ~2s),
  copy-overlay-URL, **fire a test Super Chat** and a live preview of the overlay.
- **Settings** (`/dashboard/settings`) — profile (name, tagline, LIVE badge), **moderation mode**
  (auto-show / approve first / hold below ₹X), **dashboard access manager** (add/remove members,
  choose role, last-admin lockout protection), data retention, connection status.

Not built yet (next milestones): setup wizard, goals, text-to-speech.

## The tier ladder

| Tier | Min ₹ | Color | Max chars | Pinned |
|------|-------|-------|-----------|--------|
| Blue | 29 | `#2196F3` | 50 | ~15s ticker |
| Light Blue | 80 | `#00B8D4` | 100 | ~30s ticker |
| Green | 200 | `#00C853` | 150 | 2 min |
| Yellow | 450 | `#FFC400` | 200 | 5 min |
| Orange | 1,000 | `#FF6D00` | 225 | 10 min |
| Magenta | 2,000 | `#F50057` | 250 | 30 min |
| Red | 5,000 | `#D50000` | 270 | 1 hour |
| Deep Red | 10,000 | `#B71C1C` | 350 | until dismissed |

Seeded into the `tiers` table; editable per creator.

## Setup

### 1. Prerequisites

- Node 20+ · a [Supabase](https://supabase.com) project · a [Razorpay](https://razorpay.com)
  account (test keys are fine to start)

### 2. Install & configure

```bash
git clone <this repo> && cd open-superchat
npm install
cp .env.example .env.local
```

Fill `.env.local`:

| Variable | Where to get it |
|----------|-----------------|
| `DATABASE_URL` | Supabase → Connect → **Session pooler** string (the direct `db.*` host is IPv6-only; use the pooler on IPv4 networks) |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Settings → API Keys → **publishable** key |
| `SUPABASE_SERVICE_ROLE_KEY` | same page → **secret** key (needed for the overlay milestone) |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay → Account & Settings → API Keys |
| `RAZORPAY_WEBHOOK_SECRET` | set when you create the webhook (step 5) |
| `OVERLAY_TOKEN` | optional: fixes the first creator's overlay link (`openssl rand -hex 24`). Without it, a private link is made for you |

### 3. Database

Apply the migrations in order against your Supabase Postgres:

```bash
for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -f "$f"; done
```

The schema deliberately seeds **no admin** — a hard-coded email in a migration would
be a standing backdoor into every deployment that ran it. So a fresh install starts
with no members, and because only members can sign up, nobody can get in
until you claim the instance. Do that with `BOOTSTRAP_ADMIN_EMAIL` in `.env.local`:

```bash
BOOTSTRAP_ADMIN_EMAIL=you@example.com
```

Sign up once at `/login` with that address and you become the first admin. The
variable is only honoured while the first creator has no members, so it can't be
used to escalate later — you can unset it afterwards. (Prefer SQL? `insert into members
(profile_id, email, role) select id, 'you@example.com', 'admin' from profiles order by
created_at limit 1;` does the same thing.)

Upgrading? Apply the new migrations **before** deploying the code. `0006` removes a
seeded address early versions had, and `0008` moves access from `admins` to `members`;
`select * from members` should list only people you recognise.

### 4. Run

```bash
npm run dev
```

- Tip page: `http://localhost:3000/tip`
- Dashboard: `http://localhost:3000/dashboard` → redirected to `/login` →
  **First time? Set a password** (only invited emails can create an account).
  If Supabase's *Confirm email* is on (default), click the link it emails you, then sign in.
- Overlay: **Live feed → Copy overlay URL**, then in OBS add a *Browser Source* with that URL at
  1920×1080. Pick the mode, position, sound and minimum alert
  amount there before copying; `&debug=1` also shows connection problems on screen. Hit **Fire a test alert** to check it end to end.
- Tests: `npm test` (unit tests for the tier ladder, overlay queue and redirect rules; needs
  Node 22.18+ for built-in TypeScript support).

Test payments: card `4100 2800 0000 1007` (success) · `5500 6700 0000 1002` (failure) · UPI
`success@razorpay` / `failure@razorpay` (UPI must be enabled in Razorpay → Payment Methods).

### 5. Webhook (authoritative payment path)

In the Razorpay dashboard create a webhook pointing at `https://<your-host>/api/webhook`
(use a tunnel like `ngrok`/`cloudflared` for local dev) with events `payment.captured`,
`payment.failed`, `refund.processed`, and paste its secret into `RAZORPAY_WEBHOOK_SECRET`.
Without it, the UI still works via the checkout fast-path, but failed/refunded payments never
reach the database and a buyer whose browser closes mid-payment won't be recorded.

## Access control model

- **Members, per creator** — the `members` table says who may open which creator's dashboard.
  Sign-up is refused server-side for any email not in it, and magic links won't create accounts
  either. On a platform, `CREATOR_SIGNUP=true` lets anyone create an account and a page of their
  own; an account still opens nothing but its own memberships.
- **Roles** — `admin` (full control) or `viewer` (read-only). Managed in Settings → Dashboard
  access. You can't remove or demote the last admin.
- **Enforcement** — middleware (session required for `/dashboard`), then a membership lookup in
  the dashboard layout and again in every API (`lib/access.ts`), which only ever touches that
  creator's rows. RLS is on for every table with no policies, so the publishable key and a
  member's own session can read nothing directly.
- **Overlay links** — one per creator, showing only their alerts. Reset it in Live feed if it leaks
  or after removing an admin.
- Payment routes (`/api/orders`, `/api/verify`, `/api/webhook`) are public by design — fans
  don't log in. They're rate-limited and enforce tiers server-side.

## Data notes

- Amounts are stored in **paise** (`superchats.amount`); tier thresholds are in ₹.
- A `superchats` row is inserted at **order creation** (`status='created'`), *before* payment —
  the webhook needs somewhere to land even if the buyer's browser dies. Rows that never get paid
  are swept automatically after 24 hours and are excluded from every stat/feed query
  (which filter on `status in ('paid','approved','shown')`).
- Status lifecycle: `created → paid → approved → shown`, with `hidden/refunded/failed` side-states.

## Security posture

Verified: HMAC signature checks on both payment paths (timing-safe), server-side tier/length
enforcement, parameterized SQL throughout, text-only rendering (no HTML sinks), RLS on all
tables, secrets only in `.env.local` (gitignored). Rate limiting is in-memory (dev-grade) — put
Redis/Upstash behind it before heavy production use, and consider Cloudflare Access in front of
`/dashboard` as an extra wall (see `docs/technical-design.md` §9).

## License

MIT (or your choice — this is your self-hosted deployment).
