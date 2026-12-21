"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark } from "@/components/Logo";
import Presentation from "@/components/Presentation";
import NotifyButton from "@/components/NotifyButton";
import { supabase } from "@/lib/supabase";
import { monthKey as toKey } from "@/lib/mes";

// Link fixo do cliente: aprovapost.app/<slug>. Sempre o mesmo endereço; abre a entrega
// que está esperando aprovação (ou a mais recente) e deixa trocar de mês.
// Rascunhos nunca aparecem aqui (nem para a equipe logada): enquanto nada foi enviado,
// mostra uma tela de espera. A equipe vê o rascunho por "Ver como o cliente" (/p/<token>).
type Portal = {
  client: { name: string; handle: string | null; color: string; avatar_url: string | null };
  deliveries: { token: string; title: string; status: "rascunho" | "enviado" | "aprovado" }[];
};

const SLUG = /^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/;

export default function ClientLink() {
  const { slug: raw } = useParams<{ slug: string }>();
  const slug = decodeURIComponent(raw || "").toLowerCase();
  const [portal, setPortal] = useState<Portal | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);

  // "Adicionar à Tela de Início" abre este cliente (e no iPhone libera os avisos)
  useEffect(() => {
    if (!SLUG.test(slug)) return;
    const tags = [
      Object.assign(document.createElement("link"), { rel: "manifest", href: `/api/manifest/${slug}` }),
      Object.assign(document.createElement("link"), { rel: "apple-touch-icon", href: "/apple-touch-icon.png" }),
      Object.assign(document.createElement("meta"), { name: "apple-mobile-web-app-capable", content: "yes" }),
      Object.assign(document.createElement("meta"), { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" }),
    ];
    tags.forEach((t) => document.head.appendChild(t));
    return () => tags.forEach((t) => t.remove());
  }, [slug]);

  useEffect(() => {
    if (!SLUG.test(slug)) { setPortal(null); return; }
    supabase.rpc("get_client_portal", { slug }).then(({ data, error }) => {
      const raw = error ? null : ((data as Portal) ?? null);
      const p = raw && { ...raw, deliveries: raw.deliveries.filter((d) => d.status !== "rascunho") };
      setPortal(p);
      if (!p?.deliveries.length) return;
      let pick = "";
      try { pick = new URLSearchParams(window.location.search).get("mes") || ""; } catch {}
      const byTitle = p.deliveries.find((d) => toKey(d.title) === pick);
      const waiting = p.deliveries.find((d) => d.status === "enviado");
      setToken((byTitle || waiting || p.deliveries[0]).token);
    });
  }, [slug]);

  const choose = (t: string) => {
    setToken(t);
    const d = portal?.deliveries.find((x) => x.token === t);
    // guarda o mês no endereço para quem recarregar a página, sem trocar o link fixo
    try { if (d) window.history.replaceState(null, "", `?mes=${toKey(d.title)}`); } catch {}
  };

  if (portal === undefined || (portal && portal.deliveries.length > 0 && !token)) {
    return (
      <div className="app-dark grid min-h-screen place-items-center" aria-busy="true">
        <span className="sr-only">Carregando…</span>
        <span className="animate-pulse motion-reduce:animate-none"><Mark className="size-12" /></span>
      </div>
    );
  }
  if (portal && !portal.deliveries.length) return <Waiting client={portal.client} slug={slug} />;
  if (portal === null) {
    return (
      <div className="app-dark grid min-h-screen place-items-center p-6 text-center">
        <div>
          <p className="title-wide text-[32px]">Link indisponível</p>
          <p className="mt-3 text-mute">Este endereço não existe. Confira o link com a agência.</p>
        </div>
      </div>
    );
  }

  const switcher = portal.deliveries.length > 1 ? (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Escolher mês</span>
      <select value={token!} onChange={(e) => choose(e.target.value)}
        className="cursor-pointer appearance-none rounded-lg border border-line bg-transparent py-1 pl-3 pr-9 text-ink hover:border-mute focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        {portal.deliveries.map((d) => (
          <option key={d.token} value={d.token} className="bg-[#0f0d0c] text-base">
            {d.title}{d.status === "enviado" ? " · aguardando aprovação" : d.status === "aprovado" ? " · aprovado" : " · rascunho"}
          </option>
        ))}
      </select>
      <span aria-hidden="true" className="pointer-events-none absolute right-3 text-[0.7em] text-mute">▼</span>
    </label>
  ) : undefined;

  return <Presentation token={token!} switcher={switcher} actions={<NotifyButton slug={slug} variant="small" />} />;
}


/* Tela de espera: o cliente já tem o link, mas ainda não foi enviado nada para aprovar.
   Mostra o "feed em preparo" (sem nenhum conteúdo real) e as etapas até a aprovação. */
const STEPS = [
  { t: "Planejamento", d: "Ideias, roteiros e calendário do mês." },
  { t: "Produção", d: "Gravação, edição e artes do mês." },
  { t: "Sua aprovação", d: "Você vê cada post como vai ficar no feed e aprova por aqui." },
];

const NOW = 1; // planejamento pronto; os conteúdos estão em produção

const Check = () => (
  <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

function Waiting({ client, slug }: { client: Portal["client"]; slug: string }) {
  const handle = client.handle?.replace(/^@/, "");
  useEffect(() => { document.title = client.name; }, [client.name]);
  return (
    <div className="app-dark relative min-h-screen overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(55% 60% at 80% 25%, rgba(255,122,0,.18), transparent 70%), radial-gradient(40% 50% at 0% 100%, rgba(255,122,0,.07), transparent 70%)" }} />
      <div className="relative mx-auto grid min-h-screen max-w-6xl items-center gap-12 px-6 py-12 sm:px-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
        <main className="wait-in">
          <div className="flex items-center gap-3">
            <Avatar client={client} className="size-11 text-lg" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{client.name}</p>
              {handle && <p className="truncate text-xs text-mute">@{handle}</p>}
            </div>
          </div>

          <p className="mt-12 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-bold text-accent">
            <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:animate-none" /><span className="relative inline-flex size-2 rounded-full bg-accent" /></span>
            Em preparo
          </p>
          <h1 className="title-wide mt-5 text-[clamp(34px,4.6vw,58px)]">
            Seu próximo feed<br /><span className="whitespace-nowrap text-accent">está nascendo.</span>
          </h1>
          <p className="mt-5 max-w-lg text-[clamp(16px,1.8vw,19px)] leading-relaxed text-ink/85">
            O planejamento está pronto e os conteúdos estão em produção. Quando ficarem prontos para aprovar, eles aparecem aqui, neste mesmo link.
          </p>

          <div className="mt-8"><NotifyButton slug={slug} /></div>

          <ol className="mt-12 grid max-w-lg gap-0">
            {STEPS.map((st, i) => {
              const done = i < NOW, now = i === NOW;
              return (
                <li key={st.t} className="relative flex gap-4 pb-6 last:pb-0">
                  {i < STEPS.length - 1 && <span aria-hidden="true" className="absolute left-[11px] top-7 h-[calc(100%-22px)] w-px bg-line" />}
                  <span className={`relative grid size-[23px] shrink-0 place-items-center rounded-full border-2 text-[11px] font-extrabold ${done ? "border-ok bg-ok text-[#0b1a12]" : now ? "border-accent bg-accent text-[#120c06]" : "border-line text-mute"}`}>{done ? <Check /> : i + 1}</span>
                  <div className="-mt-0.5">
                    <p className={`text-[15px] font-bold ${now || done ? "text-ink" : "text-mute"}`}>{st.t}{now && <span className="ml-2 text-xs font-semibold text-accent">agora</span>}{done && <span className="ml-2 text-xs font-semibold text-ok">pronto</span>}</p>
                    <p className="mt-0.5 text-sm text-mute">{st.d}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <p className="mt-12 flex items-center gap-2 text-xs text-mute"><Mark className="size-4" /> Salve este link: é o mesmo sempre.</p>
        </main>

        {/* Celular com o perfil "em construção" (só formas, nenhum conteúdo real) */}
        <div aria-hidden="true" className="wait-in-late viewfinder mx-auto w-full max-w-[340px] p-5"
          style={{ ["--vf-size" as string]: "26px", ["--vf-width" as string]: "3px" }}>
          <div className="rounded-[34px] border border-line bg-[#141210] p-2.5 shadow-[0_30px_80px_-20px_rgba(0,0,0,.8)]">
            <div className="overflow-hidden rounded-[26px] bg-[#0b0a09] pb-3">
              <div className="mx-auto mt-2 h-5 w-24 rounded-full bg-black" />
              <div className="flex items-center gap-4 px-4 pt-4">
                <Avatar client={client} className="size-16 text-2xl ring-2 ring-accent ring-offset-2 ring-offset-[#0b0a09]" />
                <div className="grid flex-1 grid-cols-3 gap-2 text-center">
                  {["posts", "seguidores", "seguindo"].map((k) => (
                    <div key={k}><div className="mx-auto h-3 w-7 rounded bg-[#26221e]" /><p className="mt-1 text-[10px] text-mute">{k}</p></div>
                  ))}
                </div>
              </div>
              <div className="px-4 pt-3">
                <p className="truncate text-[13px] font-bold">{handle ? `@${handle}` : client.name}</p>
                <div className="mt-1.5 h-2.5 w-4/5 rounded bg-[#1f1c19]" />
                <div className="mt-1 h-2.5 w-3/5 rounded bg-[#1f1c19]" />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-[2px]">
                {Array.from({ length: 9 }, (_, i) => (
                  <div key={i} className="wait-tile aspect-[3/4] bg-[#1a1714]" style={{ animationDelay: `${(i % 3) * 0.18 + Math.floor(i / 3) * 0.32}s` }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Avatar({ client, className }: { client: Portal["client"]; className: string }) {
  return client.avatar_url
    ? <img src={client.avatar_url} alt="" className={`shrink-0 rounded-full object-cover ${className}`} referrerPolicy="no-referrer" />
    : <span className={`grid shrink-0 place-items-center rounded-full font-bold text-white ${className}`} style={{ background: client.color }}>{client.name.slice(0, 1)}</span>;
}
