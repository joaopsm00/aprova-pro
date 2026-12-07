/**
 * Lê o cronograma no formato da equipe:
 *   ➔ SEMANA 1
 *   REELS - Tema do vídeo            (o tema pode quebrar na linha de baixo)
 *   Referência de ângulo / roteiro…
 *   Legenda: texto da legenda…
 *   CARROSSEL | ESTÁTICO             (sem tema: usa a primeira linha do conteúdo)
 * A numeração segue a ordem em que cada tipo aparece (REELS 1, 2, 3…),
 * que é a mesma usada nos arquivos do Drive (1.mp4, 2.mp4…).
 */
export type Kind = "reels" | "carrossel" | "estatico";
export type Parsed = { kind: Kind; number: number; explicit: boolean; title: string; caption: string | null; script: string | null; week: number | null; month: string | null };

export const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Linha que é só o nome do mês ("DEZEMBRO", "Janeiro de 2027"): separa seções do documento. */
const monthOf = (l: string) => {
  const m = /^([a-z]+)(?:\s+(?:de\s+)?\d{4})?$/.exec(fold(l));
  return m && MONTHS.includes(m[1]) ? m[1] : null;
};
// "Post de Natal", "Post sobre o Dia das Mães": estático com o tema no próprio título
// Cada palavra do tema começa com maiúscula (ou é conectivo): "Post de Natal" sim, "Post de hoje é especial" não.
const POSTHEAD = /^(?:post|Post|POST)\s+(?:de|do|da|dos|das|para|sobre|DE|DO|DA|DOS|DAS|PARA|SOBRE)\s+(?:(?:[A-ZÀ-Ý0-9][\wÀ-ÿ'-]*|de|do|da|dos|das|e|o|a)\s*){1,5}$/;

// Aceita maiúsculas ou não, com ou sem acento, "POST ESTÁTICO", "CARD" e número opcional ("CARROSSEL 2 - tema").
const HEAD = /^(?:POST\s+)?(REELS?|CARROSS[EÉ]L|EST[AÁ]TICO|CARD)\b\s*(?:N[º°o.]?\s*)?(\d{1,3})?\s*(?:[-–—:]\s*(.*))?$/i;
const WEEK = /^SEMANA\s+(\d{1,2})\b/i;
const SKIP = /^(refer[eê]ncia de [aâ]ngulo|formato:|introdu[cç][aã]o:|finaliza[cç][aã]o:|encerramento|texto (?:da|para a) arte|refer[eê]ncia de v[ií]deo|obs\.?:|observa[cç][aã]o:)/i;

const clean = (s: string) =>
  s.replace(/[​‌‍﻿]/g, "").replace(/^[\s●•▪◦➔→>\-–—*]+/, "").replace(/\s+/g, " ").trim();

/** Junta as linhas quebradas do PDF: parágrafo termina em . ! ? : ou linha vazia. */
function paragraphs(ls: string[]) {
  const ps: string[] = [];
  let buf = "";
  for (const l of ls) {
    if (!l) { if (buf) { ps.push(buf); buf = ""; } continue; }
    buf = buf ? `${buf} ${l}` : l;
    if (/[.!?:…"”]$/.test(l)) { ps.push(buf); buf = ""; }
  }
  if (buf) ps.push(buf);
  return ps.join("\n\n").trim();
}

export function parseCronograma(raw: string): Parsed[] {
  const lines = raw.split(/\r?\n/).map(clean);
  const out: Parsed[] = [];
  const count: Record<Kind, number> = { reels: 0, carrossel: 0, estatico: 0 };
  let week: number | null = null;
  let month: string | null = null;
  let cur: (Parsed & { body: string[]; cap: string[] | null; titled: boolean }) | null = null;

  const close = () => {
    if (!cur) return;
    let title = cur.title;
    if (!cur.titled) {
      // pula rótulos e observações (que podem continuar na linha de baixo)
      const body: string[] = [];
      let skipping = false;
      for (const l of cur.body) {
        if (SKIP.test(l)) { skipping = /^(obs|observa)/i.test(l) && !/[.!?]$/.test(l); continue; }
        if (skipping) { if (/[.!?]$/.test(l)) skipping = false; continue; }
        body.push(l);
      }
      // o tema é o 1º parágrafo, sem grudar o início de uma lista ("1. Dica")
      const cut = body.findIndex((l, i) => i > 0 && /^\d{1,2}[.)]\s/.test(l));
      const first = paragraphs(cut > 0 ? body.slice(0, cut) : body).split("\n\n")[0] || "";
      title = first.replace(/[.:]+$/, "");
      if (title.length > 90) title = title.slice(0, 87).replace(/\s+\S*$/, "") + "…";
    }
    const caption = cur.cap ? paragraphs(cur.cap) || null : null;
    // roteiro: tudo o que vem entre o título e a legenda (cenas, texto falado, referências)
    const script = cur.body.length ? paragraphs(cur.body) || null : null;
    out.push({ kind: cur.kind, number: cur.number, explicit: cur.explicit, title, caption, script, week: cur.week, month: cur.month });
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const w = WEEK.exec(l);
    if (w) { close(); week = Number(w[1]); continue; }
    const mo = monthOf(l);
    if (mo) { close(); month = mo; week = null; continue; }
    if (POSTHEAD.test(l)) {
      close();
      count.estatico++;
      cur = { kind: "estatico", number: count.estatico, explicit: false, title: l, caption: null, script: null, week, month, body: [], cap: null, titled: true };
      continue;
    }
    const h = HEAD.exec(l);
    if (h) {
      close();
      const t = h[1].toUpperCase();
      const k: Kind = /^R/.test(t) ? "reels" : /^CARR/.test(t) ? "carrossel" : "estatico";
      count[k] = h[2] ? Number(h[2]) : count[k] + 1;
      let title = (h[3] || "").trim();
      // tema quebrado em duas linhas: a de baixo começa com minúscula
      while (title && lines[i + 1] && /^[a-zà-ú(]/.test(lines[i + 1]) && !/[?.!]$/.test(title)) title += " " + lines[++i];
      cur = { kind: k, number: count[k], explicit: !!h[2], title, caption: null, script: null, week, month, body: [], cap: null, titled: !!title };
      continue;
    }
    if (!cur) continue;
    const lg = /^legenda\s*[:\-–—]\s*(.*)$/i.exec(l);
    if (lg) { cur.cap = lg[1] ? [lg[1]] : []; continue; }
    if (cur.cap) cur.cap.push(l);
    else cur.body.push(l);
  }
  close();
  return out;
}

/* ---------- Conferência da importação ---------- */
export type ImportItem = { kind: Kind; number: number | null; explicit?: boolean; title: string; caption: string | null; script?: string | null; week: number | null; month?: string | null };
export type ImportRow<P> = ImportItem & { n: number; match: P | null; on: boolean };

/**
 * Numera os posts marcados na ordem do documento, por tipo (1º carrossel marcado = CARROSSEL 1),
 * respeitando números escritos no próprio cronograma ("CARROSSEL 3"). Desmarcar renumera o resto.
 */
export function numberRows<P extends { kind: Kind; number: number }, R extends ImportRow<P>>(rows: R[], posts: P[]): R[] {
  const used: Record<Kind, Set<number>> = { reels: new Set(), carrossel: new Set(), estatico: new Set() };
  const fixed = (r: R) => r.on && r.number != null && r.explicit !== false;
  rows.forEach((r) => fixed(r) && used[r.kind].add(r.number!));
  const next: Record<Kind, number> = { reels: 0, carrossel: 0, estatico: 0 };
  return rows.map((r) => {
    let n = r.n;
    if (fixed(r)) n = r.number!;
    else if (r.on) { do next[r.kind]++; while (used[r.kind].has(next[r.kind])); n = next[r.kind]; }
    return { ...r, n, match: r.on ? posts.find((p) => p.kind === r.kind && p.number === n) || null : null };
  });
}
