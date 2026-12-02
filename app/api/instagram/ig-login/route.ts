import { NextRequest, NextResponse } from "next/server";
import { igLoginReady, igRedirectUri, serviceDb, signState } from "@/lib/connections";
import { IG_APP_ID, IG_SCOPES } from "@/lib/instagram";

// Começa o login do Instagram (usuário e senha do Instagram) para o cliente do link /conectar/<token>.
export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t") || "";
  const back = (q: string) => NextResponse.redirect(new URL(`/conectar/${encodeURIComponent(t)}?${q}`, req.nextUrl.origin));
  if (!/^[0-9a-f-]{36}$/i.test(t)) return NextResponse.json({ error: "link inválido" }, { status: 400 });
  if (!igLoginReady()) return back("erro=" + encodeURIComponent("A conexão pelo Instagram ainda não está liberada. Avise a agência."));

  const { data: c } = await serviceDb().from("clients").select("id").eq("connect_token", t).maybeSingle();
  if (!c) return back("erro=" + encodeURIComponent("Este link não vale mais. Peça um novo para a agência."));

  const qs = new URLSearchParams({
    client_id: IG_APP_ID(),
    redirect_uri: igRedirectUri(req.nextUrl.origin),
    response_type: "code",
    scope: IG_SCOPES,
    state: signState(t),
    // Sempre pede login: a equipe conecta várias contas no mesmo navegador.
    force_reauth: "true",
  });
  return NextResponse.redirect(`https://www.instagram.com/oauth/authorize?${qs}`);
}
