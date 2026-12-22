import { test } from "node:test";
import assert from "node:assert/strict";
import { demoRequest, demoStats, seedDemo, sendDemoChat, type DemoState } from "./demo.ts";
import { tierForAmount } from "./tiers.ts";
import type { FeedRow, OverlayAlert } from "./alert.ts";

const NOW = Date.parse("2026-12-22T09:30:00Z"); // Tuesday, 3pm in India
const call = (s: DemoState, method: string, url: string, body: object = {}, now = NOW) => {
  const r = demoRequest(s, method, url, body as Record<string, unknown>, now);
  return { status: r.status, body: r.body as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const poll = (s: DemoState, want: number, now: number) =>
  call(s, "POST", "/api/overlay/poll", { want }, now).body as { alerts: OverlayAlert[]; revoked: string[] };

test("sample chats obey the real tier limits, at any time of day or month", () => {
  for (const at of ["2026-12-22T09:30:00Z", "2026-12-31T18:31:00Z", "2027-03-01T00:00:00Z", "2028-02-29T23:59:00Z"]) {
    const now = Date.parse(at);
    const s = seedDemo(now);
    assert.ok(s.chats.length > 80 && s.chats.length < 300);
    for (const c of s.chats) {
      assert.ok(c.at <= now);
      assert.ok([...c.message].length <= tierForAmount(c.amount / 100).max_message, c.message);
    }
    for (const range of ["today", "week", "month", "all"] as const) {
      const st = demoStats(s, range, now);
      assert.equal(st.series.reduce((n, b) => n + b.amount, 0), st.totals.gross, `${range} ${at}`);
      assert.equal(st.byTier.reduce((n, b) => n + b.amount, 0), st.totals.gross);
    }
  }
});

test("the state survives being stored as JSON", () => {
  const s = seedDemo(NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
});

test("chart buckets are the creator's days", () => {
  const s = seedDemo(NOW);
  const week = demoStats(s, "week", NOW);
  assert.equal(week.series.length, 7);
  assert.equal(week.series[0].at, "2026-12-21T00:00");
  assert.equal(demoStats(s, "today", NOW).series.length, 24);
  assert.equal(demoStats(s, "month", NOW).series.length, 31);
});

test("a chat sent from the demo tip page plays once, then can be hidden", () => {
  const s = seedDemo(NOW);
  const sent = sendDemoChat(s, { amount: 100, message: " hello ", name: "Asha", anonymous: false }, NOW);
  assert.equal(sent.held, false);
  assert.equal(poll(s, 0, NOW + 1000).alerts.length, 0, "a poll that asks for nothing releases nothing");
  const [a] = poll(s, 1, NOW + 2000).alerts;
  assert.deepEqual([a.sender, a.message, a.amount, a.ageMs], ["Asha", "hello", 10000, 0]);
  assert.equal(poll(s, 1, NOW + 4000).alerts[0].key, a.key, "same showing, same key");
  assert.equal(call(s, "POST", "/api/moderate", { id: a.id, action: "hide" }, NOW + 5000).status, 200);
  const after = poll(s, 1, NOW + 6000);
  assert.ok(after.revoked.includes(a.id));
  assert.equal(after.alerts.length, 0);
});

test("small chats wait for approval, as the demo's settings say", () => {
  const s = seedDemo(NOW);
  assert.equal(sendDemoChat(s, { amount: 29, message: "", name: "", anonymous: true }, NOW).held, true);
  const held = call(s, "GET", "/api/superchats").body.held as FeedRow[];
  assert.equal(held.length, 3);
  assert.equal(call(s, "POST", "/api/moderate", { id: held[0].id, action: "replay" }).status, 409);
  assert.equal(call(s, "POST", "/api/moderate", { id: held[0].id, action: "approve" }).status, 200);
  assert.equal(poll(s, 1, NOW).alerts.length, 1);
  assert.equal(call(s, "POST", "/api/settings", { moderation_mode: "auto" }).status, 200);
  assert.equal(sendDemoChat(s, { amount: 29, message: "", name: "", anonymous: true }, NOW).held, false);
});

test("history pages cover everything once, and search works", () => {
  const s = seedDemo(NOW);
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const r: any = call(s, "GET", `/api/history?range=all${cursor ? `&cursor=${cursor}` : ""}`).body;
    seen.push(...r.rows.map((x: { id: string }) => x.id));
    cursor = r.next;
  } while (cursor);
  assert.equal(seen.length, s.chats.length);
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(call(s, "GET", "/api/history?q=KOCHI").body.rows.length, 1);
  assert.equal(call(s, "GET", "/api/history?status=refunded").body.rows.length, 1);
});

test("the last admin can't be removed; unknown requests are refused", () => {
  const s = seedDemo(NOW);
  assert.equal(call(s, "DELETE", "/api/admins", { email: "demo@example.com" }).status, 400);
  assert.equal(call(s, "POST", "/api/admins", { email: "x@example.com", role: "viewer" }).body.admins.length, 3);
  assert.equal(call(s, "GET", "/api/orders").status, 404);
});
