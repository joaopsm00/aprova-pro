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

export const thumb = (id: string, w = 800) => `https://drive.google.com/thumbnail?id=${id}&sz=w${w}`;
export const viewUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`;
export const previewUrl = (id: string) => `https://drive.google.com/file/d/${id}/preview`;
export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

const isImage = (e: Entry) => !e.folder && (/^image\//.test(e.mime) || /\.(png|jpe?g|webp|gif|heic)$/i.test(e.name));
const isVideo = (e: Entry) => !e.folder && (/^video\//.test(e.mime) || /\.(mp4|mov|m4v|webm)$/i.test(e.name));
const numOf = (name: string) => {
  const m = /\d+/.exec(name.replace(/\.[a-z0-9]{2,4}$/i, ""));
  return m ? parseInt(m[0], 10) : null;
};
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
  const items = conteudos.filter((e) => e.folder || isImage(e)).sort(natural);
  const used: Record<string, Set<number>> = { estatico: new Set(), carrossel: new Set() };
  const seq: Record<string, number> = { estatico: 0, carrossel: 0 };
  for (const e of items) {
    const kind: Kind = e.folder ? "carrossel" : "estatico";
    let n = numOf(e.name);
    if (n == null || used[kind].has(n)) {
      do seq[kind]++; while (used[kind].has(seq[kind]));
      n = seq[kind];
    }
    used[kind].add(n);
    if (kind === "carrossel") {
      const slides = (sub[e.id] || []).filter(isImage).sort(natural).map((s) => ({ id: s.id, name: s.name }));
      if (!slides.length) notes.push(`CARROSSEL ${n} ("${e.name}"): pasta vazia ou sem imagens.`);
      out.push({ kind, number: n, video_id: null, cover_id: slides[0]?.id ?? null, media: slides, folder_id: e.id });
    } else {
      out.push({ kind, number: n, video_id: null, cover_id: e.id, media: [{ id: e.id, name: e.name }], folder_id: null });
    }
  }
  return { posts: out, notes };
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
