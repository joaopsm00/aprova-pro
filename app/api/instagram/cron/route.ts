import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { executePostPublish, PUBLISH_COLUMNS, type PublishRow } from "@/lib/instagram-publish";
import { resolveConn } from "@/lib/connections";

export const maxDuration = 30;

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return false;
  // Só no cabeçalho (segredo na URL acaba gravado em logs) e comparado em tempo constante.
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const a = createHash("sha256").update(auth).digest(), b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

// Dispara a publicação dos posts agendados (auto_publish = true e scheduled_at <= agora).
async function run(req: NextRequest) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 500 });
  if (!authorized(req)) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!serviceKey) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY não configurada." }, { status: 500 });

  const db = createClient(URL, serviceKey, { auth: { persistSession: false } });
  const nowIso = new Date().toISOString();

  // Posts agendados que venceram + publicações que ficaram no meio (Meta ainda processando).
  const { data: due, error } = await db
    .from("posts")
    .select(PUBLISH_COLUMNS)
    .eq("posted", false)
    .or(`and(auto_publish.eq.true,scheduled_at.lte.${nowIso}),ig_publish_state.not.is.null`)
    .order("scheduled_at", { ascending: true })
    .limit(5);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!due?.length) return NextResponse.json({ processed: 0, published: 0, errors: [] });


  // Cada chamada trabalha ~8 s no total; o que não terminar continua no minuto seguinte.
  const t0 = Date.now();
  let published = 0, pending = 0;
  const errors: { postId: string; error: string }[] = [];

  for (const row of due as unknown as PublishRow[]) {
    const left = 8000 - (Date.now() - t0);
    if (left < 2500) { pending++; continue; }
    // cada post usa o Instagram do próprio cliente ou o BM da agência dele
    const { conn, reason } = await resolveConn(row.client_id);
    if (!conn) {
      const msg = reason || "Instagram não conectado.";
      await db.from("posts").update({ publish_error: msg, auto_publish: false, ig_publish_state: null }).eq("id", row.id);
      errors.push({ postId: row.id, error: msg });
      continue;
    }
    const res = await executePostPublish(db, row, conn, true, left);
    if (!res.ok) errors.push({ postId: row.id, error: res.error });
    else if (res.status === "published") published++;
    else pending++;
  }

  return NextResponse.json({ processed: due.length, published, pending, errors });
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
