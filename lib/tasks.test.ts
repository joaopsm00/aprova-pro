// Testes da central de tarefas (filtros, visões, ordenação, bloqueios). Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockers, dueLabel, filterTasks, isLate, sortTasks, type Task, type TaskMember } from "./tasks";

const NOW = Date.parse("2026-12-10T15:00:00-03:00");
let seq = 0;
function t(p: Partial<Task> & { members?: [string, TaskMember["role"]][] } = {}): Task {
  const id = p.id || `t${++seq}`;
  return {
    id, client_id: null, delivery_id: null, post_id: null, parent_id: null, title: `Tarefa ${id}`, description: null,
    category_id: null, type_id: null, due_at: null, priority: "media", status: "a_fazer", created_by: null,
    created_at: `2026-12-0${(seq % 9) + 1}T10:00:00Z`, updated_at: "", completed_at: null,
    ...p,
    task_members: (p.members || []).map(([user_id, role]) => ({ task_id: id, user_id, role })),
  };
}

test("minhas: responsável ou colaborador, não observador", () => {
  const a = t({ members: [["eu", "responsavel"]] });
  const b = t({ members: [["outro", "responsavel"], ["eu", "colaborador"]] });
  const c = t({ members: [["outro", "responsavel"], ["eu", "observador"]] });
  assert.deepEqual(filterTasks([a, b, c], "minhas", "eu", {}, NOW).map((x) => x.id), [a.id, b.id]);
});

test("atrasadas e sem responsável", () => {
  const late = t({ due_at: "2026-12-09T12:00:00Z", members: [["eu", "responsavel"]] });
  const lateDone = t({ due_at: "2026-12-09T12:00:00Z", status: "concluida" });
  const free = t({ due_at: "2026-12-20T12:00:00Z" });
  assert.equal(isLate(late, NOW), true);
  assert.equal(isLate(lateDone, NOW), false);
  assert.deepEqual(filterTasks([late, lateDone, free], "atrasadas", "eu", {}, NOW).map((x) => x.id), [late.id]);
  assert.deepEqual(filterTasks([late, lateDone, free], "sem_responsavel", "eu", {}, NOW).map((x) => x.id), [free.id]);
});

test("filtros combinam (cliente + categoria + prazo + busca sem acento)", () => {
  const a = t({ client_id: "c1", category_id: "design", due_at: "2026-12-12T15:00:00Z", title: "Arte do carrossel de Natal" });
  const b = t({ client_id: "c1", category_id: "texto", due_at: "2026-12-12T15:00:00Z", title: "Legenda" });
  const c = t({ client_id: "c2", category_id: "design", due_at: "2026-12-12T15:00:00Z" });
  const d = t({ client_id: "c1", category_id: "design", due_at: "2026-12-30T15:00:00Z", title: "Arte" });
  const f = { client: "c1", category: "design", from: "2026-12-11", to: "2026-12-15", q: "NATAL" };
  assert.deepEqual(filterTasks([a, b, c, d], "equipe", "eu", f, NOW).map((x) => x.id), [a.id]);
  assert.deepEqual(filterTasks([a, b, c, d], "equipe", "eu", { client: "none" }, NOW), []);
});

test("status padrão mostra só abertas; subtarefas ficam fora da lista", () => {
  const mae = t();
  const sub = t({ parent_id: mae.id });
  const done = t({ status: "concluida" });
  assert.deepEqual(filterTasks([mae, sub, done], "equipe", "eu", {}, NOW).map((x) => x.id), [mae.id]);
  assert.equal(filterTasks([mae, sub, done], "equipe", "eu", { status: "todas" }, NOW).length, 2);
  assert.deepEqual(filterTasks([mae, sub, done], "equipe", "eu", { status: "concluida" }, NOW).map((x) => x.id), [done.id]);
});

test("observador e prioridade", () => {
  const a = t({ priority: "urgente", members: [["ana", "observador"]] });
  const b = t({ priority: "baixa", members: [["ana", "colaborador"]] });
  assert.deepEqual(filterTasks([a, b], "equipe", "eu", { observer: "ana" }, NOW).map((x) => x.id), [a.id]);
  assert.deepEqual(filterTasks([a, b], "equipe", "eu", { owner: "ana" }, NOW).map((x) => x.id), [b.id]);
  assert.deepEqual(filterTasks([a, b], "equipe", "eu", { priority: "baixa" }, NOW).map((x) => x.id), [b.id]);
});

test("ordenação por prazo (sem prazo no fim) e por prioridade", () => {
  const sem = t({ priority: "urgente" });
  const cedo = t({ due_at: "2026-12-11T12:00:00Z", priority: "baixa" });
  const tarde = t({ due_at: "2026-12-20T12:00:00Z", priority: "alta" });
  assert.deepEqual(sortTasks([sem, tarde, cedo], "prazo").map((x) => x.id), [cedo.id, tarde.id, sem.id]);
  assert.deepEqual(sortTasks([sem, tarde, cedo], "prioridade").map((x) => x.id), [sem.id, tarde.id, cedo.id]);
});

test("dependência aberta bloqueia; concluída ou cancelada libera", () => {
  const a = t(), b = t(), c = t({ status: "cancelada" });
  const deps = [{ task_id: a.id, depends_on: b.id }, { task_id: a.id, depends_on: c.id }];
  assert.deepEqual(blockers(a.id, deps, [a, b, c]).map((x) => x.id), [b.id]);
  assert.deepEqual(blockers(a.id, deps, [a, { ...b, status: "concluida" }, c]), []);
});

test("rótulo de prazo", () => {
  assert.equal(dueLabel(t({ due_at: "2026-12-10T20:00:00-03:00" }), NOW), "hoje");
  assert.equal(dueLabel(t({ due_at: "2026-12-11T10:00:00-03:00" }), NOW), "amanhã");
  assert.equal(dueLabel(t({ due_at: "2026-12-07T10:00:00-03:00" }), NOW), "atrasada 3 dias");
  assert.equal(dueLabel(t({ due_at: "2026-12-15T10:00:00-03:00" }), NOW), "em 5 dias");
  assert.equal(dueLabel(t({ due_at: "2026-12-07T10:00:00-03:00", status: "concluida" }), NOW), "3 dias atrás");
});
