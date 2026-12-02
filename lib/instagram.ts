// Instagram pela Graph API da Meta. Dois jeitos de acessar uma conta:
// 1) token do usuário do sistema do BM 01 (META_SYSTEM_TOKEN), para contas atribuídas a ele;
// 2) conexão por cliente (token guardado no banco): login unificado da Meta (Facebook)
//    ou login do Instagram (usuário e senha do Instagram, sem BM nem Página).
// Só roda no servidor.

const VERSION = process.env.META_GRAPH_VERSION || "v27.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;
// Token do login do Instagram (Business Login) começa com "IG" e fala com graph.instagram.com.
const IG_GRAPH = `https://graph.instagram.com/${VERSION}`;
export const isIgToken = (tk: string) => tk.startsWith("IG");
const host = (tk: string) => (isIgToken(tk) ? IG_GRAPH : GRAPH);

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

/** Conta conectada pelo próprio cliente (login unificado): id da conta + token dela. */
export type Conn = { igId: string; username: string; token: string };

async function get<T>(path: string, params: Record<string, string> = {}, tk: string = token()): Promise<T> {
  const qs = new URLSearchParams({ ...params, access_token: tk });
  const r = await fetch(`${host(tk)}/${path}?${qs}`, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message || `graph ${r.status}`);
  return j as T;
}

async function post<T>(path: string, params: Record<string, string> = {}, tk: string = token()): Promise<T> {
  const body = new URLSearchParams({ ...params, access_token: tk });
  const r = await fetch(`${host(tk)}/${path}`, {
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
export async function latest(handle: string, n = 3, conn?: Conn | null): Promise<{ account: IgAccount | null; posts: IgPost[]; via: "bm" | "cliente" | "discovery" }> {
  if (conn) {
    const a = await get<Acc>(conn.igId, { fields: "id,username,name,profile_picture_url" }, conn.token);
    const j = await get<{ data: Raw[] }>(`${conn.igId}/media`, { fields: FIELDS, limit: String(n) }, conn.token);
    return { account: toAcc(a), posts: (j.data || []).map(toPost), via: "cliente" };
  }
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

export type IgEngagementPost = IgPost & {
  likes: number;
  comments: number;
  reach?: number;
  views?: number;
  saved?: number;
  shares?: number;
};

export type IgEngagement = {
  account: IgAccount & { followers: number; mediaCount: number };
  posts: IgEngagementPost[];
  days: number;
  followerGain: number | null;
  followerWindowDays: number;
  hasInsights: boolean;
  via: "bm" | "cliente";
};

type RawEng = Raw & { like_count?: number; comments_count?: number };
type AccEng = Acc & { followers_count?: number; media_count?: number };
type InsightRow = { name: string; values?: { value?: number }[] };

async function mediaInsights(mediaId: string, tk: string): Promise<{ ok: true; metrics: Record<string, number> } | { ok: false; denied: boolean }> {
  for (const metric of ["reach,saved,shares,views", "reach,saved,shares"]) {
    try {
      const res = await get<{ data?: InsightRow[] }>(`${mediaId}/insights`, { metric }, tk);
      const metrics: Record<string, number> = {};
      for (const row of res.data || []) {
        const v = row.values?.[0]?.value;
        if (typeof v === "number") metrics[row.name] = v;
      }
      return { ok: true, metrics };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (/\(#10\)|#200|permission|instagram_manage_insights/i.test(msg)) return { ok: false, denied: true };
    }
  }
  return { ok: false, denied: false };
}

async function followerInsights(igId: string, tk: string, days: number): Promise<{ gain: number | null; windowDays: number }> {
  // Meta retém no máximo 30 dias diários em follower_count (contas com 100+ seguidores).
  const until = Math.floor(Date.now() / 1000);
  const tries = days >= 30 ? [30, 29] : [days];
  for (const windowDays of tries) {
    const since = until - windowDays * 86400;
    try {
      const res = await get<{ data?: InsightRow[] }>(
        `${igId}/insights`,
        { metric: "follower_count", period: "day", since: String(since), until: String(until) },
        tk
      );
      const vals = res.data?.[0]?.values;
      if (!vals?.length) return { gain: null, windowDays };
      const gain = vals.reduce((s, v) => s + (typeof v.value === "number" ? v.value : 0), 0);
      return { gain, windowDays };
    } catch {
      continue;
    }
  }
  return { gain: null, windowDays: Math.min(days, 30) };
}

/** Resumo de engajamento da conta no período (curtidas, comentários, seguidores e insights). */
export async function engagement(handle: string, days = 30, conn?: Conn | null): Promise<IgEngagement> {
  let igId = "";
  let tk = token();
  let via: "bm" | "cliente" = "bm";

  if (conn) {
    igId = conn.igId;
    tk = conn.token;
    via = "cliente";
  } else {
    const h = clean(handle);
    if (!h) throw new Error("Cliente sem @ cadastrado.");
    const list = await accounts();
    const own = list.find((a) => a.username.toLowerCase() === h);
    if (!own) throw new Error(`@${h} ainda não está conectado ao BM 01 ou pelo link do cliente.`);
    igId = own.id;
  }

  const cutoff = Date.now() - days * 86400_000;
  const acc = await get<AccEng>(igId, { fields: "id,username,name,profile_picture_url,followers_count,media_count" }, tk);

  const raw: RawEng[] = [];
  let after = "";
  for (let i = 0; i < 5; i++) {
    const media = await get<{ data: RawEng[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      `${igId}/media`,
      { fields: `${FIELDS},like_count,comments_count`, limit: "50", ...(after ? { after } : {}) },
      tk
    );
    const items = media.data || [];
    raw.push(...items);
    const oldest = items[items.length - 1]?.timestamp ? new Date(items[items.length - 1].timestamp).getTime() : 0;
    after = media.paging?.next && oldest >= cutoff ? media.paging.cursors?.after || "" : "";
    if (!after) break;
  }

  const posts: IgEngagementPost[] = raw
    .filter((m) => new Date(m.timestamp).getTime() >= cutoff)
    .map((m) => ({
      ...toPost(m),
      likes: m.like_count ?? 0,
      comments: m.comments_count ?? 0,
    }));

  const [fol, first] = await Promise.all([
    followerInsights(igId, tk, days),
    posts.length ? mediaInsights(posts[0].id, tk) : Promise.resolve({ ok: false as const, denied: false }),
  ]);

  let hasInsights = false;
  if (posts.length && (first.ok || !first.denied)) {
    hasInsights = first.ok;
    if (first.ok) Object.assign(posts[0], first.metrics);
    const rest = await Promise.all(posts.slice(1).map((p) => mediaInsights(p.id, tk)));
    rest.forEach((r, idx) => {
      if (r.ok) {
        hasInsights = true;
        Object.assign(posts[idx + 1], r.metrics);
      }
    });
  }

  return {
    account: {
      ...toAcc(acc),
      followers: acc.followers_count ?? 0,
      mediaCount: acc.media_count ?? 0,
    },
    posts,
    days,
    followerGain: fol.gain,
    followerWindowDays: fol.windowDays,
    hasInsights,
    via,
  };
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

async function publishContainer(igId: string, creationId: string, tk: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await post<{ id: string }>(`${igId}/media_publish`, { creation_id: creationId }, tk);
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

// Estado de uma publicação em andamento (coluna posts.ig_publish_state).
// A Meta processa a mídia em segundo plano; em vez de esperar parado, guardamos onde parou
// e cada chamada (botão ou agendador) avança um passo curto.
export type PublishState = {
  ig: string;                    // id da conta do Instagram
  username: string;
  stage: "children" | "container";
  children?: string[];           // carrossel: itens criados, aguardando processamento
  container?: string;            // contêiner final, aguardando processamento
  startedAt: string;
};

export type PublishStep =
  | { done: true; id: string; username: string }
  | { done: false; state: PublishState };

const MAX_MINUTES = 30;

async function findAccount(handle: string): Promise<IgAccount> {
  const h = clean(handle);
  if (!h) throw new Error("Cliente sem @ cadastrado.");
  let own = (await accounts()).find((a) => a.username.toLowerCase() === h);
  if (!own) own = (await accounts(true)).find((a) => a.username.toLowerCase() === h);
  if (!own) throw new Error(`@${h} não está conectado ao BM 01 (ou sem permissão no token).`);
  return own;
}

async function containerStatus(id: string, tk: string): Promise<"ready" | "waiting"> {
  const st = await get<{ status_code?: string; status?: string }>(id, { fields: "status_code,status" }, tk);
  if (st.status_code === "FINISHED" || st.status_code === "PUBLISHED") return "ready";
  if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
    throw new Error(`Meta rejeitou a mídia (${st.status_code}${st.status ? `: ${st.status}` : ""}).`);
  }
  return "waiting";
}

/** Passo 1: envia a mídia para a Meta e devolve o estado. Não espera o processamento. */
async function startPublish(handle: string, p: PublishablePost, conn: Conn | null, tk: string): Promise<PublishState> {
  if (!tk) throw new Error("Instagram não conectado (sem token).");
  const own = conn ? { id: conn.igId, username: conn.username } : await findAccount(handle);
  const caption = p.caption?.trim() || "";
  const cap: Record<string, string> = caption ? { caption } : {};
  const base = { ig: own.id, username: own.username, startedAt: new Date().toISOString() };

  if (p.kind === "reels") {
    if (!p.video_id) throw new Error("Reels sem vídeo vinculado.");
    const videoUrl = await resolveDriveVideo(p.video_id);
    const coverUrl = p.cover_id ? await resolveDriveImage(p.cover_id) : null;
    const params: Record<string, string> = { media_type: "REELS", video_url: videoUrl, share_to_feed: "true", ...cap };
    if (coverUrl) params.cover_url = coverUrl;
    const c = await post<{ id: string }>(`${own.id}/media`, params, tk);
    return { ...base, stage: "container", container: c.id };
  }

  const images = (p.media || []).filter((m) => m?.id);
  if (!images.length) throw new Error(p.kind === "carrossel" ? "Carrossel sem imagens vinculadas." : "Estático sem arte vinculada.");

  if (p.kind === "carrossel" && images.length > 1) {
    const children: string[] = [];
    for (const item of images.slice(0, 10)) {
      const imageUrl = await resolveDriveImage(item.id);
      const child = await post<{ id: string }>(`${own.id}/media`, { image_url: imageUrl, is_carousel_item: "true" }, tk);
      children.push(child.id);
    }
    return { ...base, stage: "children", children };
  }

  const imageUrl = await resolveDriveImage(images[0].id);
  const c = await post<{ id: string }>(`${own.id}/media`, { image_url: imageUrl, ...cap }, tk);
  return { ...base, stage: "container", container: c.id };
}

/** Passo seguinte: confere o processamento e, quando pronto, monta o carrossel ou publica. */
async function advancePublish(s: PublishState, p: PublishablePost, tk: string): Promise<PublishStep> {
  if (Date.now() - new Date(s.startedAt).getTime() > MAX_MINUTES * 60_000) {
    throw new Error(`A Meta não terminou de processar a mídia em ${MAX_MINUTES} minutos. Tente publicar de novo.`);
  }
  if (s.stage === "children") {
    for (const id of s.children || []) if ((await containerStatus(id, tk)) === "waiting") return { done: false, state: s };
    const caption = p.caption?.trim() || "";
    const parent = await post<{ id: string }>(`${s.ig}/media`, {
      media_type: "CAROUSEL",
      children: (s.children || []).join(","),
      ...(caption ? { caption } : {}),
    }, tk);
    return { done: false, state: { ...s, stage: "container", container: parent.id } };
  }
  if (!s.container) throw new Error("Publicação sem contêiner. Tente de novo.");
  if ((await containerStatus(s.container, tk)) === "waiting") return { done: false, state: s };
  const id = await publishContainer(s.ig, s.container, tk);
  return { done: true, id, username: s.username };
}

/**
 * Avança a publicação de um post o quanto der dentro de `budgetMs`.
 * Sem estado, começa do zero. Se o tempo acabar, devolve o estado para continuar depois.
 */
export async function publishStep(handle: string, p: PublishablePost, state: PublishState | null, budgetMs = 8000, conn: Conn | null = null): Promise<PublishStep> {
  const t0 = Date.now();
  // Conta conectada pelo cliente usa o token dela; senão, o token do BM.
  const tk = conn ? conn.token : token();
  if (state && conn && state.ig !== conn.igId) state = null; // conexão mudou no meio: recomeça
  let s = state ?? (await startPublish(handle, p, conn, tk));
  for (;;) {
    const r = await advancePublish(s, p, tk);
    if (r.done) return r;
    s = r.state;
    if (Date.now() - t0 + 2000 > budgetMs) return { done: false, state: s };
    await sleep(2000);
  }
}

/** Perfil (nome e foto) de um @ que o token enxerga pelo BM. Sem acesso, devolve null. */
export async function profile(handle: string, conn?: Conn | null): Promise<IgAccount | null> {
  if (conn) return toAcc(await get<Acc>(conn.igId, { fields: "id,username,name,profile_picture_url" }, conn.token));
  const h = clean(handle);
  if (!h || !token()) return null;
  return (await accounts()).find((a) => a.username.toLowerCase() === h)
    ?? (await accounts(true)).find((a) => a.username.toLowerCase() === h)
    ?? null;
}

/* ---------- Login unificado (o cliente conecta a própria conta) ---------- */

export const META_APP_ID = process.env.META_APP_ID || "3463889443918807";

/** Troca o code do login da Meta pelo token (usuário do sistema de integração do cliente). */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ token: string; expiresAt: string | null }> {
  const secret = process.env.META_APP_SECRET;
  if (!secret) throw new Error("META_APP_SECRET não configurado.");
  const qs = new URLSearchParams({ client_id: META_APP_ID, client_secret: secret, redirect_uri: redirectUri, code });
  const r = await fetch(`${GRAPH}/oauth/access_token?${qs}`, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error?.message || "A Meta não devolveu o acesso.");
  const expiresAt = j.expires_in ? new Date(Date.now() + Number(j.expires_in) * 1000).toISOString() : null;
  return { token: j.access_token, expiresAt };
}

/** Contas do Instagram que o cliente compartilhou no login. */
export async function sharedAccounts(tk: string): Promise<IgAccount[]> {
  const j = await get<{ data: Acc[] }>("me/assigned_instagram_accounts", { fields: "id,username,name,profile_picture_url", limit: "100" }, tk);
  return (j.data || []).filter((a) => a.username).map(toAcc);
}


/* ---------- Login do Instagram (Business Login for Instagram) ---------- */
// O usuário entra com o login e a senha do próprio Instagram. Não precisa de BM nem de Página.
// Em Acesso Padrão, só funciona para contas adicionadas como "Testador do Instagram" no app.

export const IG_APP_ID = () => process.env.INSTAGRAM_APP_ID || "";
const IG_SECRET = () => process.env.INSTAGRAM_APP_SECRET || "";
export const IG_SCOPES = "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights";

/** Troca o code do login do Instagram por um token longo (60 dias). */
export async function igExchangeCode(code: string, redirectUri: string): Promise<{ token: string; expiresAt: string | null }> {
  if (!IG_APP_ID() || !IG_SECRET()) throw new Error("INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET não configurados.");
  const body = new URLSearchParams({
    client_id: IG_APP_ID(),
    client_secret: IG_SECRET(),
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code: code.replace(/#_$/, ""),
  });
  const r = await fetch("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  const short: string | undefined = j.access_token || j.data?.[0]?.access_token;
  if (!r.ok || !short) throw new Error(j.error_message || j.error?.message || "O Instagram não devolveu o acesso.");

  const qs = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: IG_SECRET(), access_token: short });
  const r2 = await fetch(`https://graph.instagram.com/access_token?${qs}`, { cache: "no-store" });
  const j2 = await r2.json().catch(() => ({}));
  if (!r2.ok || !j2.access_token) throw new Error(j2.error?.message || "Não consegui gerar o acesso de 60 dias.");
  return { token: j2.access_token, expiresAt: j2.expires_in ? new Date(Date.now() + Number(j2.expires_in) * 1000).toISOString() : null };
}

/** Renova um token longo do Instagram por mais 60 dias (precisa ter mais de 24 h e estar válido). */
export async function igRefresh(tk: string): Promise<{ token: string; expiresAt: string | null }> {
  const qs = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: tk });
  const r = await fetch(`https://graph.instagram.com/refresh_access_token?${qs}`, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error?.message || "Não consegui renovar o acesso do Instagram.");
  return { token: j.access_token, expiresAt: j.expires_in ? new Date(Date.now() + Number(j.expires_in) * 1000).toISOString() : null };
}

/** Conta do Instagram dona do token (login do Instagram). */
export async function igMe(tk: string): Promise<IgAccount & { accountType?: string }> {
  const j = await get<{ id: string; user_id?: string; username: string; name?: string; profile_picture_url?: string; account_type?: string }>(
    "me", { fields: "user_id,username,name,profile_picture_url,account_type" }, tk
  );
  return { id: j.user_id || j.id, username: j.username, name: j.name, picture: j.profile_picture_url, accountType: j.account_type };
}
