import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardRemainingMs,
  inkOn,
  ALERT_MAX_SECONDS,
  ALERT_MIN_SECONDS,
  ALERT_UNTIL_DISMISSED_SECONDS,
  EMPTY_QUEUE,
  FIRST_POLL_MAX_AGE_MS,
  MODERATION_FROM,
  alertSeconds,
  applyPoll,
  canModerate,
  isModerationAction,
  wantFromServer,
} from "./alert.ts";
import type { OverlayAlert, QueueState } from "./alert.ts";

function alert(id: string, shownAt = 1, extra: Partial<OverlayAlert> = {}): OverlayAlert {
  return {
    key: `${id}:${shownAt}`,
    id,
    sender: "viewer",
    message: "hi",
    amount: 50_000,
    currency: "INR",
    tierName: "Yellow",
    tierColor: "#FFC400",
    pinSeconds: 300,
    test: false,
    ageMs: 0,
    ...extra,
  };
}

// ── alertSeconds ────────────────────────────────────────────────────────────

test("alert duration rises with the tier ladder and stays within bounds", () => {
  const ladder = [15, 30, 120, 300, 600, 1800, 3600]; // seeded pin_seconds, Blue → Red
  const secs = ladder.map((p) => alertSeconds(p));
  for (let i = 1; i < secs.length; i++) assert.ok(secs[i] > secs[i - 1], `${ladder[i]}s pin must outlast ${ladder[i - 1]}s`);
  assert.equal(secs[0], ALERT_MIN_SECONDS);
  assert.equal(secs[secs.length - 1], ALERT_MAX_SECONDS);
});

test("'until dismissed' (0) gets the longest alert, not zero", () => {
  assert.equal(alertSeconds(0), ALERT_UNTIL_DISMISSED_SECONDS);
  assert.ok(alertSeconds(0) > alertSeconds(3600));
});

test("a backlog shortens alerts but never below a readable floor", () => {
  assert.ok(alertSeconds(3600, 5) < alertSeconds(3600, 0));
  assert.ok(alertSeconds(15, 50) >= ALERT_MIN_SECONDS * 0.6);
  assert.equal(alertSeconds(300, 2), alertSeconds(300, 0)); // a short wait isn't a backlog
});

test("nonsense pin values fall back to the minimum", () => {
  assert.equal(alertSeconds(-5), ALERT_MIN_SECONDS);
  assert.equal(alertSeconds(Number.NaN), ALERT_MIN_SECONDS);
});

// ── applyPoll ───────────────────────────────────────────────────────────────

test("alerts are queued once per key, in server order", () => {
  let q: QueueState = EMPTY_QUEUE;
  q = applyPoll(q, { alerts: [alert("a"), alert("b")], revoked: [] }).state;
  q = applyPoll(q, { alerts: [alert("a"), alert("b"), alert("c")], revoked: [] }).state;
  assert.deepEqual(q.pending.map((a) => a.id), ["a", "b", "c"]);
});

test("a replay (same id, new shown_at) plays again", () => {
  let q: QueueState = { ...EMPTY_QUEUE, seen: ["a:1"] };
  q = applyPoll(q, { alerts: [alert("a", 1)], revoked: [] }).state;
  assert.equal(q.pending.length, 0);
  q = applyPoll(q, { alerts: [alert("a", 2)], revoked: [] }).state;
  assert.deepEqual(q.pending.map((a) => a.key), ["a:2"]);
});

test("a revoked alert leaves the queue and takes the on-screen one down", () => {
  const q: QueueState = { current: alert("live"), pending: [alert("next"), alert("later")], seen: [] };
  const r = applyPoll(q, { alerts: [], revoked: ["live", "later"] });
  assert.equal(r.dismissCurrent, true);
  assert.deepEqual(r.state.pending.map((a) => a.id), ["next"]);
});

test("an alert revoked in the same poll that offers it never queues", () => {
  const r = applyPoll(EMPTY_QUEUE, { alerts: [alert("x")], revoked: ["x"] });
  assert.equal(r.state.pending.length, 0);
  assert.equal(r.dismissCurrent, false);
});

test("a reloaded overlay skips what already played, but not what just arrived", () => {
  const old = alert("old", 1, { ageMs: 20_000 });
  const fresh = alert("fresh", 1, { ageMs: 500 });
  let q = applyPoll(EMPTY_QUEUE, { alerts: [old, fresh], revoked: [] }, { maxAgeMs: FIRST_POLL_MAX_AGE_MS }).state;
  assert.deepEqual(q.pending.map((a) => a.id), ["fresh"]);
  // ...and the skipped one is not picked up by the next, unrestricted poll
  q = applyPoll(q, { alerts: [old, fresh], revoked: [] }).state;
  assert.deepEqual(q.pending.map((a) => a.id), ["fresh"]);
});

test("later polls accept older alerts, so a dropped poll doesn't lose one", () => {
  const r = applyPoll(EMPTY_QUEUE, { alerts: [alert("late", 1, { ageMs: 25_000 })], revoked: [] });
  assert.equal(r.state.pending.length, 1);
});

test("the seen list stays bounded", () => {
  let q: QueueState = EMPTY_QUEUE;
  for (let i = 0; i < 1000; i++) q = applyPoll(q, { alerts: [alert(`a${i}`)], revoked: [] }).state;
  assert.ok(q.seen.length <= 300);
});

test("ask the server for one more only when nothing is waiting", () => {
  assert.equal(wantFromServer(EMPTY_QUEUE), 1);
  assert.equal(wantFromServer({ ...EMPTY_QUEUE, current: alert("a") }), 1);
  assert.equal(wantFromServer({ ...EMPTY_QUEUE, pending: [alert("b")] }), 0);
});

// ── moderation ──────────────────────────────────────────────────────────────

test("refunded Super Chats can never be moderated back on stream", () => {
  for (const action of Object.keys(MODERATION_FROM)) {
    assert.equal(canModerate(action as keyof typeof MODERATION_FROM, "refunded"), false, action);
  }
});

test("each action starts only from the statuses it makes sense for", () => {
  assert.ok(canModerate("approve", "paid"));
  assert.ok(!canModerate("approve", "shown"));
  assert.ok(canModerate("replay", "shown") && canModerate("replay", "hidden"));
  assert.ok(!canModerate("replay", "paid"));
  assert.ok(canModerate("skip", "approved") && canModerate("skip", "shown"));
  assert.ok(!canModerate("skip", "paid"));
  assert.ok(canModerate("hide", "paid") && canModerate("hide", "approved") && canModerate("hide", "shown"));
  assert.ok(!canModerate("hide", "created") && !canModerate("approve", "created"));
});

test("only known actions are accepted", () => {
  assert.ok(isModerationAction("replay"));
  assert.ok(!isModerationAction("delete"));
  assert.ok(!isModerationAction(undefined));
});

test("board: the tier's pin is honoured, 0 means until dismissed (capped), tests are brief", () => {
  const left = (pinSeconds: number, ageMs: number, isTest = false) => boardRemainingMs({ pinSeconds, ageMs, test: isTest });
  assert.equal(left(300, 60_000), 240_000);
  assert.equal(left(15, 15_000), 0);
  assert.equal(left(15, 99_000), 0);
  assert.equal(left(0, 0), 12 * 3600 * 1000);
  assert.equal(left(0, 13 * 3600 * 1000), 0);
  assert.equal(left(3600, 0, true), 60_000);
  assert.equal(left(15, 0, true), 15_000);
});

test("inkOn: dark text on yellow only, white on every other tier", () => {
  assert.equal(inkOn("#FFC400"), "#14171F");
  for (const c of ["#2196F3", "#00B8D4", "#00C853", "#FF6D00", "#F50057", "#D50000", "#B71C1C", "junk"]) assert.equal(inkOn(c), "#fff");
});
