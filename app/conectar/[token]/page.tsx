import type { Metadata } from "next";
import { fbLoginReady, igLoginReady, serviceDb } from "@/lib/connections";

// Página que o cliente abre para conectar o próprio Instagram (login unificado da Meta).
// Mostra só nome e foto do cliente e da agência; nunca dados internos.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conectar Instagram · AprovaPost", robots: { index: false } };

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
      <main className="app-dark grid min-h-screen place-items-center p-6 text-center">
        <div>
          <p className="title-wide text-[32px]">Link indisponível</p>
          <p className="mt-3 text-mute">Peça um novo link para a agência.</p>
        </div>
      </main>
    );
  }

  const acc = "#ff7a00";
  const h = client.handle?.replace(/^@/, "");
  const who = agency?.name || "a agência";
  const ig = igLoginReady();
  const fb = fbLoginReady();
  const promises = ig
    ? [
        "Você entra pela página oficial do Instagram, com o login da conta.",
        "A senha fica no Instagram: o AprovaPost não vê nem guarda.",
        "O acesso é só para publicar e ler os posts e números da conta.",
        "Dá para remover quando quiser, no Instagram em Configurações → Apps e sites.",
      ]
    : [
        "Você entra pela página da própria Meta, com Facebook ou Instagram.",
        "Escolhe qual Instagram compartilhar. Só ele.",
        "A agência não recebe sua senha nem acesso a anúncios ou pagamentos.",
        "Dá para desconectar quando quiser, nas configurações da Meta.",
      ];

  return (
    <main className="app-dark min-h-screen">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0"
        style={{ background: `radial-gradient(70% 45% at 50% 0%, ${acc}22, transparent 70%)` }} />
      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pb-10 pt-8">
        <header className="flex justify-center">
          {agency?.logo_url
            ? <img src={agency.logo_url} alt={agency.name} className="h-8 w-auto" referrerPolicy="no-referrer" />
            : <span className="text-sm font-bold text-mute">{agency?.name}</span>}
        </header>

        <section className="mt-12 flex flex-col items-center text-center">
          {/* O cliente no visor: a foto emoldurada pelos cantos da câmera */}
          <div className="viewfinder viewfinder-in p-4" style={{ ["--vf-size" as string]: "26px", ["--vf-width" as string]: "3px" }}>
            <span className="grid size-28 place-items-center overflow-hidden rounded-full text-4xl font-bold text-white" style={{ background: client.color }}>
              {client.avatar_url ? <img src={client.avatar_url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" /> : client.name.trim()[0]}
            </span>
          </div>
          <p className="mt-5 text-lg font-bold">{client.name}</p>
          {h && <p className="text-sm text-mute">@{h}</p>}
        </section>

        {ok ? (
          <section className="mt-10 text-center">
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-ok/15 text-ok">
              <Check className="size-7" />
            </span>
            <h1 className="title-wide mt-5 text-[34px]">Instagram conectado</h1>
            <p className="mx-auto mt-4 max-w-[34ch] text-[16px] leading-relaxed text-mute">
              A {who} já pode publicar em <b className="text-ink">@{ok}</b> os posts que você aprovar. Pode fechar esta página.
            </p>
          </section>
        ) : (
          <section className="mt-10">
            <h1 className="title-wide text-center text-[clamp(28px,7vw,36px)]">Conecte seu Instagram</h1>
            <p className="mx-auto mt-3 max-w-[34ch] text-center text-[16px] leading-relaxed text-mute">Assim a {who} publica os posts que você aprovar, no dia e horário combinados.</p>

            {erro && <p className="mt-6 rounded-xl border border-bad/30 bg-bad/10 p-3.5 text-sm text-bad" role="alert">{erro}</p>}

            <ul className="mt-8 grid gap-3.5">
              {promises.map((t) => (
                <li key={t} className="flex gap-3 text-[15px] leading-snug text-ink/90">
                  <Check className="mt-0.5 size-5 shrink-0 text-accent" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>

            {ig && <a href={`/api/instagram/ig-login?t=${token}`} className="btn-pri mt-9 min-h-13 w-full rounded-xl text-[16px]">Entrar com Instagram</a>}
            {fb && <a href={`/api/instagram/login?t=${token}`} className={`${ig ? "btn mt-3" : "btn-pri mt-9"} min-h-13 w-full rounded-xl text-[16px]`}>{ig ? "Prefiro conectar pelo Facebook" : "Conectar com a Meta"}</a>}
            {!ig && !fb && <p className="mt-9 text-center text-sm text-mute">A conexão ainda não está liberada. Avise a agência.</p>}
            <p className="mt-3 text-center text-xs text-mute">O Instagram precisa ser conta comercial ou de criador.</p>
          </section>
        )}

        <footer className="mt-auto pt-12 text-center text-xs text-mute">
          <a className="hover:text-ink" href="/privacidade">Privacidade</a><span className="mx-2 text-line">/</span>
          <a className="hover:text-ink" href="/termos">Termos</a><span className="mx-2 text-line">/</span>
          <a className="hover:text-ink" href="/exclusao-de-dados">Exclusão de dados</a>
        </footer>
      </div>
    </main>
  );
}

function Check({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
