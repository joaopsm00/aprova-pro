// Contas dos relatórios. "Publicado" = publicação confirmada (ig_media_id) ou marcada à mão, nunca só agendada.

export const hoursBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 3600000;

/** Média em horas de pares início→fim (ignora pares incompletos ou negativos). */
export function avgHours(pairs: [string | null | undefined, string | null | undefined][]): number | null {
  const v = pairs.filter(([a, b]) => a && b).map(([a, b]) => hoursBetween(a!, b!)).filter((h) => h >= 0);
  return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
}

export function fmtHours(h: number | null): string {
  if (h == null) return "—";
  if (h < 1) return "menos de 1 h";
  if (h < 48) return `${Math.round(h)} h`;
  return `${(h / 24).toFixed(1).replace(".", ",")} dias`;
}

type PostR = { client_id: string; scheduled_at: string | null; posted: boolean; ig_media_id: string | null; publish_error: string | null };

/** Por cliente: planejados no período x publicados, e falhas. */
export function deliveriesByClient(posts: PostR[]) {
  const m = new Map<string, { planned: number; published: number; failed: number }>();
  for (const p of posts) {
    const r = m.get(p.client_id) || { planned: 0, published: 0, failed: 0 };
    r.planned++;
    if (p.ig_media_id || p.posted) r.published++;
    else if (p.publish_error) r.failed++;
    m.set(p.client_id, r);
  }
  return m;
}

/** Conta por chave (ex.: tarefas concluídas por pessoa). */
export function countBy<T>(rows: T[], keys: (r: T) => string[]): Map<string, number> {
  const m = new Map<string, number>();
  rows.forEach((r) => keys(r).forEach((k) => m.set(k, (m.get(k) || 0) + 1)));
  return m;
}
