import { NextRequest, NextResponse } from "next/server";
import { requireMember } from "@/lib/auth";

// Lista o conteúdo de uma pasta do Drive compartilhada por link.
// Com GOOGLE_API_KEY usa a API oficial; sem ela, lê a visão pública da pasta.
// Quando a conta de serviço existir, é só trocar esta rota.

type Entry = { id: string; name: string; mime: string; folder: boolean };

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
   .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));

async function viaApi(id: string, key: string): Promise<Entry[]> {
  const out: Entry[] = [];
  let page = "";
  do {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
    const r = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&key=${key}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=nextPageToken,files(id,name,mimeType)${page ? `&pageToken=${page}` : ""}`,
      { cache: "no-store" }
    );
    if (!r.ok) throw new Error(`api ${r.status}`);
    const j = await r.json();
    for (const f of j.files || [])
      out.push({ id: f.id, name: f.name, mime: f.mimeType, folder: f.mimeType === "application/vnd.google-apps.folder" });
    page = j.nextPageToken || "";
  } while (page);
  return out;
}

async function viaPublic(id: string): Promise<Entry[]> {
  const r = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36", "Accept-Language": "pt-BR" },
  });
  if (!r.ok) throw new Error(`public ${r.status}`);
  const html = await r.text();
  if (!html.includes("flip-entry")) {
    if (/ServiceLogin|accounts\.google\.com/.test(html) || r.url.includes("accounts.google")) throw new Error("privada");
    return [];
  }
  const out: Entry[] = [];
  const parts = html.split(/<div class="flip-entry" id="entry-/).slice(1);
  for (const p of parts) {
    const eid = p.slice(0, p.indexOf('"'));
    const title = /class="flip-entry-title">([^<]*)</.exec(p)?.[1] ?? "";
    const href = /<a href="([^"]+)"/.exec(p)?.[1] ?? "";
    const icon = /\/type\/([^"?]+)/.exec(p)?.[1] ?? "";
    const folder = /\/folders\//.test(href) || /google-apps\.folder/.test(icon);
    out.push({ id: eid, name: decode(title), mime: folder ? "application/vnd.google-apps.folder" : decode(icon), folder });
  }
  return out;
}

export async function GET(req: NextRequest) {
  // só a equipe logada (antes qualquer pessoa podia usar o app para listar pastas)
  const auth = await requireMember(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!/^[\w-]{10,}$/.test(id)) return NextResponse.json({ error: "id inválido" }, { status: 400 });
  try {
    const key = process.env.GOOGLE_API_KEY;
    const files = key ? await viaApi(id, key) : await viaPublic(id);
    return NextResponse.json({ files });
  } catch (e) {
    const msg = e instanceof Error && e.message === "privada"
      ? "Pasta não está compartilhada por link. No Drive: Compartilhar → Qualquer pessoa com o link."
      : "Não consegui ler a pasta no Drive.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
