import { NextRequest, NextResponse } from "next/server";
import { fbLoginReady, redirectUri, serviceDb, signState } from "@/lib/connections";
import { META_APP_ID } from "@/lib/instagram";

// Começa o login da Meta para o cliente do link /conectar/<token>.
const VERSION = process.env.META_GRAPH_VERSION || "v27.0";

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t") || "";
  const back = (q: string) => NextResponse.redirect(new URL(`/conectar/${encodeURIComponent(t)}?${q}`, req.nextUrl.origin));
  if (!/^[0-9a-f-]{36}$/i.test(t)) return NextResponse.json({ error: "link inválido" }, { status: 400 });
  if (!fbLoginReady()) return back("erro=" + encodeURIComponent("A conexão ainda não está liberada. Avise a agência."));

  const { data: c } = await serviceDb().from("clients").select("id").eq("connect_token", t).maybeSingle();
  if (!c) return back("erro=" + encodeURIComponent("Este link não vale mais. Peça um novo para a agência."));

  const qs = new URLSearchParams({
    client_id: META_APP_ID,
    config_id: process.env.META_LOGIN_CONFIG_ID!,
    redirect_uri: redirectUri(req.nextUrl.origin),
    response_type: "code",
    override_default_response_type: "true",
    state: signState(t),
  });
  return NextResponse.redirect(`https://www.facebook.com/${VERSION}/dialog/oauth?${qs}`);
}
