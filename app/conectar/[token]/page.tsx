import type { Metadata } from "next";
import { serviceDb } from "@/lib/connections";

// Página que o cliente abre para conectar o próprio Instagram (login unificado da Meta).
// Mostra só nome e foto do cliente e da agência; nunca dados internos.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conectar Instagram · Aprova Pro", robots: { index: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string; erro?: string }> };

export default async function Conectar({ params, searchParams }: Props) {
  const { token } = await params;
  const { ok, erro } = await searchParams;

  let client: { name: string; handle: string | null; color: string; avatar_url: string | null } | null = null;
  let agency: { name: string; logo_url: string | null; accent: string | null } | null = null;
  if (/^[0-9a-f-]{36}$/i.test(token)) {
    try {
      const db = serviceDb();
      const [c, a] = await Promise.all([
        db.from("clients").select("name,handle,color,avatar_url").eq("connect_token", token).maybeSingle(),
        db.from("agency").select("name,logo_url,accent").single(),
      ]);
      client = c.data; agency = a.data;
    } catch { /* sem chave do servidor: cai no "indisponível" */ }
  }

  if (!client) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#0b0b0b] p-6 text-center text-white">
        <div><p className="text-2xl font-bold">Link indisponível</p><p className="mt-2 text-white/60">Peça um novo link para a agência.</p></div>
      </main>
    );
  }

  const acc = agency?.accent || "#ff7a00";
  const h = client.handle?.replace(/^@/, "");
  return (
    <main className="min-h-screen bg-[#f4f3f1] px-5 py-10 text-[#151515]">
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-center gap-3">
          {agency?.logo_url
            ? <span className="rounded-lg bg-black px-3 py-2"><img src={agency.logo_url} alt={agency.name} className="h-7 w-auto" referrerPolicy="no-referrer" /></span>
            : <span className="text-sm font-bold">{agency?.name}</span>}
        </div>

        <section className="mt-8 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[#e4e2de]">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full text-xl font-bold text-white" style={{ background: client.color }}>
              {client.avatar_url ? <img src={client.avatar_url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" /> : client.name.trim()[0]}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-extrabold">{client.name}</p>
              {h && <p className="text-sm text-[#6b6a67]">@{h}</p>}
            </div>
          </div>

          {ok ? (
            <div className="mt-6">
              <p className="text-xl font-extrabold">Instagram conectado ✓</p>
              <p className="mt-2 text-[15px] leading-relaxed text-[#3d3c3a]">A {agency?.name || "agência"} já pode publicar em <b>@{ok}</b> os posts que você aprovar. Você pode fechar esta página.</p>
            </div>
          ) : (
            <div className="mt-6">
              <h1 className="text-xl font-extrabold leading-snug">Conecte seu Instagram para a {agency?.name || "agência"} publicar os posts aprovados</h1>
              {erro && <p className="mt-4 rounded-lg bg-[#d32f2f]/10 p-3 text-sm text-[#b42318]">{erro}</p>}
              <ul className="mt-4 grid gap-2 text-[15px] leading-relaxed text-[#3d3c3a]">
                <li>• Você entra com sua conta do Facebook ou do Instagram, na página da própria Meta.</li>
                <li>• Escolhe qual Instagram compartilhar. Nada além disso.</li>
                <li>• Sem senha para a agência, sem acesso a anúncios ou pagamentos.</li>
                <li>• Dá para desconectar quando quiser, nas configurações da Meta.</li>
              </ul>
              <a href={`/api/instagram/login?t=${token}`} className="mt-6 flex min-h-12 items-center justify-center rounded-xl px-5 text-[15px] font-bold text-black" style={{ background: acc }}>
                Conectar com a Meta
              </a>
              <p className="mt-3 text-center text-xs text-[#6b6a67]">O Instagram precisa ser conta comercial ou de criador.</p>
            </div>
          )}
        </section>

        <p className="mt-6 text-center text-xs text-[#6b6a67]">
          <a className="underline" href="/privacidade">Privacidade</a> · <a className="underline" href="/termos">Termos</a> · <a className="underline" href="/exclusao-de-dados">Exclusão de dados</a>
        </p>
      </div>
    </main>
  );
}
