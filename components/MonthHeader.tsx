"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Cabeçalho de um mês de cliente, no estilo ClickUp:
// caminho (Clientes › Cliente), nome do mês e abas com as etapas do mês.

// Na ordem do trabalho: roteiro aprovado pelo cliente → produção → aprovação final → agendamento.
export type MonthTab = "roteiro" | "producao" | "aprovacao" | "agendamento";
const TABS: { k: MonthTab; label: string }[] = [
  { k: "roteiro", label: "Roteiro" },
  { k: "producao", label: "Produção" },
  { k: "aprovacao", label: "Aprovação" },
  { k: "agendamento", label: "Agendamento" },
];

export function monthHref(tab: MonthTab, deliveryId: string, clientId: string) {
  switch (tab) {
    case "producao": return `/demandas?cliente=${clientId}&mes=${deliveryId}`;
    default: return `/entregas/${deliveryId}?aba=${tab}`;
  }
}

type Info = { title: string; client: { id: string; name: string; color: string } };

export default function MonthHeader({ deliveryId, active, title, actions }: {
  deliveryId: string; active: MonthTab; title?: React.ReactNode; actions?: React.ReactNode;
}) {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    supabase.from("deliveries").select("title,client:clients(id,name,color)").eq("id", deliveryId).maybeSingle()
      .then(({ data }) => { if (data) setInfo(data as unknown as Info); });
  }, [deliveryId]);

  return (
    <div className="-mx-4 border-b border-line px-4 sm:mx-0 sm:px-0">
      <nav aria-label="Caminho" className="flex min-w-0 items-center gap-1.5 text-sm text-mute">
        <Link href="/clientes" className="shrink-0 hover:text-ink">Clientes</Link>
        <span aria-hidden="true">›</span>
        {info ? (
          <Link href={`/clientes/${info.client.id}`} className="flex min-w-0 items-center gap-1.5 font-semibold text-ink/90 hover:text-ink">
            <span className="size-2 shrink-0 rounded-full" style={{ background: info.client.color }} />
            <span className="truncate">{info.client.name}</span>
          </Link>
        ) : <span className="h-4 w-24 animate-pulse rounded bg-card" />}
      </nav>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">{title ?? <h1 className="title-wide truncate text-[clamp(28px,4.4vw,40px)]">{info?.title || " "}</h1>}</div>
        {actions}
      </div>
      <div role="tablist" aria-label="Visualizações do mês" className="-mb-px mt-3 flex overflow-x-auto" style={{ scrollbarWidth: "none" }}>
        {TABS.map((t) => {
          const on = t.k === active;
          return info ? (
            <Link key={t.k} role="tab" aria-selected={on} href={monthHref(t.k, deliveryId, info.client.id)}
              className={`shrink-0 border-b-2 px-2.5 pb-2.5 pt-1 text-sm font-semibold sm:px-3 ${on ? "border-accent text-ink" : "border-transparent text-mute hover:text-ink"}`}><span className="mr-1 hidden text-mute sm:inline">{TABS.indexOf(t) + 1}</span>{t.label}</Link>
          ) : <span key={t.k} className="shrink-0 px-3 pb-2.5 pt-1 text-sm font-semibold text-mute/50">{t.label}</span>;
        })}
      </div>
    </div>
  );
}
