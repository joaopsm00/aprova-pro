import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";
import { serviceDb } from "@/lib/connections";

// POST /api/push/notify  { delivery: <id> }  com  Authorization: Bearer <access token do Supabase>
// Chamado quando a equipe envia uma entrega: avisa no celular quem ativou os avisos no link do cliente.
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

export async function POST(req: Request) {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return Response.json({ sent: 0, skipped: "avisos não configurados" });
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return Response.json({ error: "Faça login de novo." }, { status: 401 });
  const { delivery } = (await req.json().catch(() => ({}))) as { delivery?: string };
  if (!delivery) return Response.json({ error: "Falta a entrega." }, { status: 400 });

  // com o login do usuário (RLS): só acha a entrega se ela for da agência dele
  const sb = createClient(SB_URL, SB_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: d } = await sb.from("deliveries").select("id,title,status,client_id,clients(name,slug)").eq("id", delivery).maybeSingle();
  if (!d) return Response.json({ error: "Entrega não encontrada." }, { status: 404 });
  if (d.status === "rascunho") return Response.json({ sent: 0, skipped: "rascunho" });
  const cl = (Array.isArray(d.clients) ? d.clients[0] : d.clients) as { name: string; slug: string | null } | null;

  webpush.setVapidDetails("https://aprovapost.app", pub, priv);
  const db = serviceDb();
  const { data: subs } = await db.from("client_push").select("id,endpoint,p256dh,auth").eq("client_id", d.client_id);
  const payload = JSON.stringify({
    title: `${cl?.name || "AprovaPost"}: conteúdo para aprovar`,
    body: `${d.title} está pronto. Toque para ver e aprovar.`,
    url: cl?.slug ? `/${cl.slug}` : "/",
    tag: `entrega-${d.id}`,
  });
  let sent = 0;
  const gone: string[] = [];
  await Promise.all((subs || []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 * 3 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.push(s.id); // aparelho desinscrito: limpa
    }
  }));
  if (gone.length) await db.from("client_push").delete().in("id", gone);
  return Response.json({ sent, removed: gone.length });
}
