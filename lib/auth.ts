import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Confere no servidor que quem chama a rota está logado e é da equipe (tabela members).
// Devolve um cliente do Supabase agindo como esse usuário: o RLS do banco continua valendo.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

export async function requireMember(req: NextRequest): Promise<{ db: SupabaseClient; userId: string; agencyId: number; role: string } | NextResponse> {
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!jwt) return NextResponse.json({ error: "Faça login de novo." }, { status: 401 });
  const db = createClient(URL, KEY, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "Sessão expirada. Faça login de novo." }, { status: 401 });
  const { data: m } = await db.from("members").select("user_id,agency_id,role").eq("user_id", u.user.id).maybeSingle();
  if (!m) return NextResponse.json({ error: "Sem acesso." }, { status: 403 });
  return { db, userId: u.user.id, agencyId: m.agency_id as number, role: m.role as string };
}
