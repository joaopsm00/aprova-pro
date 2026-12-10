import { test } from "node:test";
import assert from "node:assert/strict";
import { deliverySteps, currentStep } from "./etapas";

const reel = (o = {}) => ({ kind: "reels", video_id: "v", media: [], ...o });

test("começa no cronograma quando o cliente aprova o plano", () => {
  const s = deliverySteps({ status: "rascunho", plan_status: "rascunho" }, [reel({ video_id: null })]);
  assert.equal(currentStep(s), "cronograma");
  assert.equal(s[1].state, "depois");
});

test("cronograma pulado vai direto para produção", () => {
  const s = deliverySteps({ status: "rascunho", plan_status: "dispensado" }, [reel(), reel({ video_id: null })]);
  assert.equal(s[0].state, "pulado");
  assert.equal(currentStep(s), "producao");
  assert.equal(s[1].hint, "1 de 2 com arquivo");
});

test("enviado = aprovação final; aprovado = publicação", () => {
  assert.equal(currentStep(deliverySteps({ status: "enviado", plan_status: "aprovado" }, [reel()])), "final");
  const s = deliverySteps({ status: "aprovado", plan_status: "aprovado" }, [reel({ posted: true }), reel()]);
  assert.equal(currentStep(s), "publicacao");
  assert.equal(s[3].hint, "1 de 2 publicados");
});
