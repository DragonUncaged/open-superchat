// Usernames: the /<username>/tip part of a creator's link in platform mode.
// Pure and import-free (unit-tested with `node --test`).

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 30;

// Letters, digits, "_" and "-", starting and ending with a letter or digit.
// No dots: "/favicon.ico" and "/robots.txt" must never look like a creator.
const SHAPE = /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/;

// Top-level paths the app uses or may want, and names that would let a creator
// pass as the site itself. Next.js serves static routes before /[handle], so a
// creator called "dashboard" would simply have a dead link.
const RESERVED = new Set([
  "about", "account", "accounts", "admin", "administrator", "admins", "api", "app", "assets",
  "auth", "billing", "blog", "callback", "contact", "creator", "creators", "dashboard", "demo", "docs",
  "download", "explore", "favicon", "feed", "goals", "health", "help", "history", "home",
  "images", "index", "legal", "login", "logout", "mail", "me", "moderator", "new", "null",
  "official", "opensuperchat", "open-superchat", "open_superchat", "overlay", "payment",
  "payments", "payout", "payouts", "pricing", "privacy", "profile", "public", "razorpay",
  "refund", "refunds", "register", "robots", "root", "search", "security", "settings", "setup",
  "signin", "signout", "signup", "sitemap", "staff", "start", "static", "status", "superchat", "support",
  "system", "team", "terms", "tip", "tips", "undefined", "user", "users", "verify", "webhook",
  "webhooks", "www",
]);

// "@DragonUncaged " → "dragonuncaged". Usernames are stored and compared lower
// case, so two creators can't differ only by capitals.
export function normalizeHandle(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/^@/, "").toLowerCase();
}

// Why this (normalized) username can't be used, or null if it can.
export function handleProblem(handle: string): string | null {
  if (handle.length < HANDLE_MIN || handle.length > HANDLE_MAX) {
    return `Username must be ${HANDLE_MIN}–${HANDLE_MAX} characters`;
  }
  if (!SHAPE.test(handle)) {
    return "Use letters, numbers, - and _ only, starting and ending with a letter or number";
  }
  if (RESERVED.has(handle)) return "That username is reserved — pick another";
  return null;
}
