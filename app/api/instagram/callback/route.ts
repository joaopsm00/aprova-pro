import { NextRequest, NextResponse } from "next/server";
import { redirectUri, serviceDb, verifyState } from "@/lib/connections";
import { exchangeCode, sharedAccounts } from "@/lib/instagram";
import { saveAvatar } from "@/lib/avatar";

// Volta do login da Meta: troca o code pelo token, guarda a conexão e devolve o cliente para /conectar.
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const t = verifyState(sp.get("state") || "");
  if (!t) return NextResponse.json({ error: "Sessão de conexão inválida ou expirada. Abra o link de novo." }, { status: 400 });
  const back = (q: string) => NextResponse.redirect(new URL(`/conectar/${t}?${q}`, req.nextUrl.origin));

  if (sp.get("error")) return back("erro=" + encodeURIComponent("A conexão foi cancelada. Quando quiser, é só tentar de novo."));
  const code = sp.get("code");
  if (!code) return back("erro=" + encodeURIComponent("A Meta não confirmou a conexão. Tente de novo."));

  try {
    const db = serviceDb();
    const { data: client } = await db.from("clients").select("id,handle,avatar_url").eq("connect_token", t).maybeSingle();
    if (!client) return back("erro=" + encodeURIComponent("Este link não vale mais."));

    const { token, expiresAt } = await exchangeCode(code, redirectUri(req.nextUrl.origin));
    const list = await sharedAccounts(token);
    if (!list.length) return back("erro=" + encodeURIComponent("Nenhum Instagram foi compartilhado. Tente de novo e marque a conta do Instagram."));

    // Prefere a conta com o @ cadastrado; senão, a primeira compartilhada.
    const h = (client.handle || "").toLowerCase();
    const acc = list.find((a) => a.username.toLowerCase() === h) || list[0];

    const { data: conn, error } = await db.from("instagram_connections")
      .upsert({ client_id: client.id, ig_user_id: acc.id, username: acc.username, name: acc.name || null, connected_by: "cliente", connected_at: new Date().toISOString() }, { onConflict: "client_id,ig_user_id" })
      .select("id").single();
    if (error || !conn) throw new Error(error?.message || "não salvou");
    await db.from("instagram_tokens").upsert({ connection_id: conn.id, token, expires_at: expiresAt, updated_at: new Date().toISOString() });

    if (!client.handle) await db.from("clients").update({ handle: acc.username }).eq("id", client.id);
    if (acc.picture) await saveAvatar(client.id, acc.picture).catch(() => null);

    return back("ok=" + encodeURIComponent(acc.username));
  } catch (e) {
    console.error("instagram callback", e); // detalhe só no log do servidor
    return back("erro=" + encodeURIComponent("Não consegui concluir a conexão. Tente de novo ou avise a agência."));
  }
}
