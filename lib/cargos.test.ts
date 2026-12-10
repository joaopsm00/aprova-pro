import { test } from "node:test";
import assert from "node:assert/strict";
import { navFor, homeFor, focusOnMine, cargoLabel } from "./cargos";

test("gestor e cargo desconhecido veem tudo", () => {
  assert.equal(navFor("gestor").length, 6);
  assert.deepEqual(navFor(undefined), navFor("gestor"));
  assert.deepEqual(navFor("xyz"), navFor("gestor"));
});

test("designer não vê painel de clientes nem relatórios e começa nas demandas", () => {
  assert.ok(!navFor("designer").includes("/"));
  assert.ok(!navFor("designer").includes("/relatorios"));
  assert.equal(homeFor("designer"), "/demandas");
  assert.ok(navFor("filmmaker").includes("/gravacoes"));
});

test("foco em minhas demandas só para produção", () => {
  assert.ok(focusOnMine("designer") && focusOnMine("editor") && focusOnMine("filmmaker"));
  assert.ok(!focusOnMine("gestor") && !focusOnMine("atendimento"));
  assert.equal(cargoLabel("editor"), "Editor");
});
