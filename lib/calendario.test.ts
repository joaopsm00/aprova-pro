import { test } from "node:test";
import assert from "node:assert/strict";
import { postStatus } from "./calendario";

const base = { approval: "pendente" as const, posted: false, ig_media_id: null };

test("publicado só com publicação confirmada ou marcada", () => {
  assert.equal(postStatus({ ...base, approval: "aprovado", auto_publish: true }).key, "agendado");
  assert.equal(postStatus({ ...base, ig_media_id: "1" }).key, "publicado");
  assert.equal(postStatus({ ...base, posted: true }).key, "publicado");
});

test("fases antes da aprovação final", () => {
  assert.equal(postStatus(base, { status: "rascunho", plan_status: "rascunho" }).key, "planejado");
  assert.equal(postStatus(base, { status: "rascunho", plan_status: "enviado" }).key, "plano");
  assert.equal(postStatus(base, { status: "rascunho", plan_status: "aprovado" }).key, "producao");
  assert.equal(postStatus(base, { status: "enviado", plan_status: "aprovado" }).key, "aguardando");
  assert.equal(postStatus({ ...base, approval: "ajuste" }, { status: "enviado" }).key, "ajuste");
  assert.equal(postStatus({ ...base, publish_error: "x", approval: "aprovado" }).key, "falha");
});
