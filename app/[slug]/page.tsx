"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark } from "@/components/Logo";
import Presentation from "@/components/Presentation";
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
  if (portal && !portal.deliveries.length) return <Waiting client={portal.client} />;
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

  return <Presentation token={token!} switcher={switcher} />;
}


/* Tela de espera: o cliente já tem o link, mas ainda não foi enviado nada para aprovar */
function Waiting({ client }: { client: Portal["client"] }) {
  const handle = client.handle?.replace(/^@/, "");
  useEffect(() => { document.title = client.name; }, [client.name]);
  return (
    <div className="app-dark relative grid min-h-screen place-items-center overflow-hidden p-6">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(60% 70% at 85% 15%, rgba(255,122,0,.14), transparent 70%)" }} />
      <main className="viewfinder viewfinder-in relative w-full max-w-2xl px-7 py-12 text-center sm:px-12 sm:py-16"
        style={{ ["--vf-size" as string]: "28px", ["--vf-width" as string]: "3px" }}>
        {client.avatar_url
          ? <img src={client.avatar_url} alt="" className="mx-auto size-16 rounded-full object-cover" referrerPolicy="no-referrer" />
          : <span className="mx-auto grid size-16 place-items-center rounded-full text-2xl font-bold text-white" style={{ background: client.color }}>{client.name.slice(0, 1)}</span>}
        <h1 className="title-wide mt-6 text-[clamp(32px,6vw,56px)]">{client.name}</h1>
        {handle && <p className="mt-2 text-sm text-mute">@{handle}</p>}
        <p className="mt-8 text-sm font-semibold text-accent">Tudo certo por aqui</p>
        <p className="mx-auto mt-2 max-w-md text-[clamp(16px,2vw,19px)] leading-relaxed text-ink/90">
          Ainda não há conteúdos para aprovar. Quando o planejamento estiver pronto, ele aparece aqui, neste mesmo link.
        </p>
        <p className="mt-10 inline-flex items-center gap-2 text-xs text-mute"><Mark className="size-4" /> Salve este link para voltar quando quiser.</p>
      </main>
    </div>
  );
}
