import { test } from "node:test";
import assert from "node:assert/strict";
import { byDay, cleanPhone, rangeLabel, waLink, weekly } from "./gravacao";

test("byDay agrupa por dia de São Paulo e ordena", () => {
  const g = byDay([
    { id: "b", starts_at: "2027-01-05T17:00:00.000Z" },
    { id: "a", starts_at: "2027-01-05T13:00:00.000Z" },
    { id: "c", starts_at: "2027-01-06T02:00:00.000Z" }, // 23h do dia 5 em SP
  ]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0][1].map((s) => s.id), ["a", "b", "c"]);
});

test("rangeLabel mostra horário de SP", () => {
  assert.equal(rangeLabel({ starts_at: "2027-01-05T17:00:00.000Z", ends_at: "2027-01-05T20:00:00.000Z" }), "14:00–17:00");
});

test("weekly repete o dia por semanas, com limite", () => {
  assert.deepEqual(weekly("2027-01-05", 3), ["2027-01-05", "2027-01-12", "2027-01-19"]);
  assert.equal(weekly("2027-01-05", 0).length, 1);
  assert.equal(weekly("2027-01-05", 50).length, 12);
});

test("cleanPhone aceita com ou sem DDI", () => {
  assert.equal(cleanPhone("(11) 99999-0000"), "5511999990000");
  assert.equal(cleanPhone("+55 11 99999-0000"), "5511999990000");
  assert.equal(cleanPhone("123"), null);
  assert.equal(cleanPhone(""), null);
});

test("waLink codifica a mensagem", () => {
  assert.equal(waLink("5511999990000", "Oi, tudo bem?"), "https://wa.me/5511999990000?text=Oi%2C%20tudo%20bem%3F");
});
