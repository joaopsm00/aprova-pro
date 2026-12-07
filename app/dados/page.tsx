"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import FirstPassCard from "@/components/FirstPassCard";
import { ClientRow, Group, StageHeader } from "@/components/StageList";
import { supabase, type Client } from "@/lib/supabase";

/** Dados · todos os clientes: aprovação de primeira e volume publicado no mês. */
function Dados() {
  const [clients, setClients] = useState<Client[] | null>(null);
  const [count, setCount] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    (async () => {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const [{ data: cs }, { data: ps }] = await Promise.all([
        supabase.from("clients").select("*").eq("archived", false).order("name"),
        supabase.from("posts").select("client_id,scheduled_at,posted,published_at").gte("scheduled_at", since).lte("scheduled_at", new Date().toISOString()),
      ]);
      const m = new Map<string, number>();
      ((ps as { client_id: string; posted: boolean; published_at: string | null }[]) || [])
        .filter((p) => p.posted || p.published_at).forEach((p) => m.set(p.client_id, (m.get(p.client_id) || 0) + 1));
      setCount(m); setClients((cs as Client[]) || []);
    })();
  }, []);
  if (!clients) return <div className="h-64 animate-pulse rounded-2xl bg-card" />;
  const total = [...count.values()].reduce((a, b) => a + b, 0);
  return (
    <>
      <StageHeader kicker="Dados · todos os clientes" title="Dados" sub={`${total} posts publicados nos últimos 30 dias`} />
      <div className="mt-6"><FirstPassCard clients={clients} /></div>
      <Group title="Por cliente" count={clients.length}>
        {clients.map((c) => (
          <ClientRow key={c.id} href={`/clientes/${c.id}?etapa=dados`} client={c} title="Engajamento e posts"
            right={<span className="num text-mute"><b className="text-ink">{count.get(c.id) || 0}</b> posts</span>} tone={(count.get(c.id) || 0) ? "ok" : "mute"} />
        ))}
      </Group>
    </>
  );
}

export default function Page() {
  return <Shell><Dados /></Shell>;
}
