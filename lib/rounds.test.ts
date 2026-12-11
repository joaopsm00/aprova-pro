import { test } from "node:test";
import assert from "node:assert/strict";
import { roundLimit, roundInfo, reviewText, changedParts } from "./rounds";

test("limite: cliente sobrescreve a agência", () => {
  assert.equal(roundLimit({ max_rounds: 2 }, { max_rounds: 5 }), 2);
  assert.equal(roundLimit({ max_rounds: null }, { max_rounds: 5 }), 5);
  assert.equal(roundLimit(null, null), null);
});

test("rodada atual e aviso de limite", () => {
  assert.deepEqual(roundInfo(0, 2), { round: 1, used: 0, limit: 2, over: false, last: false });
  assert.equal(roundInfo(2, 2).last, true);
  assert.equal(roundInfo(3, 2).over, true);
  assert.equal(roundInfo(9, null).over, false);
});

test("frase do histórico", () => {
  assert.equal(reviewText({ decision: "ajuste", stage: "plano", who: "Maria", by_team: false, round: 1 }), "Maria pediu ajuste no cronograma · rodada 1");
  assert.equal(reviewText({ decision: "reenviado", stage: "final", who: null, by_team: true, round: 2 }), "A equipe corrigiu e reenviou na aprovação final · rodada 2");
  assert.equal(reviewText({ decision: "reenviado", stage: "plano", who: "ana@exemplo.com", by_team: true, round: 2 }), "ana corrigiu e reenviou no cronograma · rodada 2");
});

test("o que mudou entre versões", () => {
  assert.deepEqual(changedParts({ caption: "a", media: [{ id: "1" }] }, { caption: "b", media: [{ id: "2" }] }), ["legenda", "arquivos"]);
  assert.deepEqual(changedParts({ caption: "a" }, { caption: "a" }), []);
});
