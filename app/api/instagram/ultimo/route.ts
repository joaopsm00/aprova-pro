import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { latest, token } from "@/lib/instagram";
import { saveAvatar } from "@/lib/avatar";
import { getConn, loginReady } from "@/lib/connections";

// Últimos posts reais de um cliente no Instagram. Só para quem é da equipe (members).
// GET /api/instagram/ultimo?client=<id>   com  Authorization: Bearer <access token do Supabase>

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

export async function GET(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const clientId = req.nextUrl.searchParams.get("client") || "";
  if (!jwt) return NextResponse.json({ error: "sem login" }, { status: 401 });

  // Cliente Supabase agindo como o usuário logado: o RLS decide o que ele pode ler.
  const db = createClient(URL, KEY, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "sessão inválida" }, { status: 401 });
  const { data: m } = await db.from("members").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!m) return NextResponse.json({ error: "sem acesso" }, { status: 403 });

  const { data: c } = await db.from("clients").select("handle,avatar_url").eq("id", clientId).maybeSingle();
  if (!c) return NextResponse.json({ error: "cliente não encontrado" }, { status: 404 });

  const conn = await getConn(clientId);
  const ready = loginReady();
  if (!token() && !conn) return NextResponse.json({ configured: ready, loginReady: ready, account: null, posts: [] });
  if (!c.handle && !conn) return NextResponse.json({ configured: true, loginReady: ready, account: null, posts: [], error: "Cliente sem @ cadastrado." });

  try {
    const r = await latest(c.handle || "", 3, conn);
    // Conectado e o cliente ainda não tem foto: copia a do Instagram.
    if (r.via !== "discovery" && !c.avatar_url && r.account?.picture) await saveAvatar(clientId, r.account.picture).catch(() => null);
    return NextResponse.json({ configured: true, loginReady: ready, ...r });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "erro";
    return NextResponse.json({ configured: true, loginReady: ready, account: null, posts: [], error: msg, via: conn ? "cliente" : undefined });
  }
}
