import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { token } from "@/lib/instagram";
import { executePostPublish, type PublishRow } from "@/lib/instagram-publish";

export const maxDuration = 120;

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return false;
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const query = req.nextUrl.searchParams.get("secret") || "";
  return auth === secret || query === secret;
}

// Dispara a publicação dos posts agendados (auto_publish = true e scheduled_at <= agora).
async function run(req: NextRequest) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 500 });
  if (!authorized(req)) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  if (!token()) return NextResponse.json({ error: "META_SYSTEM_TOKEN não configurado." }, { status: 500 });

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!serviceKey) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY não configurada." }, { status: 500 });

  const db = createClient(URL, serviceKey, { auth: { persistSession: false } });
  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - 5 * 60_000).toISOString();

  const { data: due, error } = await db
    .from("posts")
    .select("id,client_id,kind,caption,video_id,cover_id,media,posted,ig_media_id,publishing_at")
    .eq("auto_publish", true)
    .eq("posted", false)
    .lte("scheduled_at", nowIso)
    .or(`publishing_at.is.null,publishing_at.lt.${staleIso}`)
    .order("scheduled_at", { ascending: true })
    .limit(5);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!due?.length) return NextResponse.json({ processed: 0, published: 0, errors: [] });

  const clientIds = Array.from(new Set(due.map((p) => p.client_id)));
  const { data: clients } = await db.from("clients").select("id,handle").in("id", clientIds);
  const handleById = Object.fromEntries((clients || []).map((c) => [c.id, c.handle as string | null]));

  let published = 0;
  const errors: { postId: string; error: string }[] = [];

  for (const row of due as PublishRow[]) {
    const res = await executePostPublish(db, row, handleById[row.client_id] || null, true);
    if (res.ok) published++;
    else errors.push({ postId: row.id, error: res.error });
  }

  return NextResponse.json({ processed: due.length, published, errors });
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
