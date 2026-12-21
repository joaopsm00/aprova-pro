"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark } from "@/components/Logo";
import Presentation from "@/components/Presentation";
import { supabase } from "@/lib/supabase";

// Link fixo do cliente: aprovapost.app/<slug>. Sempre o mesmo endereço; abre a entrega
// que está esperando aprovação (ou a mais recente) e deixa trocar de mês.
type Portal = {
  client: { name: string };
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
      const p = error ? null : ((data as Portal) ?? null);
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
  if (portal === null || !portal.deliveries.length) {
    return (
      <div className="app-dark grid min-h-screen place-items-center p-6 text-center">
        <div>
          <p className="title-wide text-[32px]">{portal ? portal.client.name : "Link indisponível"}</p>
          <p className="mt-3 text-mute">{portal ? "Ainda não há conteúdos para aprovar. Assim que a agência liberar, eles aparecem aqui, neste mesmo link." : "Este endereço não existe. Confira o link com a agência."}</p>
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

function toKey(t: string) {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
