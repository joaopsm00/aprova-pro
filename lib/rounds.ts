// Rodadas de ajuste e histórico de versões de cada post.
import type { Review } from "./supabase";

/** Limite que vale para o cliente: o dele, senão o da agência; null = sem limite. */
export function roundLimit(client?: { max_rounds?: number | null } | null, agency?: { max_rounds?: number | null } | null): number | null {
  return client?.max_rounds ?? agency?.max_rounds ?? null;
}

/** Rodada atual do post: 1 + ajustes pedidos na aprovação final. Passou do limite não bloqueia, só avisa. */
export function roundInfo(adjustCount: number | undefined, limit: number | null) {
  const used = adjustCount || 0;
  return { round: used + 1, used, limit, over: limit != null && used > limit, last: limit != null && used === limit };
}

const DECISION: Record<Review["decision"], string> = {
  aprovado: "aprovou", ajuste: "pediu ajuste", pendente: "reabriu", reenviado: "corrigiu e reenviou",
};

/** Frase curta para o histórico: "Maria pediu ajuste no cronograma · rodada 1". */
export function reviewText(r: Pick<Review, "decision" | "stage" | "who" | "by_team" | "round">) {
  // equipe vem gravada pelo e-mail: mostra só o nome antes do @
  const who = (r.who && (r.by_team ? r.who.split("@")[0] : r.who)) || (r.by_team ? "A equipe" : "O cliente");
  const where = r.stage === "plano" ? "no cronograma" : "na aprovação final";
  return `${who} ${DECISION[r.decision]} ${where} · rodada ${r.round}`;
}

/** O que mudou entre duas versões guardadas (para mostrar "legenda e arte mudaram"). */
export function changedParts(a: Review["snapshot"], b: Review["snapshot"]): string[] {
  const out: string[] = [];
  if ((a.title || "") !== (b.title || "")) out.push("título");
  if ((a.caption || "") !== (b.caption || "")) out.push("legenda");
  if ((a.script || "") !== (b.script || "")) out.push("roteiro");
  if ((a.scheduled_at || "") !== (b.scheduled_at || "")) out.push("data");
  const files = (s: Review["snapshot"]) => [s.cover_id || "", s.video_id || "", ...(s.media || []).map((m) => m.id)].join(",");
  if (files(a) !== files(b)) out.push("arquivos");
  return out;
}
