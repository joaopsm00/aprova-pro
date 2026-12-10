// Simulador de Perfil: status de cada post na grade e ordem visual (que nunca mexe nas datas).
import type { Delivery, Post } from "./supabase";

/** Dados do cabeçalho preenchidos à mão pela equipe + ordem visual da grade. Fica em clients.profile_sim. */
export type ProfileSim = {
  name?: string;      // nome exibido no perfil (padrão: nome do cliente)
  photo?: string;     // link de imagem ou do Drive (padrão: foto do cliente)
  category?: string;  // ex.: "Restaurante", "Clínica odontológica"
  bio?: string;
  link?: string;
  order?: string[];   // ids dos posts na ordem visual escolhida; vazio = ordem do cronograma
};

export type SimStatus = "planejado" | "aguardando" | "aprovado" | "agendado" | "publicado" | "ajuste";

export const SIM_STATUS: Record<SimStatus, { t: string; short: string; hint: string; dot: string; chip: string }> = {
  planejado: { t: "Planejado", short: "Planejado", hint: "No planejamento, o cliente ainda não recebeu.", dot: "bg-mute", chip: "bg-ink/10 text-ink" },
  aguardando: { t: "Aguardando aprovação", short: "Aguardando", hint: "Enviado ao cliente, sem resposta ainda.", dot: "bg-warn", chip: "bg-warn/15 text-warn" },
  aprovado: { t: "Aprovado", short: "Aprovado", hint: "O cliente aprovou. Ainda não está agendado.", dot: "bg-ok", chip: "bg-ok/15 text-ok" },
  agendado: { t: "Agendado", short: "Agendado", hint: "Aprovado e com publicação automática marcada.", dot: "bg-sky-400", chip: "bg-sky-400/15 text-sky-400" },
  publicado: { t: "Publicado", short: "Publicado", hint: "Publicação confirmada.", dot: "bg-fuchsia-400", chip: "bg-fuchsia-400/15 text-fuchsia-400" },
  ajuste: { t: "Em ajuste", short: "Em ajuste", hint: "O cliente pediu alteração; voltou para a produção.", dot: "bg-bad", chip: "bg-bad/15 text-bad" },
};

/** Publicado só com confirmação: pela integração (published_at / ig_media_id) ou marcado como postado pela equipe. */
export const publishedBy = (p: Post): "integracao" | "manual" | null =>
  p.published_at || p.ig_media_id ? "integracao" : p.posted ? "manual" : null;

export function simStatus(p: Post, delivery: Delivery["status"] | undefined): SimStatus {
  if (publishedBy(p)) return "publicado";
  if (p.approval === "ajuste") return "ajuste";
  if (p.approval === "aprovado") return p.auto_publish && p.scheduled_at ? "agendado" : "aprovado";
  if (delivery && delivery !== "rascunho") return "aguardando";
  return "planejado";
}

/** Sequência do cronograma como no Instagram: mais novo em cima. Sem data vai para o topo (ainda vai sair). */
export function scheduleOrder(posts: Post[]): Post[] {
  return [...posts].sort((a, b) => {
    if (!a.scheduled_at || !b.scheduled_at) return !a.scheduled_at && !b.scheduled_at ? b.number - a.number : !a.scheduled_at ? -1 : 1;
    return b.scheduled_at.localeCompare(a.scheduled_at) || b.number - a.number;
  });
}

/**
 * Aplica a ordem visual salva sem tirar ninguém do lugar à toa:
 * os posts que estão na ordem salva trocam de lugar entre si (nos espaços que já ocupavam);
 * posts novos, que não estavam na ordem salva, ficam na posição do cronograma.
 */
export function applyOrder(base: Post[], order: string[] | undefined): Post[] {
  if (!order?.length) return base;
  const rank = new Map(order.map((id, i) => [id, i]));
  const ranked = base.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  let k = 0;
  return base.map((p) => (rank.has(p.id) ? ranked[k++] : p));
}

/** Quantos posts estão fora da posição do cronograma (para avisar que a grade foi reorganizada). */
export const movedCount = (base: Post[], shown: Post[]) => shown.filter((p, i) => base[i]?.id !== p.id).length;

/** Move um item de uma posição para outra (arrastar e soltar). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

/** Foto do cabeçalho: aceita link do Drive (vira miniatura) ou URL direta de imagem. */
export function photoUrl(v: string | undefined | null): string | null {
  const s = (v || "").trim();
  if (!s) return null;
  const m = /\/file\/d\/([\w-]{10,})/.exec(s) || /[?&]id=([\w-]{10,})/.exec(s);
  if (m && /drive\.google|docs\.google/.test(s)) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400`;
  return /^https:\/\//.test(s) ? s : null;
}

/** Link da bio exibido sem https:// e sem barra final, como no Instagram. */
export const prettyLink = (v: string) => v.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
export const safeHref = (v: string) => { const s = v.trim(); return /^https?:\/\//.test(s) ? s : `https://${s}`; };
