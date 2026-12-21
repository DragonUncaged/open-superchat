# OpenSuperChat - Deployment Security Checklist

## Pre-Deployment (MUST COMPLETE)

### Environment & Secrets
- [ ] **Never commit secrets to git**. Use `.env.local` (in `.gitignore`) for development
- [ ] All required secrets set in production environment:
  - [ ] `DATABASE_URL` - Supabase connection string (with session pooler, not direct)
  - [ ] `NEXT_PUBLIC_SUPABASE_URL` - Supabase project URL
  - [ ] `NEXT_PUBLIC_SUPABASE_ANON_KEY` - Supabase publishable key
  - [ ] `SUPABASE_SERVICE_ROLE_KEY` - Supabase secret key (server-only)
  - [ ] `NEXT_PUBLIC_RAZORPAY_KEY_ID` - Razorpay publishable key
  - [ ] `RAZORPAY_KEY_SECRET` - Razorpay secret (server-only)
  - [ ] `RAZORPAY_WEBHOOK_SECRET` - Razorpay webhook signing secret
  - [ ] `NEXT_PUBLIC_APP_URL` - Full URL where app is hosted (optional; CSRF now
        derives the expected host from the request, so this is only needed when a
        reverse proxy rewrites `Host` and does not send `X-Forwarded-Host`)
- [ ] **`NEXT_PUBLIC_*` values must be present at BUILD time**, not just at run time —
      Next.js inlines them into the bundles. Setting them only in `docker run -e` /
      the process environment leaves the built image with the old (or empty) values.

### Payment Processing
- [ ] **Test Mode Only**: Ensure `NEXT_PUBLIC_RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are from test account
- [ ] Test payment flow end-to-end with test card/UPI
- [ ] Verify webhook delivery in Razorpay Dashboard (Test Mode)
- [ ] Check all payment states: created → paid → approved → shown
- [ ] Test failed payment handling
- [ ] Test refund handling

### Database
- [ ] Database created and **all** migrations applied, in order, through
      `0007_overlay.sql` (without 0007 tipping still works, but the overlay, feed and
      moderation answer 503 naming the missing migration)
- [ ] `OVERLAY_TOKEN` is a fresh `openssl rand -hex 24` value, not shared with any other
      deployment. Anyone holding the overlay URL can watch alerts and release queued ones
- [ ] **`select email, role from admins;` lists only people you recognise.** Migrations
      before this release seeded a hard-coded address into the allowlist, which is a
      standing backdoor: the allowlist is what sign-up, the dashboard gate and every RLS
      policy key off. Delete anything you did not add yourself.
- [ ] Row-level security (RLS) enabled on all tables
- [ ] Policies verified:
  - [ ] Admins can READ all tables
  - [ ] Only role='admin' can WRITE
  - [ ] SECURITY DEFINER functions prevent recursion
- [ ] First admin account created and email confirmed
- [ ] Connection string uses **session pooler** (not direct), IPv4 endpoint
- [ ] SSL enabled on connection

### Authentication
- [ ] Supabase Auth configured
- [ ] Email confirmation enabled (check "Confirm email" in Auth settings)
- [ ] Magic link emails working
- [ ] First admin email added to allowlist (`admins` table)
- [ ] Test signup with second admin email
- [ ] Test login and dashboard access

### Deployment Platform
- [ ] HTTPS enforced (automatic on Vercel, must enable on self-hosted)
- [ ] Security headers verified (X-Content-Type-Options, X-Frame-Options, etc.)
- [ ] Session cookies have `Secure` flag
- [ ] Session cookies have `SameSite=Lax` (default)

### Monitoring & Logging
- [ ] Error logs configured (Sentry or equivalent)
- [ ] Database query logging enabled for audit trail
- [ ] Razorpay webhook delivery logs monitored
- [ ] Setup alerts for:
  - [ ] Failed payment verifications
  - [ ] High rate of 403 errors
  - [ ] Database connection failures
  - [ ] Webhook failures

---

## At Launch Time

### Webhook Setup (Critical)
- [ ] Switch Razorpay to **Production** account
- [ ] Update `.env.local` with production keys (never commit)
- [ ] Create webhook in Razorpay Dashboard → Account Settings → Webhooks
  - URL: `https://your-domain.com/api/webhook`
  - Events: `payment.captured`, `payment.failed`, `refund.processed`, `payment.refunded`
  - Webhook Secret saved to `RAZORPAY_WEBHOOK_SECRET`
- [ ] Test webhook delivery with a test payment
- [ ] Verify `paid_at` timestamp updates in database

### Initial Admin Setup
- [ ] `BOOTSTRAP_ADMIN_EMAIL` set to **your** address, then claimed by signing up once
      at `/login` (it is only honoured while `admins` is empty; unset it afterwards)
- [ ] Second admin invited (optional but recommended for redundancy)
- [ ] Verify both can login and access dashboard
- [ ] Re-check `select email, role from admins;` — nothing you did not add

### Final Verification
- [ ] Tip page loads correctly
- [ ] All creator settings visible and editable
- [ ] Can create a payment order
- [ ] Webhook receives and processes payment
- [ ] Superchat appears in dashboard as "approved" or "paid"
- [ ] No error messages leaked in responses
- [ ] Health check returns `{ok: true}`

---

## Post-Launch (First Week)

### Monitoring
- [ ] Check logs daily for errors
- [ ] Verify webhooks are delivering consistently
- [ ] Monitor database connection health
- [ ] Check for any rate-limiting false positives

### Security Audit Trail
- [ ] Review admin action logs (who changed what, when)
- [ ] Check for suspicious payment patterns
- [ ] Verify no unauthorized admins were added

### Performance
- [ ] Payment API response time < 500ms (p95)
- [ ] Webhook processing < 1000ms
- [ ] Dashboard load time < 2s
- [ ] Monitor database query performance

---

## Production Hardening (Recommended)

### Before Going Public
- [ ] Rate limiting upgraded to Redis/Upstash for multi-instance deployments
- [ ] `TRUST_PROXY` set correctly: leave `true` only if a reverse proxy (Vercel,
      nginx, Cloudflare) *overwrites* `X-Forwarded-For`. If Next.js is exposed
      directly, set `TRUST_PROXY=false` — otherwise callers spoof the header to
      get a fresh rate-limit bucket per request.
- [ ] Load the tip page in production and confirm the browser console is free of
      Content-Security-Policy violations, then open Razorpay Checkout once. A CSP
      that blocks Next.js's inline hydration scripts leaves a page that renders
      but does nothing.
- [ ] Confirm oversized request bodies are rejected, not buffered:
      `head -c 1000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' -X POST \
      https://your-host/api/webhook --data-binary @-` must print `413`. App Router
      route handlers have no built-in body limit; the cap lives in `lib/body.ts`,
      and anything that reads `req.json()`/`req.text()` directly reopens an
      unauthenticated memory-exhaustion path.
- [ ] WAF configured (Vercel Edge Middleware or equivalent)
- [ ] Backup strategy implemented:
  - [ ] Daily automated backups of Supabase database
  - [ ] Backup retention: 30+ days
  - [ ] Test restoration process
- [ ] Incident response runbook created:
  - [ ] Who to contact on security breach
  - [ ] How to disable a compromised admin account
  - [ ] How to stop webhook if compromised

### Optional but Recommended
- [ ] Two-factor authentication for admin accounts
- [ ] IP allowlisting for webhook endpoint
- [ ] Payment anomaly detection
- [ ] Database audit logging to external service
- [ ] Regular security audits (quarterly)
- [ ] Penetration testing before wider launch

---

## Ongoing Security

### Monthly
- [ ] Review and update dependencies (`npm outdated`)
- [ ] Check security advisories (`npm audit`)
- [ ] Review logs for suspicious patterns

### Quarterly
- [ ] Security audit of code changes
- [ ] Review and update this checklist
- [ ] Test backup restoration

### Annually
- [ ] Professional security audit
- [ ] Penetration testing
- [ ] Review all security policies

---

## Emergency Response

### Payment Verification Bypass
If webhook is compromised or disabled:
1. Disable webhook secret: comment out RAZORPAY_WEBHOOK_SECRET
2. Payments revert to verify-only flow (client-side verification)
3. Admins must manually approve paid orders
4. Create new webhook with rotated secret

### Compromised Admin Account
1. Immediately delete from `admins` table
2. Force logout: clear all sessions if possible
3. Verify no unauthorized changes made
4. Rotate sensitive API keys
5. Review audit logs

### Database Breach
1. Rotate all Supabase keys
2. Notify all admins to change passwords
3. Restore from backup if data was corrupted
4. Audit all admin accounts

---

## Useful Links

- [Supabase Documentation](https://supabase.com/docs)
- [Razorpay Integration Guide](https://razorpay.com/docs/)
- [Next.js Security Best Practices](https://nextjs.org/docs)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)

