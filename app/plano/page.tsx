"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { ClientRow, Group, StageHeader } from "@/components/StageList";
import { supabase, type Client, type Delivery } from "@/lib/supabase";
import { relTime } from "@/lib/dates";

type Row = Delivery & { client: Client; ok: number; adj: number; total: number };

/** Plano · todos os clientes: em que pé está o cronograma de cada um. */
function Planos() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    (async () => {
      const [{ data: ds }, { data: cs }] = await Promise.all([
        supabase.from("deliveries").select("*").neq("plan_status", "dispensado").order("created_at", { ascending: false }).limit(100),
        supabase.from("clients").select("*").eq("archived", false),
      ]);
      const dels = (ds as Delivery[]) || [];
      const { data: ps } = dels.length
        ? await supabase.from("posts").select("delivery_id,plan_approval").in("delivery_id", dels.map((d) => d.id))
        : { data: [] };
      const byD = new Map<string, { ok: number; adj: number; total: number }>();
      ((ps as { delivery_id: string; plan_approval: string }[]) || []).forEach((p) => {
        const m = byD.get(p.delivery_id) || { ok: 0, adj: 0, total: 0 };
        m.total++; if (p.plan_approval === "aprovado") m.ok++; if (p.plan_approval === "ajuste") m.adj++;
        byD.set(p.delivery_id, m);
      });
      const clients = new Map(((cs as Client[]) || []).map((c) => [c.id, c]));
      // um cronograma por cliente: o mais recente
      const seen = new Set<string>();
      setRows(dels.filter((d) => clients.has(d.client_id) && !seen.has(d.client_id) && seen.add(d.client_id))
        .map((d) => ({ ...d, client: clients.get(d.client_id)!, ...(byD.get(d.id) || { ok: 0, adj: 0, total: 0 }) })));
    })();
  }, []);

  if (!rows) return <div className="h-64 animate-pulse rounded-2xl bg-card" />;
  const adj = rows.filter((r) => r.plan_status === "enviado" && r.adj > 0);
  const waiting = rows.filter((r) => r.plan_status === "enviado" && r.adj === 0);
  const todo = rows.filter((r) => r.plan_status === "rascunho");
  const done = rows.filter((r) => r.plan_status === "aprovado");
  const href = (r: Row) => `/entregas/${r.id}?etapa=plano`;

  return (
    <>
      <StageHeader kicker="Plano · todos os clientes" title="Cronogramas" sub="O cronograma mais recente de cada cliente." />
      <Group title="Cliente pediu ajuste" count={adj.length} empty="Nenhum ajuste pendente.">
        {adj.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} tone="warn" right={<b className="text-warn">{r.adj} ajuste{r.adj > 1 ? "s" : ""}</b>} />)}
      </Group>
      <Group title="Com o cliente" count={waiting.length} empty="Nenhum cronograma aguardando o cliente.">
        {waiting.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} detail={r.plan_sent_at ? `enviado ${relTime(r.plan_sent_at)}` : undefined} tone="mute" right={<span className="num text-mute">{r.ok}/{r.total}</span>} />)}
      </Group>
      <Group title="A fazer" count={todo.length} empty="Todos os cronogramas já saíram.">
        {todo.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} detail={r.total ? `${r.total} conteúdos` : "ainda sem conteúdos"} tone="bad" />)}
      </Group>
      <Group title="Aprovados" count={done.length} empty="Nenhum aprovado ainda.">
        {done.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} detail={r.plan_approved_by ? `por ${r.plan_approved_by}` : undefined} tone="ok" />)}
      </Group>
    </>
  );
}

export default function Page() {
  return <Shell><Planos /></Shell>;
}
