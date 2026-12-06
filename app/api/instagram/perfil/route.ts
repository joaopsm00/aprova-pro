import { NextRequest, NextResponse } from "next/server";
import { findInBm, profile } from "@/lib/instagram";
import { saveAvatar } from "@/lib/avatar";
import { bmToken, resolveConn } from "@/lib/connections";
import { requireMember } from "@/lib/auth";

// Nome e foto do perfil de um @. Só para a equipe.
// GET /api/instagram/perfil?handle=<@>                → procura no portfólio Meta da agência de quem chama
// GET /api/instagram/perfil?handle=<@>&client=<id>    → usa o Instagram resolvido do cliente e salva a foto nele
export async function GET(req: NextRequest) {
  const auth = await requireMember(req);
  if (auth instanceof NextResponse) return auth;
  const { db, agencyId } = auth;

  const handle = req.nextUrl.searchParams.get("handle") || "";
  const clientId = req.nextUrl.searchParams.get("client") || "";

  try {
    if (clientId) {
      // confere com o login do usuário (RLS) que o cliente é da agência dele antes de usar o token
      const { data: c } = await db.from("clients").select("id").eq("id", clientId).maybeSingle();
      if (!c) return NextResponse.json({ error: "cliente não encontrado" }, { status: 404 });
      const { conn } = await resolveConn(clientId);
      if (!conn) return NextResponse.json({ configured: true, found: false });
      const p = await profile(conn);
      const avatar_url = p.picture ? await saveAvatar(clientId, p.picture) : null;
      return NextResponse.json({ configured: true, found: true, username: p.username, name: p.name || null, picture: p.picture || null, avatar_url });
    }
    const tk = await bmToken(agencyId);
    if (!tk) return NextResponse.json({ configured: false, found: false });
    const p = await findInBm(tk, handle);
    if (!p) return NextResponse.json({ configured: true, found: false });
    return NextResponse.json({ configured: true, found: true, username: p.username, name: p.name || null, picture: p.picture || null, avatar_url: null });
  } catch {
    return NextResponse.json({ configured: true, found: false });
  }
}
