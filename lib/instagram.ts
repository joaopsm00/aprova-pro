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

async function post<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const body = new URLSearchParams({ ...params, access_token: token() });
  const r = await fetch(`${GRAPH}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });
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
export async function accounts(refresh = false): Promise<IgAccount[]> {
  if (!refresh && cache && Date.now() - cache.at < 10 * 60_000) return cache.list;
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
  const outside = `@${h} ainda não está no BM 01. Adicione o Instagram em Configurações do negócio → Contas do Instagram e atribua ao usuário do sistema.`;
  if (!list.length) throw new Error("O token não enxerga nenhuma conta do Instagram.");
  let j: { business_discovery: { id: string; username: string; name?: string; profile_picture_url?: string; media?: { data: Raw[] } } };
  try {
    j = await get(
      list[0].id,
      { fields: `business_discovery.username(${h}){id,username,name,profile_picture_url,media.limit(${n}){${DISCOVERY_FIELDS}}}` }
    );
  } catch (e) {
    // Em Acesso Padrão a descoberta de negócios responde (#10). Nesse caso, a saída é pôr a conta no BM.
    const msg = e instanceof Error ? e.message : "";
    if (/\(#10\)|does not have permission/i.test(msg)) throw new Error(outside);
    throw e;
  }
  const b = j.business_discovery;
  return { account: { id: b.id, username: b.username, name: b.name, picture: b.profile_picture_url }, posts: (b.media?.data || []).map(toPost), via: "discovery" };
}

/* ---------- Publicação pela Graph API ---------- */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function probeMedia(url: string): Promise<{ ok: boolean; type: string; finalUrl: string; text?: string }> {
  const r = await fetch(url, { headers: { Range: "bytes=0-0" }, redirect: "follow", cache: "no-store" });
  const type = (r.headers.get("content-type") || "").toLowerCase();
  if (!r.ok || type.includes("text/html")) {
    const text = type.includes("text/html") ? await r.text().catch(() => "") : undefined;
    return { ok: false, type, finalUrl: r.url, text };
  }
  return { ok: true, type, finalUrl: r.url };
}

async function resolveDriveImage(id: string): Promise<string> {
  // O endpoint thumbnail do Drive devolve imagem pública redimensionada sem tela de confirmação.
  const url = `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1440`;
  const p = await probeMedia(url);
  if (!p.ok || !p.type.startsWith("image/")) {
    throw new Error("Imagem do Drive inacessível. Confira se está compartilhada como 'Qualquer pessoa com o link'.");
  }
  if (isJpeg(p.type)) return url;

  // A Meta só aceita JPEG. O Drive redireciona para o servidor de imagens do Google,
  // que converte para JPEG quando o tamanho pedido termina em "-rj" (ex.: =w1440 → =w1440-rj).
  const jpg = toJpegUrl(p.finalUrl);
  if (jpg) {
    const p2 = await probeMedia(jpg);
    if (p2.ok && isJpeg(p2.type)) return jpg;
  }
  throw new Error(`A arte está em ${p.type.replace("image/", "").toUpperCase()} e o Instagram só aceita JPG. Exporte em JPG e troque no Drive.`);
}

const isJpeg = (type: string) => /image\/(jpe?g|pjpeg)/.test(type);

function toJpegUrl(u: string): string | null {
  try {
    const url = new URL(u);
    if (!url.hostname.endsWith("googleusercontent.com")) return null;
    const i = url.pathname.lastIndexOf("=");
    if (i === -1) { url.pathname += "=w1440-rj"; return url.toString(); }
    const opts = url.pathname.slice(i + 1).split("-").filter((o) => !/^r[jpw]$/.test(o));
    url.pathname = `${url.pathname.slice(0, i + 1)}${[...opts, "rj"].join("-")}`;
    return url.toString();
  } catch { return null; }
}

async function resolveDriveVideo(id: string): Promise<string> {
  const key = process.env.GOOGLE_API_KEY;
  if (key) {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&key=${encodeURIComponent(key)}`;
    const p = await probeMedia(url);
    if (p.ok) return url;
  }
  const url = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  const p = await probeMedia(url);
  if (p.ok) return url;
  if (p.text) {
    const confirm = /name="confirm"\s+value="([^"]+)"/.exec(p.text)?.[1] || /confirm=([^&"']+)/.exec(p.text)?.[1];
    const uuid = /name="uuid"\s+value="([^"]+)"/.exec(p.text)?.[1];
    if (confirm) {
      const qs = new URLSearchParams({ id, export: "download", confirm, ...(uuid ? { uuid } : {}) });
      const direct = `https://drive.usercontent.google.com/download?${qs}`;
      const p2 = await probeMedia(direct);
      if (p2.ok) return direct;
    }
  }
  throw new Error("Vídeo do Drive inacessível para download direto. Confira o compartilhamento ou configure GOOGLE_API_KEY.");
}

async function waitContainer(creationId: string, maxAttempts = 25, delayMs = 3000) {
  for (let i = 0; i < maxAttempts; i++) {
    const st = await get<{ status_code?: string; status?: string }>(creationId, { fields: "status_code,status" });
    if (st.status_code === "FINISHED" || st.status_code === "PUBLISHED") return;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
      throw new Error(`Meta rejeitou a mídia (${st.status_code}${st.status ? `: ${st.status}` : ""}).`);
    }
    await sleep(delayMs);
  }
  throw new Error("Tempo esgotado aguardando o processamento da mídia na Meta.");
}

async function publishContainer(igId: string, creationId: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await post<{ id: string }>(`${igId}/media_publish`, { creation_id: creationId });
      return res.id;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (attempt === 0 && /not available|not ready|try again/i.test(msg)) {
        await sleep(2500);
        continue;
      }
      throw e;
    }
  }
  throw new Error("Não foi possível concluir a publicação na Meta.");
}

export type PublishablePost = {
  kind: "reels" | "estatico" | "carrossel";
  caption: string | null;
  video_id: string | null;
  cover_id: string | null;
  media: { id: string; name: string }[];
};

/** Publica um post (estático, carrossel ou reels) direto na conta conectada ao BM 01. */
export async function publishPost(handle: string, p: PublishablePost): Promise<{ id: string; account: IgAccount }> {
  if (!token()) throw new Error("META_SYSTEM_TOKEN não configurado.");
  const h = clean(handle);
  if (!h) throw new Error("Cliente sem @ cadastrado.");

  let list = await accounts();
  let own = list.find((a) => a.username.toLowerCase() === h);
  if (!own) {
    list = await accounts(true);
    own = list.find((a) => a.username.toLowerCase() === h);
  }
  if (!own) {
    throw new Error(`@${h} não está conectado ao BM 01 (ou sem permissão no token).`);
  }

  const caption = p.caption?.trim() || "";
  const capParam: Record<string, string> = caption ? { caption } : {};

  if (p.kind === "reels") {
    if (!p.video_id) throw new Error("Reels sem vídeo vinculado.");
    const videoUrl = await resolveDriveVideo(p.video_id);
    const coverUrl = p.cover_id ? await resolveDriveImage(p.cover_id) : null;
    const params: Record<string, string> = { media_type: "REELS", video_url: videoUrl, share_to_feed: "true", ...capParam };
    if (coverUrl) params.cover_url = coverUrl;
    const c = await post<{ id: string }>(`${own.id}/media`, params);
    await waitContainer(c.id, 30, 3000);
    const id = await publishContainer(own.id, c.id);
    return { id, account: own };
  }

  if (p.kind === "carrossel") {
    if (!p.media?.length) throw new Error("Carrossel sem imagens vinculadas.");
    if (p.media.length === 1) return { id: await publishSingleImage(own.id, p.media[0].id, capParam), account: own };

    const slides = p.media.slice(0, 10);
    const childIds: string[] = [];
    for (const item of slides) {
      const imageUrl = await resolveDriveImage(item.id);
      const child = await post<{ id: string }>(`${own.id}/media`, { image_url: imageUrl, is_carousel_item: "true" });
      await waitContainer(child.id, 10, 1500);
      childIds.push(child.id);
    }
    const parent = await post<{ id: string }>(`${own.id}/media`, {
      media_type: "CAROUSEL",
      children: childIds.join(","),
      ...capParam,
    });
    await waitContainer(parent.id, 15, 2000);
    const id = await publishContainer(own.id, parent.id);
    return { id, account: own };
  }

  // estatico
  if (!p.media?.[0]?.id) throw new Error("Estático sem arte vinculada.");
  return { id: await publishSingleImage(own.id, p.media[0].id, capParam), account: own };
}

async function publishSingleImage(igId: string, driveId: string, capParam: Record<string, string>): Promise<string> {
  const imageUrl = await resolveDriveImage(driveId);
  const c = await post<{ id: string }>(`${igId}/media`, { image_url: imageUrl, ...capParam });
  await waitContainer(c.id, 10, 1500);
  return publishContainer(igId, c.id);
}
