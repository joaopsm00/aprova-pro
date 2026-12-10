import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_FILTERS, activeCount, isLate, matches, positionAt, type Label, type Task } from "./tasks";

const labels: Label[] = [
  { id: "reels", group_id: "fmt", name: "Reels", color: "", position: 0 },
  { id: "carr", group_id: "fmt", name: "Carrossel", color: "", position: 1 },
  { id: "capt", group_id: "trab", name: "Captação", color: "", position: 0 },
];
const t = (o: Partial<Task>): Task => ({
  id: "t", column_id: "todo", client_id: null, post_id: null, title: "Demanda", description: null, priority: 1,
  due_at: null, due_has_time: false, position: 0, created_at: "", completed_at: null,
  task_assignees: [], task_labels: [], task_checklist: [], ...o,
});
const done = new Set(["done"]);
const NOW = new Date("2026-12-07T15:00:00Z").getTime(); // 12h em SP

test("responsável: pessoa, sem responsável e combinação", () => {
  const a = t({ task_assignees: [{ user_id: "ana" }] });
  const none = t({});
  assert.equal(matches(a, { ...EMPTY_FILTERS, people: ["ana"] }, labels, done), true);
  assert.equal(matches(none, { ...EMPTY_FILTERS, people: ["ana"] }, labels, done), false);
  assert.equal(matches(none, { ...EMPTY_FILTERS, people: ["none"] }, labels, done), true);
  assert.equal(matches(a, { ...EMPTY_FILTERS, people: ["bia", "ana"] }, labels, done), true);
});

test("marcadores: OU no mesmo grupo, E entre grupos", () => {
  const reelsCapt = t({ task_labels: [{ label_id: "reels" }, { label_id: "capt" }] });
  const carr = t({ task_labels: [{ label_id: "carr" }] });
  const f = { ...EMPTY_FILTERS, labels: ["reels", "carr"] };
  assert.equal(matches(reelsCapt, f, labels, done), true);
  assert.equal(matches(carr, f, labels, done), true);
  const f2 = { ...EMPTY_FILTERS, labels: ["reels", "capt"] };
  assert.equal(matches(reelsCapt, f2, labels, done), true);
  assert.equal(matches(t({ task_labels: [{ label_id: "reels" }] }), f2, labels, done), false);
});

test("prazo: atrasadas, hoje, semana, sem prazo", () => {
  const ontem = t({ due_at: "2026-12-06T15:00:00Z" });
  const hojeSemHora = t({ due_at: "2026-12-07T15:00:00Z" });
  const hojeManha = t({ due_at: "2026-12-07T12:00:00Z", due_has_time: true }); // 9h SP, já passou
  const daquiA5 = t({ due_at: "2026-12-12T15:00:00Z" });
  const daquiA10 = t({ due_at: "2026-12-17T15:00:00Z" });
  const f = (due: typeof EMPTY_FILTERS.due) => ({ ...EMPTY_FILTERS, due });
  assert.equal(matches(ontem, f("atrasadas"), labels, done, NOW), true);
  assert.equal(matches(hojeSemHora, f("atrasadas"), labels, done, NOW), false); // sem hora vence no fim do dia
  assert.equal(matches(hojeManha, f("atrasadas"), labels, done, NOW), true);
  assert.equal(matches(hojeSemHora, f("hoje"), labels, done, NOW), true);
  assert.equal(matches(daquiA5, f("semana"), labels, done, NOW), true);
  assert.equal(matches(daquiA10, f("semana"), labels, done, NOW), false);
  assert.equal(matches(t({}), f("sem"), labels, done, NOW), true);
  assert.equal(matches(ontem, f("sem"), labels, done, NOW), false);
  // concluída não conta como atrasada
  assert.equal(matches(t({ due_at: "2026-12-06T15:00:00Z", column_id: "done" }), f("atrasadas"), labels, done, NOW), false);
});

test("23h em SP ainda é o mesmo dia", () => {
  // 23h de 07/12 em SP = 02h de 08/12 UTC
  assert.equal(matches(t({ due_at: "2026-12-08T02:00:00Z" }), { ...EMPTY_FILTERS, due: "hoje" }, labels, done, NOW), true);
  assert.equal(isLate(t({ due_at: "2026-12-08T02:00:00Z" }), NOW), false);
});

test("busca ignora acento e caixa; esconder concluídas", () => {
  assert.equal(matches(t({ title: "Captação no Café" }), { ...EMPTY_FILTERS, q: "captacao cafe" }, labels, done), true);
  assert.equal(matches(t({ column_id: "done" }), { ...EMPTY_FILTERS, hideDone: true }, labels, done), false);
  assert.equal(activeCount({ ...EMPTY_FILTERS, q: " x ", people: ["a"], hideDone: true }), 3);
});

test("posição ao soltar entre vizinhos", () => {
  const l = [{ position: 1000 }, { position: 2000 }];
  assert.equal(positionAt([], 0), 1000);
  assert.equal(positionAt(l, 0), 0);
  assert.equal(positionAt(l, 1), 1500);
  assert.equal(positionAt(l, 2), 3000);
});

import { firstPassStats } from "./tasks";
test("aprovação de primeira: janela, anterior e por cliente", () => {
  const now = new Date("2026-12-07T12:00:00Z").getTime();
  const d = (days: number) => new Date(now - days * 86400000).toISOString();
  const s = firstPassStats([
    { client_id: "a", approval_at: d(1), adjust_count: 0 },
    { client_id: "a", approval_at: d(2), adjust_count: 1 },
    { client_id: "b", approval_at: d(3), adjust_count: 0 },
    { client_id: "b", approval_at: d(10), adjust_count: 0 },
    { client_id: "a", approval_at: d(40), adjust_count: 2 }, // período anterior
    { client_id: "a", approval_at: null, adjust_count: 0 },
  ], now);
  assert.equal(s.total, 4);
  assert.equal(s.first, 3);
  assert.equal(s.rate, 0.75);
  assert.equal(s.prevRate, 0);
  assert.deepEqual(s.byClient.map((c) => [c.client_id, c.rate]), [["a", 0.5], ["b", 1]]);
  assert.equal(firstPassStats([], now).rate, null);
});
