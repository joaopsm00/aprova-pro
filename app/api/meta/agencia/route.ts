import { NextRequest, NextResponse } from "next/server";
import { requireMember } from "@/lib/auth";
import { bmToken, loginReady, redirectUri, serviceDb, signState } from "@/lib/connections";
import { accounts, META_APP_ID } from "@/lib/instagram";

// Portfólio Meta (BM) da agência de quem está logado.
// GET    → status e Instagrams que o portfólio enxerga (sem nunca devolver o token)
// POST   → (só dono) devolve o link do login da Meta para conectar o portfólio
// DELETE → (só dono) desconecta o portfólio
const VERSION = process.env.META_GRAPH_VERSION || "v27.0";

export async function GET(req: NextRequest) {
  const auth = await requireMember(req);
  if (auth instanceof NextResponse) return auth;
  const { data: m } = await serviceDb().from("agency_meta").select("business_name,expires_at,connected_at").eq("agency_id", auth.agencyId).maybeSingle();
  const tk = await bmToken(auth.agencyId);
  const source = m ? "portfolio" : tk ? "vercel" : null;
  let list: { username: string }[] = [];
  let error: string | null = null;
  if (tk) {
    try { list = (await accounts(tk, true)).map((a) => ({ username: a.username })); }
    catch (e) { error = e instanceof Error ? e.message : "Erro ao ler o portfólio."; }
  }
  return NextResponse.json({ source, connectedAt: m?.connected_at || null, expiresAt: m?.expires_at || null, accounts: list, error, loginReady: loginReady(), isOwner: auth.role === "owner" });
}

export async function POST(req: NextRequest) {
  const auth = await requireMember(req);
  if (auth instanceof NextResponse) return auth;
  if (auth.role !== "owner") return NextResponse.json({ error: "Só o dono da agência conecta o portfólio." }, { status: 403 });
  if (!loginReady()) return NextResponse.json({ error: "Login da Meta ainda não configurado no servidor." }, { status: 400 });
  const qs = new URLSearchParams({
    client_id: META_APP_ID,
    config_id: process.env.META_LOGIN_CONFIG_ID!,
    redirect_uri: redirectUri(req.nextUrl.origin),
    response_type: "code",
    override_default_response_type: "true",
    // "ag_<agência>_<usuário>": o retorno sabe que é o portfólio da agência, assinado para não ser forjado
    state: signState(`ag_${auth.agencyId}_${auth.userId}`),
  });
  return NextResponse.json({ url: `https://www.facebook.com/${VERSION}/dialog/oauth?${qs}` });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireMember(req);
  if (auth instanceof NextResponse) return auth;
  if (auth.role !== "owner") return NextResponse.json({ error: "Só o dono da agência desconecta o portfólio." }, { status: 403 });
  await serviceDb().from("agency_meta").delete().eq("agency_id", auth.agencyId);
  return NextResponse.json({ ok: true });
}
