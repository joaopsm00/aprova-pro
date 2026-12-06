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
export type Parsed = { kind: Kind; number: number; title: string; caption: string | null; week: number | null };

// Aceita maiúsculas ou não, com ou sem acento, "POST ESTÁTICO", "CARD" e número opcional ("CARROSSEL 2 - tema").
const HEAD = /^(?:POST\s+)?(REELS?|CARROSS[EÉ]L|EST[AÁ]TICO|CARD)\b\s*(?:N[º°o.]?\s*)?(\d{1,3})?\s*(?:[-–—:]\s*(.*))?$/i;
const WEEK = /^SEMANA\s+(\d{1,2})\b/i;
const SKIP = /^(refer[eê]ncia de [aâ]ngulo|formato:|introdu[cç][aã]o:|finaliza[cç][aã]o:|encerramento|texto da arte|obs\.?:|observa[cç][aã]o:)/i;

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
      const first = paragraphs(body).split("\n\n")[0] || "";
      title = first.replace(/[.:]+$/, "");
      if (title.length > 90) title = title.slice(0, 87).replace(/\s+\S*$/, "") + "…";
    }
    const caption = cur.cap ? paragraphs(cur.cap) || null : null;
    out.push({ kind: cur.kind, number: cur.number, title, caption, week: cur.week });
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const w = WEEK.exec(l);
    if (w) { close(); week = Number(w[1]); continue; }
    const h = HEAD.exec(l);
    if (h) {
      close();
      const t = h[1].toUpperCase();
      const k: Kind = /^R/.test(t) ? "reels" : /^CARR/.test(t) ? "carrossel" : "estatico";
      count[k] = h[2] ? Number(h[2]) : count[k] + 1;
      let title = (h[3] || "").trim();
      // tema quebrado em duas linhas: a de baixo começa com minúscula
      while (title && lines[i + 1] && /^[a-zà-ú(]/.test(lines[i + 1]) && !/[?.!]$/.test(title)) title += " " + lines[++i];
      cur = { kind: k, number: count[k], title, caption: null, week, body: [], cap: null, titled: !!title };
      continue;
    }
    if (!cur) continue;
    const lg = /^legenda:\s*(.*)$/i.exec(l);
    if (lg) { cur.cap = lg[1] ? [lg[1]] : []; continue; }
    if (cur.cap) cur.cap.push(l);
    else cur.body.push(l);
  }
  close();
  return out;
}
