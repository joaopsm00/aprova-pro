import { NextRequest, NextResponse } from "next/server";
import { igRedirectUri, serviceDb, verifyState } from "@/lib/connections";
import { igExchangeCode, igMe } from "@/lib/instagram";
import { saveAvatar } from "@/lib/avatar";

// Volta do login do Instagram: troca o code por um token de 60 dias, guarda a conexão e volta para /conectar.
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const t = verifyState(sp.get("state") || "");
  if (!t) return NextResponse.json({ error: "Sessão de conexão inválida ou expirada. Abra o link de novo." }, { status: 400 });
  const back = (q: string) => NextResponse.redirect(new URL(`/conectar/${t}?${q}`, req.nextUrl.origin));

  if (sp.get("error")) return back("erro=" + encodeURIComponent("A conexão foi cancelada. Quando quiser, é só tentar de novo."));
  const code = sp.get("code");
  if (!code) return back("erro=" + encodeURIComponent("O Instagram não confirmou a conexão. Tente de novo."));

  try {
    const db = serviceDb();
    const { data: client } = await db.from("clients").select("id,handle").eq("connect_token", t).maybeSingle();
    if (!client) return back("erro=" + encodeURIComponent("Este link não vale mais."));

    const { token, expiresAt } = await igExchangeCode(code, igRedirectUri(req.nextUrl.origin));
    const acc = await igMe(token);

    // Evita ligar o Instagram errado ao cliente (a equipe pode estar logada em outra conta).
    const h = (client.handle || "").replace(/^@/, "").toLowerCase();
    if (h && acc.username.toLowerCase() !== h) {
      return back("erro=" + encodeURIComponent(`Você entrou como @${acc.username}, mas este cliente é @${h}. Saia do Instagram e entre na conta certa.`));
    }

    const { data: conn, error } = await db.from("instagram_connections")
      .upsert({ client_id: client.id, ig_user_id: acc.id, username: acc.username, name: acc.name || null, connected_by: "instagram", connected_at: new Date().toISOString() }, { onConflict: "client_id,ig_user_id" })
      .select("id").single();
    if (error || !conn) throw new Error(error?.message || "não salvou");
    await db.from("instagram_tokens").upsert({ connection_id: conn.id, token, expires_at: expiresAt, updated_at: new Date().toISOString() });

    if (!client.handle) await db.from("clients").update({ handle: acc.username }).eq("id", client.id);
    if (acc.picture) await saveAvatar(client.id, acc.picture).catch(() => null);

    return back("ok=" + encodeURIComponent(acc.username));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "erro";
    return back("erro=" + encodeURIComponent(`Não consegui concluir a conexão (${msg}).`));
  }
}
