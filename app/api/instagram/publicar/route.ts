import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { token } from "@/lib/instagram";
import { executePostPublish, PUBLISH_COLUMNS, type PublishRow } from "@/lib/instagram-publish";
import { getConn } from "@/lib/connections";

export const maxDuration = 30;

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

// Publica um post agora (ou começa e deixa o agendador terminar) pela conta conectada no BM 01. Só para membros da equipe.
export async function POST(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!jwt) return NextResponse.json({ error: "Faça login de novo." }, { status: 401 });

  const db = createClient(URL, KEY, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });

  const { data: m } = await db.from("members").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!m) return NextResponse.json({ error: "Sem acesso." }, { status: 403 });


  const body = (await req.json().catch(() => null)) as { postId?: string; caption?: string | null } | null;
  const postId = body?.postId || "";
  if (!postId) return NextResponse.json({ error: "postId obrigatório." }, { status: 400 });

  const { data: post } = await db
    .from("posts")
    .select(PUBLISH_COLUMNS)
    .eq("id", postId)
    .maybeSingle();
  if (!post) return NextResponse.json({ error: "Post não encontrado." }, { status: 404 });
  if (post.posted || post.ig_media_id) return NextResponse.json({ error: "Este post já foi publicado." }, { status: 409 });

  // A legenda que está na tela é a que vale: grava antes de publicar.
  if (body && "caption" in body) {
    const caption = typeof body.caption === "string" && body.caption.trim() ? body.caption : null;
    if (caption !== (post.caption ?? null)) {
      const { error: capErr } = await db.from("posts").update({ caption }).eq("id", postId);
      if (capErr) return NextResponse.json({ error: "Não consegui salvar a legenda. Nada foi publicado." }, { status: 500 });
      post.caption = caption;
    }
  }

  const { data: client } = await db.from("clients").select("handle").eq("id", post.client_id).maybeSingle();
  const conn = await getConn(post.client_id);
  if (!conn && !token()) return NextResponse.json({ error: "Instagram deste cliente não está conectado." }, { status: 400 });
  const res = await executePostPublish(db, post as PublishRow, client?.handle || null, false, 8000, conn);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });

  // status "pending": a Meta ainda está processando; o agendador termina em 1–2 min.
  return NextResponse.json(res);
}
