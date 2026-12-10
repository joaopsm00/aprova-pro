// Etapas da entrega do mês, na ordem do trabalho: cronograma → produção → aprovação final → publicação.
export type StepKey = "cronograma" | "producao" | "final" | "publicacao";
export type StepState = "feito" | "atual" | "depois" | "pulado";
export type Step = { key: StepKey; label: string; state: StepState; hint: string };

type D = { status: "rascunho" | "enviado" | "aprovado"; plan_status?: string | null };
type P = { kind: string; video_id: string | null; cover_id?: string | null; media: unknown[]; posted?: boolean; ig_media_id?: string | null; approval?: string };

const hasFiles = (p: P) => (p.kind === "reels" ? !!p.video_id : p.media.length > 0);

export function deliverySteps(d: D, posts: P[]): Step[] {
  const plan = d.plan_status || "dispensado";
  const planDone = plan === "aprovado" || plan === "dispensado";
  const withFiles = posts.filter(hasFiles).length;
  const approved = posts.filter((p) => p.approval === "aprovado").length;
  const published = posts.filter((p) => p.posted || p.ig_media_id).length;
  const allPublished = posts.length > 0 && published === posts.length;

  const cron: Step = {
    key: "cronograma", label: "Cronograma",
    state: plan === "dispensado" ? "pulado" : planDone ? "feito" : "atual",
    hint: plan === "dispensado" ? "Etapa pulada" : plan === "aprovado" ? "Aprovado pelo cliente" : plan === "enviado" ? "Com o cliente" : "Montar e enviar",
  };
  const prod: Step = {
    key: "producao", label: "Produção",
    state: d.status !== "rascunho" ? "feito" : planDone ? "atual" : "depois",
    hint: posts.length ? `${withFiles} de ${posts.length} com arquivo` : "Ligar os arquivos do Drive",
  };
  const fin: Step = {
    key: "final", label: "Aprovação final",
    state: d.status === "aprovado" ? "feito" : d.status === "enviado" ? "atual" : "depois",
    hint: d.status === "rascunho" ? "Enviar o link com os arquivos" : `${approved} de ${posts.length} aprovados`,
  };
  const pub: Step = {
    key: "publicacao", label: "Publicação",
    state: allPublished ? "feito" : d.status === "aprovado" ? "atual" : "depois",
    hint: posts.length ? `${published} de ${posts.length} publicados` : "Agendar no Instagram",
  };
  return [cron, prod, fin, pub];
}

/** Etapa em que a entrega está agora (a primeira "atual"; tudo feito = publicação). */
export const currentStep = (steps: Step[]): StepKey => steps.find((s) => s.state === "atual")?.key ?? "publicacao";
