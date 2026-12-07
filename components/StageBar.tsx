"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import { supabase } from "@/lib/supabase";

// Barra de etapas no estilo DaVinci Resolve: o contexto (cliente + mês) fica no topo
// e cada aba é uma etapa do processo, na ordem em que o trabalho acontece.

export type Stage = "cliente" | "plano" | "producao" | "aprovacao" | "publicacao" | "dados";

export const STAGES: { k: Stage; label: string; short: string; icon: React.ReactNode }[] = [
  { k: "cliente", label: "Cliente", short: "Cliente", icon: <path d="M4 20a8 8 0 0 1 16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /> },
  { k: "plano", label: "Plano", short: "Plano", icon: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /> },
  { k: "producao", label: "Produção", short: "Produção", icon: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3" /></> },
  { k: "aprovacao", label: "Aprovação", short: "Aprova", icon: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></> },
  { k: "publicacao", label: "Publicação", short: "Publica", icon: <path d="M4 12l16-8-6 16-3-7z" /> },
  { k: "dados", label: "Dados", short: "Dados", icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
];

/** Para onde cada aba leva, dado o cliente e o mês (entrega). */
export function stageHref(stage: Stage, clientId: string, deliveryId: string | null) {
  const m = deliveryId ? `mes=${deliveryId}` : "";
  switch (stage) {
    case "cliente": return `/clientes/${clientId}${m ? `?${m}` : ""}`;
    case "dados": return `/clientes/${clientId}?etapa=dados${m ? `&${m}` : ""}`;
    case "producao": return `/demandas?cliente=${clientId}${m ? `&${m}` : ""}`;
    default: return deliveryId ? `/entregas/${deliveryId}?etapa=${stage}` : `/clientes/${clientId}?precisa=mes`;
  }
}

type C = { id: string; name: string; color: string; avatar_url: string | null };
type D = { id: string; title: string; created_at: string };

/** Contexto no topo da página: cliente e mês, com troca rápida. */
export function StageContext({ clientId, deliveryId, stage }: { clientId: string; deliveryId: string | null; stage: Stage }) {
  const router = useRouter();
  const [c, setC] = useState<C | null>(null);
  const [ds, setDs] = useState<D[]>([]);
  useEffect(() => {
    (async () => {
      const [a, b] = await Promise.all([
        supabase.from("clients").select("id,name,color,avatar_url").eq("id", clientId).single(),
        supabase.from("deliveries").select("id,title,created_at").eq("client_id", clientId).order("created_at", { ascending: false }),
      ]);
      setC(a.data as C); setDs((b.data as D[]) || []);
    })();
  }, [clientId]);
  if (!c) return <div className="h-14 animate-pulse rounded-xl bg-card" />;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link href="/" className="text-sm font-semibold text-mute hover:text-ink" aria-label="Voltar ao painel">←</Link>
      <Link href={stageHref("cliente", c.id, deliveryId)} className="flex min-w-0 items-center gap-2.5">
        <Avatar name={c.name} color={c.color} url={c.avatar_url} className="size-9 text-sm" />
        <span className="truncate text-lg font-extrabold tracking-tight">{c.name}</span>
      </Link>
      {ds.length > 0 && (
        <select aria-label="Mês" className="field h-9 w-auto py-0 pr-8 text-sm font-semibold" value={deliveryId || ""}
          onChange={(e) => router.push(stageHref(stage, c.id, e.target.value || null))}>
          {!deliveryId && <option value="">Escolha o mês</option>}
          {ds.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
      )}
    </div>
  );
}

/** Barra de etapas fixa embaixo (celular e computador). */
export default function StageBar({ clientId, deliveryId, stage }: { clientId: string; deliveryId: string | null; stage: Stage }) {
  // a barra é fixa: abre espaço no fim da página para nada ficar escondido atrás dela
  useEffect(() => {
    const old = document.body.style.paddingBottom;
    document.body.style.paddingBottom = "calc(4.75rem + env(safe-area-inset-bottom))";
    return () => { document.body.style.paddingBottom = old; };
  }, []);
  return (
    <>
      <nav aria-label="Etapas" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#0f0d0c]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
        <div className="mx-auto grid max-w-3xl grid-cols-6">
          {STAGES.map((s) => {
            const on = s.k === stage;
            return (
              <Link key={s.k} href={stageHref(s.k, clientId, deliveryId)} aria-current={on ? "page" : undefined}
                className={`relative flex flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-semibold transition-colors sm:text-xs ${on ? "text-ink" : "text-mute hover:text-ink"}`}>
                {on && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent" />}
                <svg viewBox="0 0 24 24" className={`size-5 ${on ? "text-accent" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{s.icon}</svg>
                <span className="sm:hidden">{s.short}</span>
                <span className="hidden sm:inline">{s.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
