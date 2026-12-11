// Calendário global: situação de cada post, do planejado ao publicado.
export type PostLite = {
  approval: "pendente" | "aprovado" | "ajuste"; plan_approval?: "pendente" | "aprovado" | "ajuste";
  posted: boolean; ig_media_id: string | null; auto_publish?: boolean; publish_error?: string | null;
};
export type DelLite = { status: "rascunho" | "enviado" | "aprovado"; plan_status?: string | null };

export type PostStatus = { key: string; label: string; tone: "ok" | "warn" | "bad" | "accent" | "mute" };

/** Situação do post para o calendário. "Publicado" só com publicação confirmada (ou marcada à mão). */
export function postStatus(p: PostLite, d?: DelLite | null): PostStatus {
  if (p.ig_media_id || p.posted) return { key: "publicado", label: "Publicado", tone: "ok" };
  if (p.publish_error) return { key: "falha", label: "Falha ao publicar", tone: "bad" };
  if (p.approval === "aprovado" && p.auto_publish) return { key: "agendado", label: "Agendado", tone: "accent" };
  if (p.approval === "aprovado") return { key: "aprovado", label: "Aprovado", tone: "ok" };
  if (p.approval === "ajuste") return { key: "ajuste", label: "Em ajuste", tone: "bad" };
  if (d?.status === "enviado") return { key: "aguardando", label: "Aguardando aprovação final", tone: "warn" };
  if (d?.plan_status === "enviado") return { key: "plano", label: "Aguardando aprovação do cronograma", tone: "warn" };
  if (d?.plan_status === "rascunho") return { key: "planejado", label: "Planejado", tone: "mute" };
  return { key: "producao", label: "Em produção", tone: "mute" };
}

export const STATUS_FILTERS = [
  { key: "planejado", label: "Planejado" }, { key: "plano", label: "Cronograma com o cliente" },
  { key: "producao", label: "Em produção" }, { key: "aguardando", label: "Aprovação final" },
  { key: "ajuste", label: "Em ajuste" }, { key: "aprovado", label: "Aprovado" },
  { key: "agendado", label: "Agendado" }, { key: "publicado", label: "Publicado" }, { key: "falha", label: "Falha" },
];
