import type { SupabaseClient } from "@supabase/supabase-js";
import { publishPost, type PublishablePost } from "./instagram";

export type PublishRow = PublishablePost & {
  id: string;
  client_id: string;
  posted: boolean;
  ig_media_id?: string | null;
  publishing_at?: string | null;
};

/** Trava o post no banco, publica via Graph API e grava o resultado ou o erro. */
export async function executePostPublish(
  db: SupabaseClient,
  post: PublishRow,
  handle: string | null,
  disableAutoOnError: boolean
): Promise<{ ok: true; id: string; publishedAt: string; username: string } | { ok: false; error: string }> {
  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - 5 * 60_000).toISOString();

  // Trava otimista: evita dois disparos simultâneos publicarem o mesmo post.
  const { data: claimed, error: claimErr } = await db
    .from("posts")
    .update({ publishing_at: nowIso, publish_error: null })
    .eq("id", post.id)
    .eq("posted", false)
    .or(`publishing_at.is.null,publishing_at.lt.${staleIso}`)
    .select("id")
    .maybeSingle();

  if (claimErr) return { ok: false, error: claimErr.message };
  if (!claimed) return { ok: false, error: "Este post já foi publicado ou está sendo publicado agora." };

  try {
    const res = await publishPost(handle || "", post);
    const publishedAt = new Date().toISOString();
    await db
      .from("posts")
      .update({
        posted: true,
        auto_publish: false,
        ig_media_id: res.id,
        published_at: publishedAt,
        publishing_at: null,
        publish_error: null,
      })
      .eq("id", post.id);
    return { ok: true, id: res.id, publishedAt, username: res.account.username };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro ao publicar no Instagram.";
    await db
      .from("posts")
      .update({
        publishing_at: null,
        publish_error: msg,
        ...(disableAutoOnError ? { auto_publish: false } : {}),
      })
      .eq("id", post.id);
    return { ok: false, error: msg };
  }
}
