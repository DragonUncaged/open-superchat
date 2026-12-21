import test from "node:test";
import assert from "node:assert/strict";
import { overlayQuery, parseOverlayOptions, type OverlayOptions } from "./overlay-options.ts";

const parse = (q: string) => { const p = new URLSearchParams(q); return parseOverlayOptions((k) => p.get(k)); };
const base: OverlayOptions = { mode: "alert", position: "top", sound: true, min: 0, solo: false, debug: false };

test("a bare token URL keeps meaning alert mode", () => {
  assert.deepEqual(parse("token=x"), base);
  assert.equal(overlayQuery(base), "");
});
test("junk falls back to defaults", () => {
  assert.deepEqual(parse("mode=nope&position=left&min=-5"), base);
  assert.equal(parse("min=abc").min, 0);
  assert.equal(parse("mode=wall&position=center").position, "right");
});
test("every option survives build → parse", () => {
  const all: OverlayOptions[] = [
    { ...base, position: "bottom", sound: false, min: 500 },
    { ...base, mode: "ticker", position: "top", solo: true },
    { ...base, mode: "wall", position: "left", debug: true },
  ];
  for (const o of all) assert.deepEqual(parse("token=x" + overlayQuery(o)), o);
});
test("an alert overlay is never solo, a board never has a minimum", () => {
  assert.equal(parse("solo=1").solo, false);
  assert.equal(parse("mode=wall&min=500").min, 0);
});
