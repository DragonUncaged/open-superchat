# OpenSuperChat — working notes

Self-hosted Super Chat for creators. Source of truth: `docs/technical-design.md` (architecture)
and `docs/design.md` (visual/UX brief). Design mockups live in the Claude Design project
"Tip Page.dc.html" (34409a56-892c-4399-99b9-2d48077d4a6e).

## Stack

Next.js 15 (App Router, TS) · Tailwind v4 (present, lightly used — tip page is inline-styled to
match the design 1:1) · `postgres` (postgres.js) for server-side DB access · `razorpay` SDK.

## Decisions / gotchas

- **DB access**: server routes talk straight to Supabase Postgres via `DATABASE_URL`
  (session pooler `aws-1-ap-southeast-1.pooler.supabase.com:5432`, user
  `postgres.otetawcuwpptnowmowgd`). The direct `db.<ref>.supabase.co` host is IPv6-only and does
  not resolve here — always use the pooler. Swap to `@supabase/supabase-js` + service role when
  Auth/Realtime milestones land (keys not yet pasted into `.env.local`).
- **Amounts**: stored in **paise** in `superchats.amount`; ₹ (major units) everywhere in UI and
  in `tiers.min_amount`.
- **Tier enforcement**: `lib/tiers.ts` is the single source of truth; `/api/orders` re-derives
  the tier and truncates the message server-side. Client limits are UX only.
- **Verify vs webhook**: `/api/verify` (Checkout fast-path) also applies the moderation gate so
  local dev works without a webhook. `/api/webhook` is authoritative and idempotent
  (first-transition-only via status guard); Realtime broadcast is a TODO stub inside it.
- **Moderation gate**: `lib/moderation.ts` — auto / approve / hold_below from `profiles`.
- **No seeded admin**: `0001` used to insert the original author's email into `admins`, so every
  self-hoster who ran the migrations granted that address dashboard admin on their own
  deployment — a backdoor, since the allowlist gates signup, the dashboard and all RLS.
  The seed is gone; `0006_drop_seeded_admin.sql` removes it from existing installs (skipped
  when it is the only admin, so it can't lock anyone out). A fresh install therefore has **no**
  members and nobody can sign up: `BOOTSTRAP_ADMIN_EMAIL` claims the home creator once, honoured
  only while that creator has no members (`insert … where not exists`, so it's atomic and inert
  afterwards). Never put an identity in a migration.
- **README screenshots** are taken from a local database with `@example.com` accounts and a
  placeholder Razorpay key. Never screenshot the real dashboard for docs.
- **Access**: per creator, in `members` (see "Creators, members, sign-up"). `admins` is a leftover
  that nothing reads.
- **CSP**: lives in `next.config.ts`. `script-src` MUST keep `'unsafe-inline'` — the App
  Router streams its RSC payload through inline `self.__next_f.push(...)` tags, so a
  nonce-less `script-src 'self'` blocks hydration and the tip page renders but is dead.
  Razorpay needs `https://*.razorpay.com` in script-src (checkout.js + cdn risk bundle) and
  frame-src (the Checkout iframe is on api.razorpay.com). Always re-verify in a browser after
  touching it — a broken CSP fails silently server-side.
- **CSRF**: `lib/csrf.ts` compares the Origin/Referer **host** against the host this
  request was addressed to (`X-Forwarded-Host` when `TRUST_PROXY!==false`, else `Host`),
  plus `NEXT_PUBLIC_APP_URL` if set. It must not key off `NEXT_PUBLIC_APP_URL` alone:
  Next.js inlines `NEXT_PUBLIC_*` at **build** time, so a self-hoster who builds once and
  sets it at run time gets a silent 403 on every POST (tip, verify, signup, settings).
  Scheme is deliberately not compared — `Host` carries none, and guessing breaks behind
  TLS-terminating proxies.
- **Rate limiting**: keyed on `X-Forwarded-For`, which clients control. `TRUST_PROXY=false`
  disables that (everyone shares one bucket) for deployments with no reverse proxy in front.
  The bucket Map is capped at 20k keys with a shared overflow bucket beyond that.
- **Request bodies**: App Router route handlers have **no** default size limit (Pages API
  routes did: 1 MB via `bodyParser.sizeLimit`). `req.json()`/`req.text()` buffer whatever
  arrives before any of our code runs, so every handler must read through
  `lib/body.ts` (`readJsonBody` 64 KB, `readTextBody` 256 KB for the webhook), which aborts
  the stream at the cap and returns 413. `next.config.ts` used to claim this with
  `serverRuntimeConfig: { maxDynamic }` — a total no-op (`serverRuntimeConfig` only reaches
  code via `getConfig()` from `next/config`, `maxDynamic` isn't an option, and Next 16 drops
  the mechanism). Measured before the fix: 6×60 MB posts to the unauthenticated webhook grew
  RSS by ~557 MB.
- **Post-login redirect**: `?next=` goes through `lib/nav.ts safeNextPath()` in *both*
  `LoginClient` and `/auth/callback`. `startsWith("/")` is not sufficient — `//evil.com`
  and `/\evil.com` pass it and resolve to another origin, and Next's router hard-navigates
  when `new URL(href, location.href).origin` differs.
- **Vercel deploys and commit author**: the repo is private on a Hobby team, so Vercel only
  deploys commits whose author email belongs to the team owner's GitHub account. A clone with no
  `git config user.email` commits as `user@host.local`, and the push shows up as "Deployment was
  blocked" with no build log while the old version stays live. Set the GitHub no-reply address
  before committing, and check the deployment state after a push.
- **Critical CSS**: `app/layout.tsx` inlines the base rules (box-sizing, body colours, the
  desktop/mobile split) so pages survive `globals.css` not loading. Change both together.
- **Tip page states**: `?debug=1` shows the Default/Processing/Success/Failed preview chips.
- Port 3000 is often taken by another project; `npm run dev` lands on 3001.

## Done (2026-07-07)

Scaffold · schema+seed applied (`supabase/migrations/0001_init.sql`) · tier lib · tip page
(desktop+mobile, all states, real Checkout) · orders/verify/webhook/health/admins/settings APIs ·
settings page (profile, admin allowlist, connection status). Verified end-to-end in test mode.

Payment flows tested with real test-mode payments: captured card payment → verify → `approved`
(pay_TAN15t9g1HbUZN), and failed payments → client `payment.failed` → failed overlay. Note:
a *failed* payment only reaches the DB (`status='failed'`) via the webhook — the client event
just drives the UI — so rows stay `created` until the webhook is configured.

**UPI**: disabled at the Razorpay account level (`/v1/preferences` → `upi: false`); enable in
Dashboard (Test Mode) → Account & Settings → Payment methods. Zero code changes needed —
Checkout auto-surfaces UPI once enabled (§15). Test VPAs: `success@razorpay` / `failure@razorpay`.

## Auth (done 2026-07-07)

Supabase Auth (publishable key `sb_publishable_...` in .env.local) + `@supabase/ssr`.
`middleware.ts` (session gate for /dashboard and /start) → `app/dashboard/layout.tsx` → every API
through `lib/access.ts`. Unless `CREATOR_SIGNUP` is on, signup is members-only, checked in
`/api/auth/signup` BEFORE account creation; magic links use `shouldCreateUser: false`.
Roles: members.role ∈ admin|viewer; APIs enforce viewer read-only; last-admin delete blocked.
The first account was email-confirmed via SQL (`auth.users.email_confirmed_at`)
because project "Confirm email" is ON; future members confirm via the emailed link.
Stale `created` superchats swept after 24h inside /api/orders.

## Data retention + failed-payment cleanup (done 2026-07-07)

- 0004 adds `profiles.retention_mode` (unlimited|count|days) + `retention_count` (def 2000) +
  `retention_days` (def 7). `lib/retention.ts applyRetention()` enforces it; called
  opportunistically in `/api/orders` alongside the 24h sweep of unpaid `created`/`failed` rows.
- Settings page has a "Data retention" card (admin-only) with the three modes.
- Retention only counts and deletes **paid** rows (`status not in ('created','failed')`).
  Unpaid rows belong to the 24h sweep. Counting them let 15 abandoned checkouts wipe all 10
  paid chats under "keep last 10" (measured on a local DB), and deleting them dropped orders
  that were still about to be paid.
- Webhook `payment.failed` **marks** the row `failed`; it does not delete it. (It used to
  delete it on the theory "no money moved". Wrong: Razorpay times a silent bank out as failed
  after ~10 min, then polls for up to 3 days and captures it if the bank says yes, i.e. late
  authorisation. The capture then hit an unknown order and the viewer's payment vanished.)
  Both capture paths already advance a `failed` row; the 24h sweep still removes the ones that
  stay unpaid. Open decision: the sweep window (24h) is shorter than Razorpay's 3-day polling
  window; captures that arrive after it are logged by the webhook, not recovered.
- **Verify usually wins the race.** The browser calls `/api/verify` the moment Checkout returns,
  so in `auto` mode it's verify, not the webhook, that moves the row to `approved`. The webhook
  therefore records `razorpay_fee` in a second update when its transition matched nothing. (The
  overlay needs no hook on either path: an `approved` row is already queued.)
- Tip page: once Checkout's success `handler` fires the money is taken, so a verify failure
  shows the "unconfirmed" screen (payment ID, "don't pay again"), never "Payment failed — no
  money was deducted".
- `tier_name`/`tier_color` are denormalized snapshots (correct even if a creator later edits a
  tier's color/threshold); `razorpay_fee` (paise, webhook-only) powers real net-after-fee;
  `shown_at` = when the overlay queue released it (see "Overlay" below).

## Overlay + live feed + moderation (done 2026-12-21)

- **Queue, not Broadcast** (deliberate departure from technical-design §7, recorded there).
  `superchats.status='approved'` is the overlay queue. `POST /api/overlay/poll` releases the
  oldest approved row → `shown` (stamps `shown_at`, `FOR UPDATE SKIP LOCKED`) and returns
  everything shown in the last 30s, so N overlays all show every alert. The overlay asks for
  one more only when nothing is waiting (`wantFromServer`), so a reload loses at most one
  released alert (and Replay brings it back). Preview overlays (dashboard) poll with want=0.
- **Take-downs**: hide / skip / refund of something shown in the last 15 min comes back in
  `revoked`; overlays drop it from screen or queue. `dismissed_at` (0007) = off screen but kept
  in history; `skip` from `approved` = `shown` + `dismissed_at`, `shown_at` null ("Skipped").
- **Alert length ≠ pin_seconds.** Tier pins (15s → 1h → "until dismissed") are YouTube
  ticker-pin times; one-at-a-time alerts that long would block the queue for an hour.
  `alertSeconds()` keeps the ladder's order on a 6–20s log scale (0 → 24s) and shortens when 3+
  are waiting. Ticker/wall modes are where the real pin durations belong.
- **First poll after a (re)load** only takes alerts < 4s old (OBS reloads sources on scene
  switch by default); `ageMs` comes from the DB clock, not the browser's.
- **Test alerts** live in `overlay_test_alerts` (deleted after 1h), never in `superchats`, so
  earnings/history/retention never need an `is_test` filter.
- **Token**: names the creator as well as proving access (`overlayContext(token)`). Generated per
  creator into `creator_secrets`; a 24+ char `OVERLAY_TOKEN` wins for the home creator. Contexts are
  cached 20s per instance, so a reset link dies within that. Sent as a header (not query) by the overlay page; only the page URL has it.
  `/api/overlay/url` is admin-only (holders can release alerts).
- **Moderation** transitions live in `lib/alert.ts MODERATION_FROM`; `/api/moderate` checks
  them inside the UPDATE (race-safe, 409 on mismatch); the feed offers buttons from the same
  table. Refunded rows can never be moderated back on stream.
- Missing 0007 ⇒ overlay/feed/moderate/test-alert answer 503 naming the migration; the payment
  path doesn't touch anything 0007 adds.
- `npm test` = `node --test lib/*.test.ts` (Node ≥ 22.18 strips types natively; tsconfig has
  `allowImportingTsExtensions` so tests import `./x.ts`). Pure modules only — `lib/alert.ts`,
  `lib/tiers.ts`, `lib/nav.ts` must stay import-free for that.
- Post-login default is `/dashboard` (Earnings).

## Overlay ticker / wall (done 2026-12-22)

- `lib/overlay-options.ts` is the only place overlay URL params are parsed or built.
- Boards poll the same route with `{board: true}` and get a **snapshot** of what is still pinned
  (`pollBoard`), so skip / hide / refund need no `revoked` list. Real tier pins apply; "until
  dismissed" is capped at 12h so last week's chats don't return.
- **Boards don't consume the queue** unless `solo=1` (creator has no alert overlay). Otherwise a
  ticker on every scene would use up alerts while the alert source is off.
- `min=` (alert mode) is client-side: small chats are still released, so they reach the boards.
- `components/overlay/poll.ts` + `OverlayStage.tsx` are shared by every mode.

## Earnings + history (done 2026-12-22)

- **Earned = paid and not refunded, including `hidden`** (departure from technical-design §8):
  hiding takes a chat off stream, the creator keeps the money. Refunds are reported separately.
- **Days are IST** (`REPORT_TZ` in `lib/report.ts`), never the DB's UTC.
- Deltas compare with the **same elapsed slice** of the previous period, not all of it.
- Fees: `razorpay_fee` where the webhook stored it, else `profiles.fee_percent`; the UI says how
  many are estimated. Without a webhook every fee is an estimate.
- Totals only cover rows retention has kept; the page says so when retention is on.
- **postgres.js gotcha**: a param written `${x}::timestamptz` goes through a JS `Date`
  (`-infinity` throws, microseconds are lost, keyset paging skips rows). Write
  `${x}::text::timestamptz`.
- CSV cells go through `csvCell()` (formula injection: names and messages are strangers' text).
- `lib/report.ts` is pure and import-free (unit-tested); SQL is in `lib/stats.ts`, `lib/history.ts`.

## One creator or many (steps 1 and 2 of 3 done 2026-12-22)

- `PLATFORM_MODE=true` ⇒ tip pages at `/<username>/tip`, `/tip` redirects to the home creator.
  Unset (default) ⇒ self-hosted: `/tip` only, `/<username>/…` is a 404, usernames are ignored.
  Read at request time (`lib/mode.ts`), never `NEXT_PUBLIC_*`.
- **Home creator** = oldest profile = `getProfile()`. `OVERLAY_TOKEN` and the env Razorpay
  keys belong to it. Dashboard code gets its creator from `dashboardAccess()`, never `getProfile()`. Public code must not call `getProfile()`: use
  `lib/creators.ts`, and read moderation rules from the row's own profile (verify + webhook do).
- **Money guard**: `acceptsPayments()` is true only for the home creator, and `/api/orders`
  refuses others *before* calling Razorpay, because the env keys would pay the wrong person.
  Don't relax it until creators can connect their own account (step 3).
- `/` is the platform's own front page (`components/home/`) and names no creator; self-hosted, it
  redirects to `/tip`. `/tip` still goes to the home creator because that link was already shared.
- An unknown username is a 404, never the generic "Creator" fallback or the home creator.
- `lib/handle.ts` owns username rules. A test fails if a new top-level route isn't reserved.
- Only the home creator gets the ✓ badge; a tick on everyone would vouch for impersonators.

## Creators, members, sign-up (step 2, done 2026-12-22)

- `dashboardAccess(req, "viewer"|"admin")` is the only gate for dashboard APIs. Use its `profile.id`
  in **every** query; ids from the client only ever pick among the caller's memberships.
- The tab says which dashboard it shows (`X-Creator-Id`, added by `DashboardProvider`'s fetch;
  `?creator=` on the CSV link). The `osc-creator` cookie only picks what a fresh load opens.
- **RLS has no policies on purpose**: the Data API gets nothing. Don't add member policies back. A
  member who can write `profiles.created_at` could become the home creator, whom the env keys pay.
- Never put a secret on `profiles` (view-only members receive that row): use `creator_secrets`.
- `old_handles`: a renamed creator's last 3 usernames still lead to them and can't be claimed.
  Username changes and page creation share one advisory lock (`lib/creators.ts`).
- Membership is by **confirmed** email; `profiles.user_id` marks the account that made the page (null
  for home). A co-admin can still remove that account from its own page: decide before step 3 puts
  money behind it.
- `CREATOR_SIGNUP=true` opens account + page creation (`/start`). Keep it off until step 3, and until
  Supabase has custom SMTP (the built-in mailer only reaches the project's own team) and
  `<site>/**` in its redirect allow list.
- Migration first, then code: the previous version runs fine on 0008; this one needs it (503 without).

## Public demo (done 2026-12-22)

- `/demo` (platform mode only, 404 self-hosted): the real dashboard screens and tip page with
  made-up data, no login. **Never hand out a shared "viewer" login instead**: view-only members
  read real names, messages, payment IDs and member emails (dashboard and RLS alike), and anyone
  holding a shared password can change it through Supabase Auth.
- Dashboard and overlay components get `fetch` and their link base from `useDashboard()`
  (`components/dashboard/api.ts`), never the global `fetch` or a literal `/dashboard/…`. The demo
  provides one that answers from `localStorage` via `lib/demo.ts`; it makes no server calls.
- `lib/demo.ts` mirrors the API responses by hand. Change an API's shape or the overlay queue
  rules ⇒ change it there too. A new dashboard API needs a case there or the demo shows a 404.
- The demo's preview is its overlay (`preview={!demo}`, `solo={demo}`): nobody has OBS on it, so
  otherwise chats would queue forever. Background tabs don't release.

## Next milestones (per §12 build order)

0. Platform step 3: each creator connects their own Razorpay (keys encrypted at rest).

5. Razorpay webhook for real (create in dashboard → tunnel → paste `RAZORPAY_WEBHOOK_SECRET`).
6. Overlay TTS and sound volume.
7. Goals, setup wizard.
