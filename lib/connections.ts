import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Conn } from "./instagram";

// Conexões de Instagram feitas pelo próprio cliente (login unificado). Só servidor:
// o token fica em instagram_tokens, que só a chave secreta do Supabase lê.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";

export function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada.");
  return createClient(URL, key, { auth: { persistSession: false } });
}

/** Conexão mais recente do cliente, com token. Sem conexão (ou sem chave), null. */
export async function getConn(clientId: string): Promise<Conn | null> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !clientId) return null;
  const db = serviceDb();
  const { data } = await db
    .from("instagram_connections")
    .select("ig_user_id,username,instagram_tokens(token)")
    .eq("client_id", clientId)
    .order("connected_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const tk = (data?.instagram_tokens as unknown as { token: string } | { token: string }[] | null);
  const token = Array.isArray(tk) ? tk[0]?.token : tk?.token;
  if (!data || !token) return null;
  return { igId: data.ig_user_id, username: data.username, token };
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
