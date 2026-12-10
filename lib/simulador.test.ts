// Testes do Simulador de Perfil. Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOrder, movedCount, moveItem, photoUrl, scheduleOrder, simStatus } from "./simulador";
import type { Post } from "./supabase";

const post = (id: string, at: string | null, extra: Partial<Post> = {}): Post => ({
  id, delivery_id: "d", client_id: "c", kind: "estatico", number: 1, title: null, caption: null, scheduled_at: at,
  video_id: null, cover_id: null, media: [], folder_id: null, posted: false, approval: "pendente", approval_note: null, ...extra,
});

test("status: cada situação vira um status distinto", () => {
  assert.equal(simStatus(post("a", null), "rascunho"), "planejado");
  assert.equal(simStatus(post("a", null), "enviado"), "aguardando");
  assert.equal(simStatus(post("a", null, { approval: "ajuste" }), "enviado"), "ajuste");
  assert.equal(simStatus(post("a", "2026-12-20T15:00:00Z", { approval: "aprovado" }), "enviado"), "aprovado");
  assert.equal(simStatus(post("a", "2026-12-20T15:00:00Z", { approval: "aprovado", auto_publish: true }), "enviado"), "agendado");
  assert.equal(simStatus(post("a", null, { approval: "aprovado", auto_publish: true }), "enviado"), "aprovado");
  assert.equal(simStatus(post("a", "2026-12-01T15:00:00Z", { approval: "aprovado", published_at: "2026-12-01T15:00:05Z" }), "aprovado"), "publicado");
  assert.equal(simStatus(post("a", "2026-12-01T15:00:00Z", { posted: true }), "enviado"), "publicado");
});

test("sequência do cronograma: mais novo em cima, sem data no topo", () => {
  const ids = scheduleOrder([post("dez1", "2026-12-01T12:00:00Z"), post("sem", null), post("dez9", "2026-12-09T12:00:00Z")]).map((p) => p.id);
  assert.deepEqual(ids, ["sem", "dez9", "dez1"]);
});

test("ordem visual troca só os posts salvos e não mexe nas datas", () => {
  const base = scheduleOrder([post("a", "2026-12-04T12:00:00Z"), post("b", "2026-12-03T12:00:00Z"), post("c", "2026-12-02T12:00:00Z"), post("d", "2026-12-01T12:00:00Z")]);
  const shown = applyOrder(base, ["c", "a"]);
  assert.deepEqual(shown.map((p) => p.id), ["c", "b", "a", "d"]);
  assert.equal(shown.find((p) => p.id === "c")!.scheduled_at, "2026-12-02T12:00:00Z");
  assert.equal(movedCount(base, shown), 2);
  // post novo (fora da ordem salva) entra na posição do cronograma
  const withNew = scheduleOrder([...base, post("novo", "2026-12-05T12:00:00Z")]);
  assert.deepEqual(applyOrder(withNew, ["c", "a"]).map((p) => p.id), ["novo", "c", "b", "a", "d"]);
  // id apagado na ordem salva é ignorado
  assert.deepEqual(applyOrder(base, ["sumiu", "d", "a"]).map((p) => p.id), ["d", "b", "c", "a"]);
  assert.deepEqual(applyOrder(base, []).map((p) => p.id), ["a", "b", "c", "d"]);
});

test("arrastar move o item", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
});

test("foto do cabeçalho aceita Drive e https, recusa o resto", () => {
  assert.equal(photoUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing"), "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w400");
  assert.equal(photoUrl("https://exemplo.com/foto.jpg"), "https://exemplo.com/foto.jpg");
  assert.equal(photoUrl("javascript:alert(1)"), null);
  assert.equal(photoUrl(""), null);
});
