import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { profile, token } from "@/lib/instagram";
import { saveAvatar } from "@/lib/avatar";
import { getConn } from "@/lib/connections";

// Nome e foto do perfil de um @ conectado ao BM. Só para a equipe.
// GET /api/instagram/perfil?handle=<@>[&client=<id>]  (com client, também salva a foto no cliente)

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

export async function GET(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!jwt) return NextResponse.json({ error: "sem login" }, { status: 401 });
  const db = createClient(URL, KEY, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "sessão inválida" }, { status: 401 });
  const { data: m } = await db.from("members").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!m) return NextResponse.json({ error: "sem acesso" }, { status: 403 });

  const handle = req.nextUrl.searchParams.get("handle") || "";
  const clientId = req.nextUrl.searchParams.get("client") || "";
  // confere com o login do usuário (RLS) que o cliente existe e é acessível antes de usar o token dele
  if (clientId) {
    const { data: c } = await db.from("clients").select("id").eq("id", clientId).maybeSingle();
    if (!c) return NextResponse.json({ error: "cliente não encontrado" }, { status: 404 });
  }
  const conn = clientId ? await getConn(clientId) : null;
  if (!token() && !conn) return NextResponse.json({ configured: false, found: false });

  try {
    const p = await profile(handle, conn);
    if (!p) return NextResponse.json({ configured: true, found: false });
    let avatar_url: string | null = null;
    if (clientId && p.picture) avatar_url = await saveAvatar(clientId, p.picture);
    return NextResponse.json({ configured: true, found: true, username: p.username, name: p.name || null, picture: p.picture || null, avatar_url });
  } catch {
    return NextResponse.json({ configured: true, found: false });
  }
}
