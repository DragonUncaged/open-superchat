import test from "node:test";
import assert from "node:assert/strict";
import {
  bucketForSpan, csvCell, csvRow, deltaPct, formatCursor, isHistoryStatus, isRange,
  likePattern, niceCeil, parseCursor,
} from "./report.ts";

test("csvCell neutralises formulas typed by viewers", () => {
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("+91 hi"), "'+91 hi");
  assert.equal(csvCell("-x"), "'-x");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("  =1"), "'  =1");
  assert.equal(csvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
});
test("csvCell quotes separators, keeps numbers and plain text", () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell("a\nb"), '"a\nb"');
  assert.equal(csvCell("GG 🔥"), "GG 🔥");
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvCell(null), "");
  assert.equal(csvRow(["a", 1, null]), "a,1,\r\n");
});
test("deltaPct has no answer without a previous period", () => {
  assert.equal(deltaPct(150, 100), 50);
  assert.equal(deltaPct(0, 100), -100);
  assert.equal(deltaPct(100, 0), null);
  assert.equal(deltaPct(100, undefined), null);
});
test("cursor round-trips microseconds and rejects junk", () => {
  const c = { at: "2026-07-06T21:36:11.284283Z", id: "a89e86f5-89d6-4420-91bb-fc2e191e9db1" };
  assert.deepEqual(parseCursor(formatCursor(c)), c);
  for (const bad of [null, "", "x", "2026-07-06_1", `${formatCursor(c)}'--`]) assert.equal(parseCursor(bad), null);
});
test("likePattern escapes wildcards", () => {
  assert.equal(likePattern("50%_a\\"), "%50\\%\\_a\\\\%");
});
test("niceCeil and bucketForSpan", () => {
  assert.deepEqual([0, 1, 3, 11, 501, 1000].map(niceCeil), [1, 1, 5, 20, 1000, 1000]);
  assert.deepEqual([1, 45, 46, 301].map(bucketForSpan), ["day", "day", "week", "month"]);
});
test("unpaid statuses and unknown ranges are not accepted", () => {
  assert.ok(isRange("week") && !isRange("year"));
  assert.ok(isHistoryStatus("refunded") && !isHistoryStatus("created") && !isHistoryStatus("failed"));
});
