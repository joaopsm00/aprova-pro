// Tudo que é Drive: IDs a partir de links, URLs de miniatura/preview e a lógica de casar arquivos com posts.
import type { Kind, Media } from "./supabase";

export type Entry = { id: string; name: string; mime: string; folder: boolean };

export function folderId(link: string | undefined | null): string | null {
  if (!link) return null;
  const s = link.trim();
  const m = /\/folders\/([\w-]{10,})/.exec(s) || /[?&]id=([\w-]{10,})/.exec(s);
  if (m) return m[1];
  if (/^[\w-]{20,}$/.test(s)) return s;
  return null;
}

/** Link colado à mão: diz se é pasta ou arquivo e devolve o ID. */
export function linkTarget(link: string): { type: "folder" | "file"; id: string } | null {
  const t = link.trim();
  const folder = /\/folders\/([\w-]{10,})/.exec(t);
  if (folder) return { type: "folder", id: folder[1] };
  const file = /\/(?:file|document|presentation|spreadsheets)\/d\/([\w-]{10,})/.exec(t) || /[?&]id=([\w-]{10,})/.exec(t);
  if (file) return { type: "file", id: file[1] };
  return null;
}
export const isImageEntry = (e: Entry) => isImage(e);

/** Vários links colados de uma vez (um por linha, ou separados por espaço/vírgula), na ordem. */
export function driveLinks(text: string): { targets: { type: "folder" | "file"; id: string }[]; bad: string[] } {
  const targets: { type: "folder" | "file"; id: string }[] = [], bad: string[] = [];
  for (const part of text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)) {
    const t = linkTarget(part);
    if (t) targets.push(t); else bad.push(part);
  }
  return { targets, bad };
}

export const thumb = (id: string, w = 800) => `https://drive.google.com/thumbnail?id=${id}&sz=w${w}`;
export const viewUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`;
export const previewUrl = (id: string) => `https://drive.google.com/file/d/${id}/preview`;
export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

const isImage = (e: Entry) => !e.folder && (/^image\//.test(e.mime) || /\.(png|jpe?g|webp|gif|heic)$/i.test(e.name));
const isVideo = (e: Entry) => !e.folder && (/^video\//.test(e.mime) || /\.(mp4|mov|m4v|webm)$/i.test(e.name));
/** Número do arquivo/pasta: ignora datas e anos ("2026-12-25 natal" não vira 2026). */
export const numOf = (name: string) => {
  const base = name
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/\d{1,4}[-_./]\d{1,2}[-_./]\d{1,4}/g, " ")
    .replace(/\b(19|20)\d{2}\b/g, " ");
  for (const m of base.matchAll(/\d+/g)) {
    const n = parseInt(m[0], 10);
    if (n > 0 && n < 1000) return n;
  }
  return null;
};
/** "Carrossel 1 - 2.png", "carrossel1_3.jpg", "CARROSSEL 2 lâmina 4.png": lâmina solta de um carrossel. */
export function looseSlide(name: string): { carousel: number; slide: number } | null {
  const m = /^carross?el\s*(\d{1,3})\s*(?:[-_.–—]|\s)\s*(?:lamina\s*)?(\d{1,3})(?:\s|\.|$)/.exec(fold(name.replace(/\.[a-z0-9]{2,4}$/i, "")) + " ");
  return m ? { carousel: +m[1], slide: +m[2] } : null;
}
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/**
 * Pasta dentro de Conteúdos: um carrossel, ou uma pasta que agrupa um tipo inteiro.
 * Decide pelo conteúdo (só subpastas = grupo de carrosséis) e pelo nome (ESTÁTICOS, CARDS, ARTES = estáticos),
 * então "CARROSSEIS", "Carrosséis dezembro" ou "Semana 1" com subpastas funcionam igual.
 */
export function folderRole(e: Entry, inner: Entry[] | undefined): "carrossel" | "grupo-carrossel" | "grupo-estatico" | "reels" {
  const n = fold(e.name).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const items = inner || [];
  const imgs = items.filter(isImage).length, dirs = items.filter((x) => x.folder).length;
  if (/^(posts? )?(estaticos?|cards?|artes?)\b/.test(n) && imgs) return "grupo-estatico";
  if (/^(reels?|videos?)\b/.test(n) && !imgs && !dirs) return "reels";
  if (dirs && (!imgs || /^carross(eis|eles)\b/.test(n))) return "grupo-carrossel";
  return "carrossel";
}
export const natural = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "pt-BR", { numeric: true, sensitivity: "base" });

export type Planned = {
  kind: Kind;
  number: number;
  video_id: string | null;
  cover_id: string | null;
  media: Media[];
  folder_id: string | null;
};

/**
 * Regras:
 *  Vídeos:    "1.mp4"  -> REELS 1 (vídeo)
 *  Capas:     "1.png"  -> REELS 1 (capa)
 *  Conteúdos: imagem solta -> ESTÁTICO (número do nome, ou ordem)
 *             subpasta     -> CARROSSEL (número do nome, ou ordem); lâminas em ordem natural, 1ª = capa
 */
export function plan(
  videos: Entry[],
  capas: Entry[],
  conteudos: Entry[],
  sub: Record<string, Entry[]>
): { posts: Planned[]; notes: string[] } {
  const notes: string[] = [];
  const reels = new Map<number, Planned>();
  const get = (n: number) => {
    if (!reels.has(n)) reels.set(n, { kind: "reels", number: n, video_id: null, cover_id: null, media: [], folder_id: null });
    return reels.get(n)!;
  };
  const vids = videos.filter(isVideo).sort(natural);
  vids.forEach((v, i) => {
    const n = numOf(v.name) ?? i + 1;
    if (get(n).video_id) notes.push(`Dois vídeos com o número ${n}: usei o primeiro.`);
    else get(n).video_id = v.id;
  });
  const caps = capas.filter(isImage).sort(natural);
  caps.forEach((c, i) => {
    const n = numOf(c.name) ?? i + 1;
    if (!get(n).cover_id) get(n).cover_id = c.id;
  });
  for (const r of reels.values()) {
    if (!r.video_id) notes.push(`REELS ${r.number}: tem capa, mas falta o vídeo.`);
    else if (!r.cover_id) notes.push(`REELS ${r.number}: falta a capa (uso a miniatura do vídeo por enquanto).`);
  }

  const out: Planned[] = [...reels.values()];

  // Conteúdos: aceita tudo solto (imagem = estático, subpasta = carrossel)
  // ou organizado em pastas de tipo (CARROSSEIS/CARROSSEL 1/…, ESTATICOS/1.png…).
  type Cand = { kind: "estatico" | "carrossel"; e: Entry };
  const cands: Cand[] = [];
  // lâminas soltas na raiz ("Carrossel 1 - 2.png") viram um carrossel, não estáticos
  const loose = new Map<number, Entry[]>();
  for (const e of conteudos) {
    if (!e.folder) {
      if (!isImage(e)) continue;
      const ls = looseSlide(e.name);
      if (ls) { if (!loose.has(ls.carousel)) loose.set(ls.carousel, []); loose.get(ls.carousel)!.push(e); }
      else cands.push({ kind: "estatico", e });
      continue;
    }
    const inner = sub[e.id] || [];
    const role = folderRole(e, inner);
    if (role === "grupo-carrossel") {
      inner.filter((x) => x.folder).forEach((x) => cands.push({ kind: "carrossel", e: x }));
      const loose = inner.filter(isImage).length;
      if (loose) notes.push(`"${e.name}" tem ${loose} imagem(ns) solta(s): cada carrossel precisa da própria subpasta. Ignorei essas imagens.`);
    } else if (role === "grupo-estatico") {
      inner.filter(isImage).forEach((x) => cands.push({ kind: "estatico", e: x }));
      if (inner.some((x) => x.folder)) notes.push(`"${e.name}" tem subpastas: estáticos são imagens soltas, então ignorei as subpastas.`);
    } else if (role === "reels") {
      notes.push(`"${e.name}" está em Conteúdos: reels vão nas pastas de Vídeos e Capas. Ignorei.`);
    } else cands.push({ kind: "carrossel", e });
  }

  for (const kind of ["carrossel", "estatico"] as const) {
    const list = cands.filter((c) => c.kind === kind).sort((a, b) => natural(a.e, b.e));
    // 1º os que têm número no nome; depois os sem número ocupam os números livres
    const num = new Map<Entry, number>();
    const used = new Set<number>();
    if (kind === "carrossel") for (const [n, files] of loose) {
      const slides = [...files].sort((a, b) => (looseSlide(a.name)!.slide - looseSlide(b.name)!.slide) || natural(a, b)).map((f) => ({ id: f.id, name: f.name }));
      out.push({ kind, number: n, video_id: null, cover_id: slides[0].id, media: slides, folder_id: null });
      used.add(n);
    }
    for (const c of list) {
      const n = numOf(c.e.name);
      if (n != null && !used.has(n)) { num.set(c.e, n); used.add(n); }
      else if (n != null) notes.push(`${KIND_LABEL[kind]}: dois itens com o número ${n} ("${c.e.name}"). Dei o próximo número livre.`);
    }
    let seq = 0;
    for (const c of list) {
      if (num.has(c.e)) continue;
      do seq++; while (used.has(seq));
      num.set(c.e, seq); used.add(seq);
    }
    for (const c of list) {
      const n = num.get(c.e)!;
      if (kind === "carrossel") {
        const inner = sub[c.e.id] || [];
        const slides = inner.filter(isImage).sort(natural).map((s) => ({ id: s.id, name: s.name }));
        if (!slides.length) notes.push(`CARROSSEL ${n} ("${c.e.name}"): pasta vazia ou sem imagens.`);
        const skipped = inner.filter((x) => x.folder || isVideo(x)).length;
        if (skipped && slides.length) notes.push(`CARROSSEL ${n}: ignorei ${skipped} item(ns) que não são imagem (vídeo ou pasta).`);
        out.push({ kind, number: n, video_id: null, cover_id: slides[0]?.id ?? null, media: slides, folder_id: c.e.id });
      } else {
        out.push({ kind, number: n, video_id: null, cover_id: c.e.id, media: [{ id: c.e.id, name: c.e.name }], folder_id: null });
      }
    }
  }
  return { posts: out, notes };
}

/** Pastas de Conteúdos que precisam ser abertas: carrosséis, pastas de tipo e os carrosséis dentro delas. */
export async function readSubfolders(conteudos: Entry[], list: (id: string) => Promise<Entry[]>, progress?: (msg: string) => void) {
  const sub: Record<string, Entry[]> = {};
  const open = async (e: Entry) => { progress?.(`Lendo "${e.name}"…`); sub[e.id] = await list(e.id); };
  const top = conteudos.filter((e) => e.folder);
  await Promise.all(top.map(open));
  const inner = top.filter((e) => folderRole(e, sub[e.id]) === "grupo-carrossel").flatMap((e) => (sub[e.id] || []).filter((x) => x.folder));
  await Promise.all(inner.map(open));
  return sub;
}

/** Cada parte do post com o próprio link do Drive (vídeo, capa, cada lâmina), na ordem. */
export function partLinks(p: { kind: Kind; video_id: string | null; cover_id: string | null; media: Media[]; folder_id: string | null }): { label: string; id: string; url: string }[] {
  const out: { label: string; id: string; url: string }[] = [];
  if (p.kind === "reels") {
    if (p.video_id) out.push({ label: "Vídeo", id: p.video_id, url: viewUrl(p.video_id) });
    if (p.cover_id) out.push({ label: "Capa", id: p.cover_id, url: viewUrl(p.cover_id) });
  } else if (p.kind === "carrossel") {
    (p.media || []).forEach((m, i) => out.push({ label: `Lâmina ${i + 1}`, id: m.id, url: viewUrl(m.id) }));
  } else if (p.media?.[0]) out.push({ label: "Arte", id: p.media[0].id, url: viewUrl(p.media[0].id) });
  return out;
}

export const KIND_LABEL: Record<Kind, string> = { reels: "REELS", estatico: "ESTÁTICO", carrossel: "CARROSSEL" };

export function coverOf(p: { kind: Kind; cover_id: string | null; video_id: string | null; media: Media[] }) {
  return p.cover_id || p.media?.[0]?.id || p.video_id || null;
}

/* ---------- Trocas manuais (videomaker/designer numerou errado) ---------- */
export type Group = "video" | "cover" | "asset";
export const GROUP_FIELDS: Record<Group, ("video_id" | "cover_id" | "media" | "folder_id")[]> = {
  video: ["video_id"],
  cover: ["cover_id"],
  asset: ["media", "cover_id", "folder_id"],
};
export const groupsOf = (k: Kind): Group[] => (k === "reels" ? ["video", "cover"] : ["asset"]);
type FileFields = { video_id: string | null; cover_id: string | null; media: Media[]; folder_id: string | null };
const keyOf = (g: Group, p: FileFields) =>
  g === "video" ? p.video_id : g === "cover" ? p.cover_id : p.folder_id || p.media?.[0]?.id || null;

/**
 * Aplica as trocas manuais sobre o que veio do Drive: o post travado mantém o arquivo escolhido,
 * e o post que receberia esse arquivo pelo número fica com o que o travado receberia (troca).
 */
export function keepPins(planned: Planned[], existing: (FileFields & { kind: Kind; number: number; pins?: string[] | null })[]) {
  const byKey = (k: Kind, n: number) => planned.find((p) => p.kind === k && p.number === n);
  for (const ex of existing) {
    for (const g of (ex.pins || []) as Group[]) {
      if (!groupsOf(ex.kind).includes(g)) continue;
      const mine = byKey(ex.kind, ex.number);
      const want = keyOf(g, ex);
      if (!mine || !want) continue;
      const holder = planned.find((p) => p !== mine && p.kind === ex.kind && keyOf(g, p) === want &&
        !(existing.find((e) => e.kind === p.kind && e.number === p.number)?.pins || []).includes(g));
      const fields = GROUP_FIELDS[g];
      if (holder) for (const f of fields) (holder as Record<string, unknown>)[f] = (mine as Record<string, unknown>)[f];
      for (const f of fields) (mine as Record<string, unknown>)[f] = (ex as Record<string, unknown>)[f];
    }
  }
  return planned;
}

/* ---------- Proporção aceita pela Meta no feed: de 4:5 (0,8) a 1,91:1 ---------- */
export const RATIO_MIN = 0.8, RATIO_MAX = 1.91;
/** Nome comum da proporção (1080×1350 → "4:5"). */
export function ratioLabel(w: number, h: number) {
  const r = w / h;
  const known: [string, number][] = [["9:16", 9 / 16], ["2:3", 2 / 3], ["3:4", 3 / 4], ["4:5", 4 / 5], ["1:1", 1], ["4:3", 4 / 3], ["3:2", 3 / 2], ["16:9", 16 / 9], ["1,91:1", 1.91], ["2:1", 2]];
  const near = known.find(([, v]) => Math.abs(v - r) < 0.015);
  return near ? near[0] : `${w}×${h}`;
}
/** null se a Meta aceita; senão, o motivo. A miniatura do Drive arredonda, então há folga de 1%. */
export function ratioIssue(w: number, h: number): string | null {
  if (!w || !h) return null;
  const r = w / h;
  if (r < RATIO_MIN * 0.99) return `${ratioLabel(w, h)} é alta demais (o Instagram aceita até 4:5)`;
  if (r > RATIO_MAX * 1.01) return `${ratioLabel(w, h)} é larga demais (o Instagram aceita até 1,91:1)`;
  return null;
}
