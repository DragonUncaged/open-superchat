import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { normalizeHandle, handleProblem } from "./handle.ts";

test("normalizeHandle strips @, spaces and capitals", () => {
  assert.equal(normalizeHandle(" @DragonUncaged "), "dragonuncaged");
  assert.equal(normalizeHandle("priya_01"), "priya_01");
  for (const v of [null, undefined, 42, {}, ["a"]]) assert.equal(normalizeHandle(v), "");
});

test("ordinary usernames are accepted", () => {
  for (const h of ["dragonuncaged", "abc", "priya_01", "a-b-c", "123", "a".repeat(30)]) {
    assert.equal(handleProblem(h), null, h);
  }
});

test("bad shapes are refused", () => {
  for (const h of ["", "ab", "a".repeat(31), "-abc", "abc_", "a b c", "a.b", "favicon.ico", "a/b", "../x", "%2e%2e", "प्रिया", "ABC", "a\nb"]) {
    assert.ok(handleProblem(h), JSON.stringify(h));
  }
});

// A creator can't take a path the app itself serves, including ones added later.
test("every top-level route is reserved", () => {
  const routes = readdirSync(new URL("../app", import.meta.url), { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z]/.test(d.name))
    .map((d) => d.name);
  assert.ok(routes.includes("dashboard"));
  for (const r of routes) assert.match(handleProblem(r) ?? "", /reserved/, r);
});
