import { createClient } from "@supabase/supabase-js";

// Copia a foto de perfil do Instagram para o Storage do Supabase (o link da Meta expira)
// e grava em clients.avatar_url. Só roda no servidor, depois de conferir que é da equipe.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";

export async function saveAvatar(clientId: string, pictureUrl: string): Promise<string | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !pictureUrl) return null;
  const img = await fetch(pictureUrl, { cache: "no-store" }).catch(() => null);
  if (!img?.ok) return null;
  const type = img.headers.get("content-type") || "image/jpeg";
  if (!/^image\/(jpeg|png|webp)/.test(type)) return null;
  const bytes = new Uint8Array(await img.arrayBuffer());

  const db = createClient(URL, key, { auth: { persistSession: false } });
  const path = `clients/${clientId}.${type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg"}`;
  const { error } = await db.storage.from("avatars").upload(path, bytes, { contentType: type, upsert: true, cacheControl: "86400" });
  if (error) return null;
  const url = `${db.storage.from("avatars").getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
  await db.from("clients").update({ avatar_url: url }).eq("id", clientId);
  return url;
}
