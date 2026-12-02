import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { engagement, token } from "@/lib/instagram";
import { getConn } from "@/lib/connections";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

// Resumo de engajamento recente de um cliente no Instagram. Só para a equipe.
export async function GET(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const clientId = req.nextUrl.searchParams.get("client") || "";
  if (!jwt) return NextResponse.json({ error: "sem login" }, { status: 401 });

  const db = createClient(URL, KEY, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "sessão inválida" }, { status: 401 });
  const { data: m } = await db.from("members").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!m) return NextResponse.json({ error: "sem acesso" }, { status: 403 });

  const { data: c } = await db.from("clients").select("handle").eq("id", clientId).maybeSingle();
  if (!c) return NextResponse.json({ error: "cliente não encontrado" }, { status: 404 });

  const conn = await getConn(clientId);
  if (!token() && !conn) return NextResponse.json({ configured: false });
  if (!c.handle && !conn) return NextResponse.json({ configured: true, error: "Cliente sem @ cadastrado." });

  const rawDays = Number(req.nextUrl.searchParams.get("days") || "30");
  const days = [7, 30, 90].includes(rawDays) ? rawDays : 30;

  try {
    const data = await engagement(c.handle || "", days, conn);
    return NextResponse.json({ configured: true, ...data });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro ao ler engajamento.";
    return NextResponse.json({ configured: true, error: msg });
  }
}
