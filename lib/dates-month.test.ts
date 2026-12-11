import { test } from "node:test";
import assert from "node:assert/strict";
import { dayInMonth } from "./dates";

test("dia 31 em fevereiro vira o último dia", () => {
  assert.equal(dayInMonth(2027, 1, 31), "2027-02-28");
  assert.equal(dayInMonth(2028, 1, 30), "2028-02-29");
  assert.equal(dayInMonth(2027, 0, 5), "2027-01-05");
});

import { monthOfTitle } from "./dates";
test("mês pelo título da entrega", () => {
  assert.deepEqual(monthOfTitle("Março 2027"), { y: 2027, m0: 2 });
  assert.deepEqual(monthOfTitle("marco de 2026 - extra"), { y: 2026, m0: 2 });
  assert.equal(monthOfTitle("Campanha"), null);
});
