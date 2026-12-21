import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TIERS, clampMessage, messageLength, tierForAmount, tierThatFits } from "./tiers.ts";

test("tier boundaries are inclusive lower bounds", () => {
  assert.equal(tierForAmount(29).name, "Blue");
  assert.equal(tierForAmount(79).name, "Blue");
  assert.equal(tierForAmount(80).name, "Light Blue");
  assert.equal(tierForAmount(999).name, "Yellow");
  assert.equal(tierForAmount(1000).name, "Orange");
  assert.equal(tierForAmount(10_000).name, "Deep Red");
  assert.equal(tierForAmount(500_000).name, "Deep Red");
});

test("amounts below the ladder get the lowest tier, not undefined", () => {
  assert.equal(tierForAmount(1).name, "Blue");
  assert.equal(tierForAmount(0).name, "Blue");
});

test("the ladder doesn't have to arrive sorted", () => {
  const shuffled = [...DEFAULT_TIERS].reverse();
  assert.equal(tierForAmount(450, shuffled).name, "Yellow");
});

test("messages are clamped by code point, never splitting an emoji", () => {
  const blue = tierForAmount(29); // 50 chars
  const msg = "😀".repeat(60);
  const clamped = clampMessage(msg, blue);
  assert.equal(messageLength(clamped), 50);
  assert.equal(clamped, "😀".repeat(50)); // no lone surrogate at the end
});

test("the cheapest tier that fits a message", () => {
  assert.equal(tierThatFits(50)?.name, "Blue");
  assert.equal(tierThatFits(51)?.name, "Light Blue");
  assert.equal(tierThatFits(351), null);
});
