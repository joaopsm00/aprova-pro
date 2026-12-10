import { test } from "node:test";
import assert from "node:assert/strict";
import { avgHours, fmtHours, deliveriesByClient, countBy } from "./relatorios";

test("tempo médio de aprovação", () => {
  assert.equal(avgHours([["2027-01-01T00:00:00Z", "2027-01-01T10:00:00Z"], ["2027-01-01T00:00:00Z", "2027-01-02T06:00:00Z"], [null, "x"]]), 20);
  assert.equal(avgHours([]), null);
  assert.equal(fmtHours(20), "20 h");
  assert.equal(fmtHours(72), "3,0 dias");
});

test("publicado só com confirmação", () => {
  const m = deliveriesByClient([
    { client_id: "a", scheduled_at: "x", posted: false, ig_media_id: "1", publish_error: null },
    { client_id: "a", scheduled_at: "x", posted: false, ig_media_id: null, publish_error: "erro" },
    { client_id: "a", scheduled_at: "x", posted: false, ig_media_id: null, publish_error: null },
  ]);
  assert.deepEqual(m.get("a"), { planned: 3, published: 1, failed: 1 });
});

test("conta por pessoa", () => {
  assert.equal(countBy([{ a: ["x", "y"] }, { a: ["x"] }], (r) => r.a).get("x"), 2);
});
