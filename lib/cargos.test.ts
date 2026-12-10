import { test } from "node:test";
import assert from "node:assert/strict";
import { accessOf, homeOf, pageOf, type CargoRow } from "./cargos";

const designer: CargoRow = { id: "1", name: "Designer", scope: "meu", pages: ["/demandas", "/calendario", "/equipe"], manage: false, client_notices: false, position: 2 };

test("dono vê e gerencia tudo, mesmo com cargo", () => {
  const a = accessOf("owner", designer);
  assert.equal(a.pages.length, 6); assert.equal(a.scope, "tudo"); assert.ok(a.manage);
});

test("sem cargo vê tudo mas não gerencia", () => {
  const a = accessOf("member", null);
  assert.equal(a.pages.length, 6); assert.ok(!a.manage);
});

test("designer: só as telas marcadas, na ordem do menu, começando nas demandas", () => {
  const a = accessOf("member", { ...designer, pages: ["/equipe", "/demandas"] });
  assert.deepEqual(a.pages, ["/demandas", "/equipe"]);
  assert.equal(homeOf(a), "/demandas"); assert.equal(a.scope, "meu");
});

test("cargo sem nenhuma tela ainda abre as demandas", () => {
  assert.deepEqual(accessOf("member", { ...designer, pages: [] }).pages, ["/demandas"]);
});

test("rotas internas caem no item certo do menu", () => {
  assert.equal(pageOf("/entregas/abc"), null);
  assert.equal(pageOf("/clientes/x"), "/");
  assert.equal(pageOf("/demandas"), "/demandas");
  assert.equal(pageOf("/login"), null);
});
