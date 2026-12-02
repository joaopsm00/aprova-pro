import { generateText, Output } from "ai";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { extractText, getDocumentProxy } from "unpdf";
import { parseCronograma } from "@/lib/cronograma";

export const maxDuration = 120;

const SB_URL = "https://mabncfdhybsoncqytpzv.supabase.co";
const SB_KEY = "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";
const MODEL = process.env.AI_GATEWAY_MODEL || "anthropic/claude-haiku-5.5";

const Item = z.object({
  kind: z.enum(["reels", "carrossel", "estatico"]).describe("reels = vídeo/R; carrossel; estatico = card/post de imagem única"),
  number: z.number().int().positive().nullable().describe("Número do post dentro do tipo (REELS 3 → 3, R11 → 11). Null se o cronograma não numerar."),
  title: z.string().describe("Tema curto do post, sem o tipo e sem o número"),
  caption: z.string().nullable().describe("Legenda/copy completa, se o cronograma trouxer. Senão null"),
  date: z.string().nullable().describe("Data de publicação YYYY-MM-DD, se houver"),
  time: z.string().nullable().describe("Horário HH:MM, se houver"),
});
const Schema = z.object({ posts: z.array(Item) });

const docId = (s: string) => /\/document\/d\/([\w-]{20,})/.exec(s)?.[1] || null;

export async function POST(req: Request) {
  // só a equipe logada pode usar (cada importação gasta créditos de IA)
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return Response.json({ error: "Faça login de novo." }, { status: 401 });
  const sb = createClient(SB_URL, SB_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser(token);
  if (!u.user) return Response.json({ error: "Sessão expirada. Faça login de novo." }, { status: 401 });
  const { data: m } = await sb.from("members").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!m) return Response.json({ error: "Sem acesso." }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { text?: string; doc?: string; pdf?: string; delivery?: string } | null;
  if (!body) return Response.json({ error: "Pedido inválido." }, { status: 400 });

  let text = (body.text || "").slice(0, 60000);
  if (body.doc) {
    const id = docId(body.doc);
    if (!id) return Response.json({ error: "Esse não parece um link de Google Docs." }, { status: 400 });
    const r = await fetch(`https://docs.google.com/document/d/${id}/export?format=txt`, { redirect: "follow" });
    const t = r.ok ? await r.text() : "";
    if (!r.ok || /<html/i.test(t.slice(0, 200)))
      return Response.json({ error: "Não consegui abrir o Doc. No Google Docs, clique em Compartilhar → “Qualquer pessoa com o link” (Leitor) e tente de novo." }, { status: 400 });
    text = t.slice(0, 60000);
  }
  if (body.pdf) {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(body.pdf, "base64")));
      text = (await extractText(pdf, { mergePages: true })).text.slice(0, 60000);
    } catch { text = ""; }
  }
  // 1º: o formato da equipe (SEMANA / REELS - tema / Legenda:) é lido direto, sem IA
  const own = parseCronograma(text);
  if (own.length) return Response.json({ source: "padrao", posts: own.map((p) => ({ ...p, date: null, time: null })) });

  if (!text.trim() && !body.pdf) return Response.json({ error: "Cole o texto, o link do Doc ou envie o PDF." }, { status: 400 });

  const today = new Date().toISOString().slice(0, 10);
  const instructions = `Você extrai o cronograma de posts de Instagram de um documento de social media brasileira.
Hoje é ${today}. A entrega se chama "${(body.delivery || "").slice(0, 80)}": use o mês e o ano dela para completar datas sem ano (ex.: "16/08" → ano mais provável).
Regras:
- Cada post vira um item. Tipos: "R", "Reels", "Vídeo" → reels; "Carrossel" → carrossel; "Card", "Estático", "Post"/"Arte" de imagem única → estatico. Na dúvida entre estático e carrossel, use estatico.
- number: o número que o documento dá ao post dentro do tipo (REELS 3, R11, Carrossel 2). Se não houver número, null.
- title: o tema, curto, como escrito no documento (sem "REELS 1 -").
- caption: só se houver legenda/copy de fato escrita. Não invente.
- Ignore linhas vazias como "Post 4:" sem conteúdo, observações internas ("editado", "falta editar", "impulsionar") e títulos do documento.
- Não invente posts, datas nem horários.`;

  try {
    const { output } = await generateText({
      model: MODEL,
      output: Output.object({ schema: Schema }),
      system: instructions,
      messages: [{
        role: "user",
        content: body.pdf && text.trim().length < 50
          ? [{ type: "text", text: "Cronograma em PDF:" }, { type: "file", mediaType: "application/pdf", data: body.pdf }]
          : [{ type: "text", text: `Cronograma:\n\n${text}` }],
      }],
    });
    return Response.json({ source: "ia", posts: output.posts.map((p) => ({ ...p, week: null })) });
  } catch (e) {
    console.error("cronograma", e);
    return Response.json({ error: "Não consegui ler o cronograma agora. Tente de novo em instantes." }, { status: 502 });
  }
}
