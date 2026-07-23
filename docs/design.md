# design.md — OpenSuperChat

> Working title: **OpenSuperChat** (rename freely). A self-hosted, open-source "Super Chat" for creators. Viewers send money + a message via the creator's **own Razorpay account** (0% platform cut vs YouTube's 30%), and paid messages animate on-screen as an **OBS overlay** during the stream.

This is the **visual/UX brief for Claude Design**. Reference product to study: **carryislive.com/tip** (CarryMinati's live tip page) — a bold, dark, gaming-streamer tip experience, *not* a soft Ko-fi/Buy-Me-a-Coffee look. We want that energy.

---

## 1. Two audiences, two moods

- **Viewers** (paying fans) → the public tip page + payment flow. Must feel **bold, hype, celebratory, gaming-native, mobile-first**. This is a fan mid-livestream on their phone who wants their message on Carry's screen. Big type, neon tier glows, punchy motion, confetti. Think stream-overlay energy, esports, Discord-dark — *not* corporate, not pastel.
- **Creators** (streamers) → the dashboard. Must feel like a **clean, powerful pro tool**: an earnings command-center. Dark, dense-but-legible, Linear/Vercel-grade polish. Calm where the tip page is loud.

**Primary aesthetic for the viewer FE:** dark canvas (#0B0D12), a vivid brand accent, and the 8 **tier colors doing the emotional work** — the card visibly ignites into a brighter, glowier color as the fan drags the amount up. Rounded corners, glassy surfaces, soft outer glow on tier colors, snappy 250–400ms motion, a coin/chime + confetti on success.

---

## 2. The Super Chat tier system (signature — clone YouTube's logic)

The core mechanic Ankit asked to replicate: **the amount you pay decides your color, your max message length, and how long you stay pinned.** Character limits and pin durations below **mirror YouTube's actual Super Chat ladder**; only the INR amount bands are our (configurable) choice. Colors follow YouTube's blue→red spectrum so it's instantly familiar.

| Tier | Pay (₹, lower bound) | Color | Hex | Max message | On-screen pin |
|------|----------------------|-------|-----|-------------|---------------|
| 1 | ₹29 | Blue | `#2196F3` | 50 chars | ticker only, ~15s |
| 2 | ₹80 | Light Blue | `#00B8D4` | 100 chars | ticker only, ~30s |
| 3 | ₹200 | Green | `#00C853` | 150 chars | 2 min |
| 4 | ₹450 | Yellow | `#FFC400` | 200 chars | 5 min |
| 5 | ₹1,000 | Orange | `#FF6D00` | 225 chars | 10 min |
| 6 | ₹2,000 | Magenta | `#F50057` | 250 chars | 30 min |
| 7 | ₹5,000 | Red | `#D50000` | 270 chars | 1 hour |
| 8 | ₹10,000 | Deep Red | `#B71C1C` | 350 chars | 2 hr+ (until dismissed) |

> Note on the lowest tier: YouTube's true bottom tier allows **0** characters (amount only). For a tip tool that feels mean, so our default lets even ₹29 write a short 50-char line. Keep it configurable.

Design each tier card as: a solid **header band** in the tier color (username + amount pill, white text with a subtle shadow for contrast), a **body** area in the color at ~12% over the surface, message below. Tiers 5–8 get an animated **glow/shimmer** on the header and a bigger entrance. **Deliver a tier reference sheet** artboard showing all 8 stacked, plus a "same message at ₹40 vs ₹500" comparison so the escalation reads instantly.

---

## 3. Design tokens

Dark-first. A light variant only for the public tip page (creators may embed on bright pages).

```
/* Surfaces (dark) */
--bg:            #0B0D12   /* app background */
--surface:      #14171F   /* cards */
--surface-2:    #1C2029   /* raised / inputs */
--border:       #262B36
--text:         #F2F4F8
--text-muted:   #9AA3B2

/* Brand accent (CTAs / focus / links) — distinct from tier colors */
--brand:        #7C5CFF   /* electric violet */
--brand-hover:  #6A47F5
--brand-soft:   rgba(124, 92, 255, 0.14)

/* Glow helpers (used heavily on the viewer FE) */
--glow-tier:    0 0 24px  <tier-color at 55%>, 0 0 2px <tier-color>
--glow-brand:   0 0 32px  rgba(124,92,255,0.45)

/* Semantic */
--success: #00C853 · --danger: #FF5252 · --warning: #FFC400

/* Tier colors: see §2 */

/* Radii */
--radius-sm: 8px; --radius: 14px; --radius-lg: 22px; --radius-pill: 999px;

/* Type scale */
Display 44/52 bold · H1 30/38 · H2 22/28 · Body 15/24 · Small 13/20 · Mono for ₹ amounts, counters & code
```

**Typography:** a punchy geometric sans (Inter / Geist / Plus Jakarta Sans). The **₹ amount is a hero element** — heavy weight, large, tabular figures. Numbers everywhere use tabular/mono so they don't jitter when animating.

**Elevation:** cards = 1px `--border` + soft shadow; drama comes from tier **glows** + motion, not heavy drop shadows.

---

## 4. Screens

Design each at **desktop (1440)** and **mobile (390)** unless noted. Overlay = fixed 1920×1080 canvas (§5).

### 4.1 Public tip page (viewer-facing) — *top priority, make it cool*
The page a fan hits from a stream link (`/tip` or `/@handle`). **Mobile-first.** Everything on it — presets, tagline, avatar, tier thresholds — is creator-configurable via Settings (§4.11).

- **Hero:** creator avatar (with a glowing ring when live), display name, short tagline, a pulsing **"🔴 LIVE"** pill. Optional cover/banner. Set a hype tone.
- **The amount is the centerpiece:** a big animated ₹ figure. Preset chips (₹49 / ₹99 / ₹199 / ₹499 / ₹999 / ₹2000) **plus** a slider **plus** custom input — all bound together. As the amount changes: the **whole card retints to the tier color, the glow intensifies, and the tier name animates in** ("Orange Super Chat"). This is the signature delight moment — spend real design effort here.
- **Message field** with a **live character counter that reflects the current tier's max** (e.g. ₹40 → "0/50", ₹500 → "0/225"). Counter turns `--danger` at the limit; if the fan lowers the amount below their message's length, nudge them ("Add ₹160 to keep your full message"). This is the visible expression of the clone-the-logic rule.
- **Live preview:** a small real-time render of exactly how their Super Chat will look on stream (the tier card). Fans love seeing it before paying.
- **Name field** + "Send anonymously" toggle.
- **Pay button:** tier-colored, glowing, shows the amount — "Send ₹499 Super Chat →".
- **States:** default, amount-selected (retinted + glow), message-at-limit, **processing / redirecting to Razorpay**, **success** (confetti burst + "Your message is flying to the stream 🎉" + the rendered card), **failed / retry**.

### 4.2 Payment flow states
Razorpay Checkout is a hosted modal — don't redesign it. Design the **wrapper**: a slick loading state while the order is created, the celebratory **success** screen ("Payment received — appears on stream in a few seconds"), and a friendly **failure/retry** screen.

### 4.3 Earnings dashboard (creator) — *new, the command-center*
The default screen after login. Answers "how much have I made?" at a glance and works great glanceable during a live stream.

- **Hero stat:** **Total earned** (all-time) as a big ₹ figure, with a **Today / This week / This month / All-time** segmented toggle that reflows every stat below.
- **Stat cards (row):** Gross received · **Net after fees** (≈ Razorpay MDR, shown as an estimate) · # of Super Chats · Average tip · Highest tip · Unique supporters. Each card shows a small delta vs the previous period.
- **Earnings-over-time chart:** line or bar, by day/week/month for the selected range. Streamers should see spikes line up with stream days.
- **Earnings by tier:** a donut or horizontal bar showing which **color tiers** bring the most money (e.g. "Red = 62% of revenue from 4% of Super Chats"). Genuinely useful insight.
- **Top supporters leaderboard:** avatar/name, total given, count — top 5–10.
- **"Today so far" live band** (when live): running total + count + a live-updating "latest Super Chat" so the creator can watch money come in in real time.
- **Recent transactions** preview (last ~8) with a link to full History.
- Deliver **empty state** (no earnings yet) and **loading skeletons**.

### 4.4 Live feed + moderation (creator)
The in-stream workspace (can be a tab, or a right rail on the dashboard).

- Real-time **incoming feed** of Super Chats as tier-colored rows: sender, amount pill, message, timestamp, **moderation actions** (Show / Skip / Hide / Replay). New rows animate in at top with the tier glow. A separate **"held / awaiting approval"** section for moderated messages.
- Prominent **"Copy overlay URL"** action in the top bar.

### 4.5 Overlay control (creator)
- **Live preview canvas** (transparent checkerboard) with the current alert settings + a **"Fire test Super Chat"** button.
- Controls: position, animation (Slide / Pop / Fade), sound + volume, TTS on/off (+ voice + min-amount to read aloud), font, **min amount to trigger a full alert vs just log/ticker**, moderation mode (Auto-show / Approve first / Hold below ₹X).
- The overlay URL + a short "add as Browser Source in OBS" helper.

### 4.6 History / payouts (creator)
Clean table: date, sender, amount, tier (color chip), message, status (paid / held / refunded). Filters + **CSV export**. Summary cards on top (total, this month, average, count).

### 4.7 Goals (stretch)
On-stream progress bar the creator can also show. Editor: title, target ₹, current ₹, color, active toggle. Renders as its own overlay (animated fill, %, contributor count).

### 4.8 Setup wizard — *the "10-minute setup" promise*
First-run stepper after a fresh self-host deploy:
1. Welcome / what this is.
2. **Connect Razorpay** — paste Key ID; Key Secret goes in a `.env` (show the copy-paste snippet, not a UI field) + a "Test connection" button.
3. Profile (name, avatar, tagline, preset amounts, currency).
4. Tiers (pre-filled from §2, editable amounts/limits).
5. **Grab overlay URL** + OBS instructions + "Fire a test Super Chat".
6. Done → go live.

### 4.9 Login (allowlisted — not open signup)
Only 1–3 known people may reach the dashboard, so there is **no public signup screen** — access is an allowlist, not self-registration. Design:
- A single centered **login** card on `--bg` with a subtle brand glow: **"Continue with Google"** (primary) + email/password (or magic link) fallback.
- An **"access denied"** state for an authenticated email that isn't on the allowlist ("This account isn't authorized — ask the owner to add you." + a sign-out link). This is a real screen, design it.

### 4.10 Empty / error / loading set
No Super Chats yet, no earnings yet, no goals, payment failed, **Razorpay not configured** (banner nudging setup), overlay disconnected. Plus skeletons for the dashboard and feed.

### 4.11 Settings (creator) — ongoing config that drives the /tip page
The screen that makes the tip page **configurable after first-run** (the setup wizard is just the first pass through these controls). A core dashboard screen, not an afterthought.
- **Profile:** display name, avatar, tagline, cover/banner, currency, live toggle.
- **Tip page:** preset amount chips, min amount, default "allow anonymous", custom thank-you message, light/dark for embeds.
- **Tiers:** a table editor to edit each tier's amount threshold, color, max message length, and pin duration (pre-filled from §2), with a **live preview** of a sample tier card as they edit — this is the highlight of the screen.
- **Overlay:** entry point into the overlay control settings (§4.5).
- **Razorpay:** connection status + Key ID (read-only; the secret lives in `.env`) + "Test connection".
- **Access:** a read-only note that the dashboard allowlist is managed via env / the `admins` table.

---

## 5. The OBS overlay (special canvas)

Not a normal page — a **transparent 1920×1080 canvas** added to OBS as a Browser Source. Only the alert draws; everything else transparent.

- **Alert card** per tier (§2): animates in, pins for the tier's duration, animates out. Tiers 5–8 get a bigger flourish + optional coin/emoji particle burst.
- **Queue:** alerts never overlap — one at a time, queued, each honoring its `pin_seconds`.
- **Three modes** (query param `?mode=`): **Alert** (default, one big card + sound) · **Ticker** (slim scrolling strip of recent Super Chats along the bottom) · **Wall** (vertical chat-style list of pinned recent messages on one side).
- Must read over **any** gameplay footage → strong contrast, white text + outer glow/shadow, never rely on the background.
- Deliver overlay mockups **over a real gameplay screenshot** and over transparent.

---

## 6. Motion & sound
- Tip page tier-retint: smooth 200ms as the amount crosses thresholds — the highlight interaction.
- Alerts: 250–400ms entrances, ease-out with slight overshoot on "Pop"; higher tiers = bigger.
- Dashboard: new feed rows slide/fade in 200ms with a single tier-glow pulse; stat numbers **count up** when the period changes.
- Success: confetti + coin/chime; higher tiers get a richer sound.

## 7. Responsive & accessibility
- Tip page **mobile-first**; dashboard fully responsive. Overlay fixed 1920×1080 (OBS scales).
- All tier colors must pass AA for white text on the header bands (use the shadow).
- Respect `prefers-reduced-motion` (overlay offers a no-particle fallback).
- Keyboard-reachable controls; visible `--brand` focus ring.

## 8. Deliverables checklist for Claude Design
- [ ] Tier reference sheet (8 tiers) + "₹40 vs ₹500" comparison
- [ ] **Public tip page: default → tier-tinted/glowing → success** (mobile + desktop) — the hero deliverable
- [ ] Payment wrapper states (loading / success / fail)
- [ ] **Earnings dashboard** (hero stat, stat cards, chart, tier breakdown, leaderboard, live band, empty + skeleton)
- [ ] Live feed + moderation actions
- [ ] Overlay control panel with live preview
- [ ] Overlay: Alert / Ticker / Wall, over gameplay + transparent
- [ ] History/payouts table + CSV
- [ ] Setup wizard (all steps)
- [ ] **Settings** (profile + tip-page + tier table editor with live preview) — makes /tip configurable
- [ ] Goals overlay + editor
- [ ] **Login** (allowlisted: Google + email/pw) + access-denied state
- [ ] Empty / error / loading set
- [ ] Component sheet: buttons, inputs, chips, slider, tier card, pills, toggles, nav, table rows, stat card, chart styles
