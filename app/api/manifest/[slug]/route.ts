import { createClient } from "@supabase/supabase-js";

// Manifesto do link fixo do cliente: ao "Adicionar à Tela de Início", o ícone abre /<slug>.
// No iPhone, os avisos só funcionam com o link aberto pela tela de início.
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = slug.toLowerCase().replace(/[^a-z0-9-]/g, "");
  let name = "";
  try {
    const { data } = await createClient(SB_URL, SB_KEY, { auth: { persistSession: false } }).rpc("get_client_portal", { slug: s });
    const n = (data as { client?: { name?: string } } | null)?.client?.name;
    if (n) name = n;
  } catch {}
  return Response.json({
    id: `/${s}`,
    name: name ? `${name} · AprovaPost` : "AprovaPost",
    short_name: name && name.length <= 14 ? name : "AprovaPost",
    start_url: `/${s}`,
    scope: "/",
    display: "standalone",
    background_color: "#0f0d0c",
    theme_color: "#0f0d0c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  }, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}
