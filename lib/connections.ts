import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { envBmToken, findInBm, type Conn } from "./instagram";

// Conexões de Instagram feitas pelo próprio cliente (login unificado). Só servidor:
// o token fica em instagram_tokens, que só a chave secreta do Supabase lê.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";

export function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada.");
  return createClient(URL, key, { auth: { persistSession: false } });
}

/** Token do portfólio Meta (BM) da agência. O BM da Vercel (META_SYSTEM_TOKEN) só vale para a agência 1. */
export async function bmToken(agencyId: number | null | undefined): Promise<string> {
  if (!agencyId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return "";
  const { data } = await serviceDb().from("agency_meta").select("token").eq("agency_id", agencyId).maybeSingle();
  if (data?.token) return data.token;
  return agencyId === 1 ? envBmToken() : "";
}

export type Resolved = { conn: Conn | null; reason: string | null };

/**
 * Qual Instagram e qual token usar para um cliente:
 * 1) conexão feita pelo próprio cliente (link de conexão);
 * 2) conta no portfólio Meta da agência dona do cliente (nunca o de outra agência).
 */
export async function resolveConn(clientId: string): Promise<Resolved> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !clientId) return { conn: null, reason: "Servidor sem acesso ao banco." };
  const db = serviceDb();
  const { data: c } = await db.from("clients").select("handle,agency_id").eq("id", clientId).maybeSingle();
  if (!c) return { conn: null, reason: "Cliente não encontrado." };

  const { data } = await db
    .from("instagram_connections")
    .select("ig_user_id,username,instagram_tokens(token)")
    .eq("client_id", clientId)
    .order("connected_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const tk = (data?.instagram_tokens as unknown as { token: string } | { token: string }[] | null);
  const own = Array.isArray(tk) ? tk[0]?.token : tk?.token;
  if (data && own) return { conn: { igId: data.ig_user_id, username: data.username, token: own, via: "cliente" }, reason: null };

  const bm = await bmToken(c.agency_id);
  if (!bm) return { conn: null, reason: "Instagram não conectado: conecte pelo link do cliente ou conecte o portfólio Meta da agência (Equipe)." };
  const h = (c.handle || "").trim().replace(/^@/, "");
  if (!h) return { conn: null, reason: "Cliente sem @ cadastrado." };
  try {
    const acc = await findInBm(bm, h);
    if (!acc) return { conn: null, reason: `@${h} não está no portfólio Meta da agência. Adicione a conta do Instagram no portfólio e atribua ao usuário do sistema, ou use o link de conexão do cliente.` };
    return { conn: { igId: acc.id, username: acc.username, token: bm, via: "bm" }, reason: null };
  } catch (e) {
    return { conn: null, reason: e instanceof Error ? e.message : "Erro ao ler o portfólio Meta." };
  }
}

/** Atalho: só a conexão (ou null). */
export async function getConn(clientId: string): Promise<Conn | null> {
  return (await resolveConn(clientId)).conn;
}

export const loginReady = () => !!(process.env.META_LOGIN_CONFIG_ID && process.env.META_APP_SECRET);

// "state" do login: amarra o retorno da Meta ao link do cliente, assinado para não ser forjado.
const key = () => process.env.META_APP_SECRET || "";
export function signState(connectToken: string) {
  const ts = Date.now().toString(36);
  const mac = createHmac("sha256", key()).update(`${connectToken}.${ts}`).digest("base64url");
  return `${connectToken}.${ts}.${mac}`;
}
export function verifyState(state: string): string | null {
  const [t, ts, mac] = state.split(".");
  if (!t || !ts || !mac || !key()) return null;
  if (Date.now() - parseInt(ts, 36) > 30 * 60_000) return null; // 30 min para concluir
  const good = createHmac("sha256", key()).update(`${t}.${ts}`).digest("base64url");
  const a = Buffer.from(mac), b = Buffer.from(good);
  return a.length === b.length && timingSafeEqual(a, b) ? t : null;
}

export function redirectUri(origin: string) {
  return process.env.META_REDIRECT_URI || `${origin}/api/instagram/callback`;
}
