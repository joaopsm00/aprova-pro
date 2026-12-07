"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { ClientRow, Group, StageHeader } from "@/components/StageList";
import { supabase, type Client, type Delivery } from "@/lib/supabase";
import { relTime } from "@/lib/dates";

type Row = Delivery & { client: Client; ok: number; adj: number; total: number };

/** Aprovação · todos os clientes: entregas com o cliente, com ajuste e em preparo. */
function Aprovacoes() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    (async () => {
      const [{ data: ds }, { data: cs }] = await Promise.all([
        supabase.from("deliveries").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("clients").select("*").eq("archived", false),
      ]);
      const clients = new Map(((cs as Client[]) || []).map((c) => [c.id, c]));
      const dels = ((ds as Delivery[]) || []).filter((d) => clients.has(d.client_id) && (d.status !== "aprovado" || (d.approved_at && Date.now() - new Date(d.approved_at).getTime() < 14 * 86400000)));
      const { data: ps } = dels.length
        ? await supabase.from("posts").select("delivery_id,approval").in("delivery_id", dels.map((d) => d.id))
        : { data: [] };
      const byD = new Map<string, { ok: number; adj: number; total: number }>();
      ((ps as { delivery_id: string; approval: string }[]) || []).forEach((p) => {
        const m = byD.get(p.delivery_id) || { ok: 0, adj: 0, total: 0 };
        m.total++; if (p.approval === "aprovado") m.ok++; if (p.approval === "ajuste") m.adj++;
        byD.set(p.delivery_id, m);
      });
      setRows(dels.map((d) => ({ ...d, client: clients.get(d.client_id)!, ...(byD.get(d.id) || { ok: 0, adj: 0, total: 0 }) })));
    })();
  }, []);

  if (!rows) return <div className="h-64 animate-pulse rounded-2xl bg-card" />;
  const sent = rows.filter((r) => r.status === "enviado");
  const adj = sent.filter((r) => r.adj > 0);
  const waiting = sent.filter((r) => r.adj === 0);
  // em preparo: cronograma aprovado (ou dispensado) e ainda não enviada
  const prep = rows.filter((r) => r.status === "rascunho" && (r.plan_status === "aprovado" || r.plan_status === "dispensado"));
  const done = rows.filter((r) => r.status === "aprovado");
  const href = (r: Row) => `/entregas/${r.id}?etapa=aprovacao`;

  return (
    <>
      <StageHeader kicker="Aprovação · todos os clientes" title="Aprovações" sub="Conteúdo pronto que está ou vai para o cliente." />
      <Group title="Cliente pediu ajuste" count={adj.length} empty="Nenhum ajuste pendente.">
        {adj.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} tone="warn" right={<b className="text-warn">{r.adj} ajuste{r.adj > 1 ? "s" : ""}</b>} />)}
      </Group>
      <Group title="Aguardando o cliente" count={waiting.length} empty="Nenhuma entrega aguardando.">
        {waiting.map((r) => {
          const old = r.sent_at && Date.now() - new Date(r.sent_at).getTime() > 48 * 3600000;
          return <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} detail={r.sent_at ? `enviada ${relTime(r.sent_at)}` : undefined} tone={old ? "bad" : "mute"} right={<span className="num text-mute">{r.ok}/{r.total}</span>} />;
        })}
      </Group>
      <Group title="Em preparo" count={prep.length} empty="Nada sendo preparado.">
        {prep.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} detail={`${r.total} posts`} tone="mute" />)}
      </Group>
      <Group title="Aprovadas nos últimos 14 dias" count={done.length} empty="Nenhuma ainda.">
        {done.map((r) => <ClientRow key={r.id} href={href(r)} client={r.client} title={r.title} detail={r.approved_by ? `por ${r.approved_by}` : undefined} tone="ok" />)}
      </Group>
    </>
  );
}

export default function Page() {
  return <Shell><Aprovacoes /></Shell>;
}
