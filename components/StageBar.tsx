"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { supabase } from "@/lib/supabase";

// Navegação única, no estilo da barra de páginas do DaVinci Resolve.
// Em cima: o alcance (todos os clientes, ou um cliente e um mês).
// Embaixo: as etapas, na ordem do trabalho. Trocar o alcance mantém a etapa.

export type Stage = "cliente" | "plano" | "producao" | "aprovacao" | "publicacao" | "dados";
export type Scope = { stage: Stage | null; clientId: string | null; deliveryId: string | null };

export const STAGES: { k: Stage; label: string; short: string; icon: React.ReactNode }[] = [
  { k: "cliente", label: "Cliente", short: "Cliente", icon: <path d="M4 20a8 8 0 0 1 16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /> },
  { k: "plano", label: "Plano", short: "Plano", icon: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /> },
  { k: "producao", label: "Produção", short: "Produção", icon: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3" /></> },
  { k: "aprovacao", label: "Aprovação", short: "Aprova", icon: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></> },
  { k: "publicacao", label: "Publicação", short: "Publica", icon: <path d="M4 12l16-8-6 16-3-7z" /> },
  { k: "dados", label: "Dados", short: "Dados", icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
];

/** Endereço de uma etapa num alcance. Sem cliente = visão de todos os clientes. */
export function stageHref(stage: Stage, clientId: string | null, deliveryId: string | null) {
  if (!clientId) {
    return { cliente: "/", plano: "/plano", producao: "/demandas", aprovacao: "/aprovacao", publicacao: "/agenda", dados: "/dados" }[stage];
  }
  const m = deliveryId ? `mes=${deliveryId}` : "";
  switch (stage) {
    case "cliente": return `/clientes/${clientId}${m ? `?${m}` : ""}`;
    case "dados": return `/clientes/${clientId}?etapa=dados${m ? `&${m}` : ""}`;
    case "producao": return `/demandas?cliente=${clientId}${m ? `&${m}` : ""}`;
    default: return deliveryId ? `/entregas/${deliveryId}?etapa=${stage}` : `/clientes/${clientId}?precisa=mes`;
  }
}

const GLOBAL: Record<string, Stage> = { "/": "cliente", "/plano": "plano", "/demandas": "producao", "/aprovacao": "aprovacao", "/agenda": "publicacao", "/dados": "dados" };
const deliveryClient = new Map<string, string>();

/** Lê etapa, cliente e mês do endereço atual. */
export function useScope(): Scope {
  const path = usePathname();
  const sp = useSearchParams();
  const entrega = /^\/entregas\/([^/]+)/.exec(path)?.[1] || null;
  const [fromDelivery, setFromDelivery] = useState<string | null>(entrega ? deliveryClient.get(entrega) || null : null);
  useEffect(() => {
    if (!entrega) { setFromDelivery(null); return; }
    if (deliveryClient.has(entrega)) { setFromDelivery(deliveryClient.get(entrega)!); return; }
    supabase.from("deliveries").select("client_id").eq("id", entrega).maybeSingle().then(({ data }) => {
      if (data) { deliveryClient.set(entrega, data.client_id); setFromDelivery(data.client_id); }
    });
  }, [entrega]);

  if (entrega) {
    const e = sp.get("etapa");
    return { stage: e === "plano" || e === "publicacao" ? e : "aprovacao", clientId: fromDelivery, deliveryId: entrega };
  }
  const cliente = /^\/clientes\/([^/]+)/.exec(path)?.[1];
  if (cliente) return { stage: sp.get("etapa") === "dados" ? "dados" : "cliente", clientId: cliente, deliveryId: sp.get("mes") };
  if (path === "/demandas" && sp.get("cliente")) return { stage: "producao", clientId: sp.get("cliente"), deliveryId: sp.get("mes") };
  return { stage: GLOBAL[path] || null, clientId: null, deliveryId: null };
}

type C = { id: string; name: string; color: string; avatar_url: string | null };
type D = { id: string; title: string };

/** Seletor de alcance no topo: todos os clientes, ou um cliente e um mês. */
export function ScopeSwitcher() {
  const { stage, clientId, deliveryId } = useScope();
  const router = useRouter();
  const [clients, setClients] = useState<C[]>([]);
  const [months, setMonths] = useState<D[]>([]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.from("clients").select("id,name,color,avatar_url").eq("archived", false).order("name")
      .then(({ data }) => setClients((data as C[]) || []));
  }, []);
  useEffect(() => {
    if (!clientId) { setMonths([]); return; }
    supabase.from("deliveries").select("id,title").eq("client_id", clientId).order("created_at", { ascending: false })
      .then(({ data }) => setMonths((data as D[]) || []));
  }, [clientId]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); };
  }, [open]);

  const cur = clients.find((c) => c.id === clientId);
  const month = months.find((m) => m.id === deliveryId);
  const st: Stage = stage || "cliente";
  const go = async (cid: string | null, did?: string | null) => {
    setOpen(false); setQ("");
    if (!cid) { router.push(stageHref(st, null, null)); return; }
    let d = did ?? null;
    if (did === undefined) {
      const { data } = await supabase.from("deliveries").select("id").eq("client_id", cid).order("created_at", { ascending: false }).limit(1);
      d = data?.[0]?.id || null;
    }
    router.push(stageHref(st, cid, d));
  };
  const list = clients.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-sm" ref={box}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Escolher cliente e mês"
        className="flex h-10 w-full min-w-0 items-center gap-2 rounded-lg border border-line bg-raised px-2.5 text-left text-sm font-semibold hover:border-mute/60">
        {cur ? <Avatar name={cur.name} color={cur.color} url={cur.avatar_url} className="size-6 text-[11px]" />
          : <span className="grid size-6 shrink-0 place-items-center rounded-full bg-paper text-mute"><svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="9" cy="9" r="3" /><circle cx="17" cy="9" r="3" /><path d="M3 19a6 6 0 0 1 12 0M13 19a5 5 0 0 1 9 0" /></svg></span>}
        <span className="min-w-0 flex-1 truncate">{cur ? <>{cur.name}{month ? <span className="font-normal text-mute"> · {month.title}</span> : null}</> : clientId ? "Carregando…" : "Todos os clientes"}</span>
        <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-mute" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M8 9l4-4 4 4M8 15l4 4 4-4" /></svg>
      </button>
      {open && (
        <div className="card absolute left-0 top-12 z-50 max-h-[70vh] w-[min(320px,calc(100vw-32px))] overflow-y-auto p-1.5 shadow-2xl shadow-black/60">
          {cur && months.length > 0 && (
            <>
              <p className="px-2 pb-1 pt-1.5 text-xs font-semibold text-mute">Mês de {cur.name}</p>
              {months.map((m) => (
                <button key={m.id} onClick={() => go(cur.id, m.id)} className={`flex w-full items-center rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-paper ${m.id === deliveryId ? "text-accent" : ""}`}>{m.title}</button>
              ))}
              <div className="my-1.5 border-t border-line" />
            </>
          )}
          <button onClick={() => go(null)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-paper ${!clientId ? "text-accent" : ""}`}>Todos os clientes</button>
          {clients.length > 6 && <input className="field my-1 h-9 py-0" placeholder="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cliente" />}
          {list.map((c) => (
            <button key={c.id} onClick={() => go(c.id)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-paper ${c.id === clientId ? "text-accent" : ""}`}>
              <Avatar name={c.name} color={c.color} url={c.avatar_url} className="size-6 text-[11px]" />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Barra de etapas fixa embaixo, em todas as telas da equipe. */
export default function StageBar() {
  const { stage, clientId, deliveryId } = useScope();
  const path = usePathname();
  useEffect(() => {
    const old = document.body.style.paddingBottom;
    document.body.style.paddingBottom = "calc(4.75rem + env(safe-area-inset-bottom))";
    return () => { document.body.style.paddingBottom = old; };
  }, []);
  // dentro de uma entrega o cliente chega depois de carregar; até lá os links esperam
  const ready = !/^\/entregas\//.test(path) || !!clientId;
  return (
    <nav aria-label="Etapas" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#0f0d0c]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
      <div className="mx-auto grid max-w-3xl grid-cols-6">
        {STAGES.map((s) => {
          const on = s.k === stage;
          const cls = `relative flex flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-semibold transition-colors sm:text-xs ${on ? "text-ink" : "text-mute hover:text-ink"}`;
          const inner = <>
            {on && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent" />}
            <svg viewBox="0 0 24 24" className={`size-5 ${on ? "text-accent" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{s.icon}</svg>
            <span className="sm:hidden">{s.short}</span>
            <span className="hidden sm:inline">{s.label}</span>
          </>;
          return ready
            ? <Link key={s.k} href={stageHref(s.k, clientId, deliveryId)} aria-current={on ? "page" : undefined} className={cls}>{inner}</Link>
            : <span key={s.k} className={`${cls} opacity-50`}>{inner}</span>;
        })}
      </div>
    </nav>
  );
}
