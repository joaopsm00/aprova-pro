import type { SupabaseClient } from "@supabase/supabase-js";
import { publishStep, type Conn, type PublishablePost, type PublishState } from "./instagram";

export type PublishRow = PublishablePost & {
  id: string;
  client_id: string;
  posted: boolean;
  ig_media_id?: string | null;
  publishing_at?: string | null;
  ig_publish_state?: PublishState | null;
};

// Colunas que as rotas precisam ler para publicar.
export const PUBLISH_COLUMNS = "id,client_id,kind,caption,video_id,cover_id,media,posted,ig_media_id,publishing_at,ig_publish_state";

export type PublishResult =
  | { ok: true; status: "published"; id: string; publishedAt: string; username: string }
  | { ok: true; status: "pending" }
  | { ok: false; error: string };

/**
 * Trava o post, avança a publicação um passo curto e grava o resultado.
 * Se a Meta ainda estiver processando, guarda o estado em `ig_publish_state`
 * e o agendador (a cada minuto) continua de onde parou.
 */
export async function executePostPublish(
  db: SupabaseClient,
  post: PublishRow,
  handle: string | null,
  disableAutoOnError: boolean,
  budgetMs = 8000,
  conn: Conn | null = null
): Promise<PublishResult> {
  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - 5 * 60_000).toISOString();

  // Trava otimista: evita dois disparos simultâneos mexerem no mesmo post.
  const { data: claimed, error: claimErr } = await db
    .from("posts")
    .update({ publishing_at: nowIso, publish_error: null })
    .eq("id", post.id)
    .eq("posted", false)
    .or(`publishing_at.is.null,publishing_at.lt.${staleIso}`)
    .select("ig_publish_state")
    .maybeSingle();

  if (claimErr) return { ok: false, error: claimErr.message };
  if (!claimed) return { ok: false, error: "Este post já foi publicado ou está sendo publicado agora." };

  const state = (claimed.ig_publish_state as PublishState | null) ?? null;

  try {
    const r = await publishStep(handle || "", post, state, budgetMs, conn);
    if (!r.done) {
      await db.from("posts").update({ ig_publish_state: r.state, publishing_at: null }).eq("id", post.id);
      return { ok: true, status: "pending" };
    }
    const publishedAt = new Date().toISOString();
    await db
      .from("posts")
      .update({
        posted: true,
        auto_publish: false,
        ig_media_id: r.id,
        published_at: publishedAt,
        publishing_at: null,
        publish_error: null,
        ig_publish_state: null,
      })
      .eq("id", post.id);
    return { ok: true, status: "published", id: r.id, publishedAt, username: r.username };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro ao publicar no Instagram.";
    await db
      .from("posts")
      .update({
        publishing_at: null,
        publish_error: msg,
        ig_publish_state: null,
        ...(disableAutoOnError ? { auto_publish: false } : {}),
      })
      .eq("id", post.id);
    return { ok: false, error: msg };
  }
}
