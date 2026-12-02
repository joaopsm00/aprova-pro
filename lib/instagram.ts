// Leitura do Instagram pela Graph API da Meta, com o token do usuário do sistema do BM 01.
// Só roda no servidor (usa META_SYSTEM_TOKEN). Sem o token, tudo devolve "não configurado".

const VERSION = process.env.META_GRAPH_VERSION || "v27.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;

export type IgAccount = { id: string; username: string; name?: string; picture?: string };
export type IgPost = {
  id: string;
  type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | string;
  product?: string; // REELS, FEED…
  caption: string | null;
  image: string | null; // capa (vídeo) ou a própria imagem
  permalink: string;
  timestamp: string;
};

export const token = () => process.env.META_SYSTEM_TOKEN || "";

async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams({ ...params, access_token: token() });
  const r = await fetch(`${GRAPH}/${path}?${qs}`, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message || `graph ${r.status}`);
  return j as T;
}

const clean = (h: string) => h.trim().replace(/^@/, "").toLowerCase();

type Acc = { id: string; username: string; name?: string; profile_picture_url?: string };
const toAcc = (a: Acc): IgAccount => ({ id: a.id, username: a.username, name: a.name, picture: a.profile_picture_url });

// Contas do Instagram que o token enxerga. Cache curto em memória.
// 1) Login unificado: contas atribuídas direto ao token (não exige Página do Facebook).
// 2) Modelo antigo: contas ligadas a Páginas que o token administra.
let cache: { at: number; list: IgAccount[] } | null = null;
export async function accounts(): Promise<IgAccount[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.list;
  const list: IgAccount[] = [];
  const errors: string[] = [];

  try {
    let after = "";
    for (let i = 0; i < 10; i++) {
      const j = await get<{ data: Acc[]; paging?: { cursors?: { after?: string }; next?: string } }>(
        "me/assigned_instagram_accounts",
        { fields: "id,username,name,profile_picture_url", limit: "100", ...(after ? { after } : {}) }
      );
      for (const a of j.data || []) if (a.username && !list.some((x) => x.id === a.id)) list.push(toAcc(a));
      after = j.paging?.next ? j.paging.cursors?.after || "" : "";
      if (!after) break;
    }
  } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }

  try { await viaPages(list); } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }

  if (!list.length && errors.length) throw new Error(`Meta: ${errors.join(" | ")}`);
  cache = { at: Date.now(), list };
  return list;
}

async function viaPages(list: IgAccount[]) {
  let after = "";
  for (let i = 0; i < 10; i++) {
    const j = await get<{ data: { instagram_business_account?: { id: string; username: string; name?: string; profile_picture_url?: string } }[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      "me/accounts",
      { fields: "instagram_business_account{id,username,name,profile_picture_url}", limit: "100", ...(after ? { after } : {}) }
    );
    for (const p of j.data || []) {
      const ig = p.instagram_business_account;
      if (ig && !list.some((a) => a.id === ig.id)) list.push({ id: ig.id, username: ig.username, name: ig.name, picture: ig.profile_picture_url });
    }
    after = j.paging?.next ? j.paging.cursors?.after || "" : "";
    if (!after) break;
  }
}

const FIELDS = "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp";
// A descoberta de negócios não devolve a capa dos vídeos (thumbnail_url).
const DISCOVERY_FIELDS = "id,caption,media_type,media_product_type,media_url,permalink,timestamp";
type Raw ={ id: string; caption?: string; media_type: string; media_product_type?: string; media_url?: string; thumbnail_url?: string; permalink: string; timestamp: string };
const toPost = (m: Raw): IgPost => ({
  id: m.id,
  type: m.media_type,
  product: m.media_product_type,
  caption: m.caption ?? null,
  image: m.media_type === "VIDEO" ? m.thumbnail_url || null : m.media_url || null,
  permalink: m.permalink,
  timestamp: m.timestamp,
});

// Últimos posts de um @. Se a conta estiver no BM, lê direto; senão, usa a descoberta de negócios
// (funciona para qualquer conta comercial ou de criador pública, a partir de uma conta nossa).
export async function latest(handle: string, n = 3): Promise<{ account: IgAccount | null; posts: IgPost[]; via: "bm" | "discovery" }> {
  const h = clean(handle);
  const list = await accounts();
  const own = list.find((a) => a.username.toLowerCase() === h);
  if (own) {
    const j = await get<{ data: Raw[] }>(`${own.id}/media`, { fields: FIELDS, limit: String(n) });
    return { account: own, posts: (j.data || []).map(toPost), via: "bm" };
  }
  if (!list.length) throw new Error("O token não enxerga nenhuma conta do Instagram.");
  const j = await get<{ business_discovery: { id: string; username: string; name?: string; profile_picture_url?: string; media?: { data: Raw[] } } }>(
    list[0].id,
    { fields: `business_discovery.username(${h}){id,username,name,profile_picture_url,media.limit(${n}){${DISCOVERY_FIELDS}}}` }
  );
  const b = j.business_discovery;
  return { account: { id: b.id, username: b.username, name: b.name, picture: b.profile_picture_url }, posts: (b.media?.data || []).map(toPost), via: "discovery" };
}
