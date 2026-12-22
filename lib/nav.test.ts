import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_NEXT, publicOrigin, safeNextPath } from "./nav.ts";

test("same-origin paths pass through", () => {
  assert.equal(safeNextPath("/dashboard/feed"), "/dashboard/feed");
  assert.equal(safeNextPath("/dashboard/settings?tab=access"), "/dashboard/settings?tab=access");
});

test("anything that can leave the origin falls back", () => {
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil.com", "javascript:alert(1)"]) {
    assert.equal(safeNextPath(bad), DEFAULT_NEXT, bad);
  }
});

test("control characters (header splitting) fall back", () => {
  assert.equal(safeNextPath("/dashboard\r\nSet-Cookie: x=1"), DEFAULT_NEXT);
});

test("missing values fall back", () => {
  assert.equal(safeNextPath(null), DEFAULT_NEXT);
  assert.equal(safeNextPath(""), DEFAULT_NEXT);
  assert.equal(safeNextPath(undefined, "/login"), "/login");
});

test("redirects go to the address the visitor used, not the server's own", () => {
  const at = (h: Record<string, string>, trust = true) =>
    publicOrigin({ url: "https://localhost:3000/dashboard", headers: new Headers(h) }, trust);
  assert.equal(at({ host: "internal:3000", "x-forwarded-host": "tips.example.com", "x-forwarded-proto": "https" }), "https://tips.example.com");
  assert.equal(at({ host: "tips.example.com", "x-forwarded-proto": "https,http" }), "https://tips.example.com");
  assert.equal(at({ host: "tips.example.com", "x-forwarded-host": "evil.example" }, false), "https://tips.example.com");
  assert.equal(at({ host: "not a host" }), "https://localhost:3000");
  assert.equal(at({}), "https://localhost:3000");
});
