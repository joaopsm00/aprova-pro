"use client";
import { useEffect, useMemo, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { MONTHS } from "@/lib/dates";
import { avgHours, countBy, deliveriesByClient, fmtHours } from "@/lib/relatorios";

type Cli = { id: string; name: string; color: string };
type Mem = { user_id: string; email: string; name: string | null };
type Del = { id: string; client_id: string; sent_at: string | null; approved_at: string | null; plan_sent_at: string | null; plan_approved_at: string | null };
type P = { client_id: string; scheduled_at: string | null; posted: boolean; ig_media_id: string | null; publish_error: string | null; adjust_count: number; approval_at: string | null };
type T = { id: string; due_at: string | null; due_has_time: boolean; completed_at: string | null; column_id: string; task_assignees: { user_id: string }[] };
type Ev = { client_id: string; kind: string };

const who = (m?: Mem) => (m ? m.name?.trim() || m.email.split("@")[0] : "Sem responsável");

function Bars({ rows, tone = "bg-accent" }: { rows: { label: string; value: number; extra?: string; color?: string }[]; tone?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-mute">Nada no período.</p>;
  return (
    <ul className="grid gap-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <span className="truncate">{r.color && <span style={{ color: r.color }}>● </span>}{r.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-paper"><span className={`block h-full rounded-full ${tone}`} style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="num text-right font-semibold">{r.value}{r.extra && <span className="ml-1 text-xs font-normal text-mute">{r.extra}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Relatórios do mês: produtividade, atrasos, entregas por cliente, tempo de aprovação, ajustes e falhas. */
function Reports() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [clients, setClients] = useState<Cli[]>([]);
  const [members, setMembers] = useState<Mem[]>([]);
  const [dels, setDels] = useState<Del[]>([]);
  const [posts, setPosts] = useState<P[]>([]);
  const [done, setDone] = useState<T[]>([]);
  const [open, setOpen] = useState<T[]>([]);
  const [evs, setEvs] = useState<Ev[]>([]);
  const [loading, setLoading] = useState(true);

  const [y, mo] = month.split("-").map(Number);
  const from = new Date(Date.UTC(y, mo - 1, 1, 3)).toISOString();
  const to = new Date(Date.UTC(y, mo, 1, 3)).toISOString();

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [c, m, d, p, td, cols, to2, ev] = await Promise.all([
        supabase.from("clients").select("id,name,color").order("name"),
        supabase.from("members").select("user_id,email,name"),
        supabase.from("deliveries").select("id,client_id,sent_at,approved_at,plan_sent_at,plan_approved_at").or(`and(sent_at.gte.${from},sent_at.lt.${to}),and(plan_sent_at.gte.${from},plan_sent_at.lt.${to})`),
        supabase.from("posts").select("client_id,scheduled_at,posted,ig_media_id,publish_error,adjust_count,approval_at").gte("scheduled_at", from).lt("scheduled_at", to),
        supabase.from("tasks").select("id,due_at,due_has_time,completed_at,column_id,task_assignees(user_id)").gte("completed_at", from).lt("completed_at", to),
        supabase.from("task_columns").select("id,role"),
        supabase.from("tasks").select("id,due_at,due_has_time,completed_at,column_id,task_assignees(user_id)").is("completed_at", null).not("due_at", "is", null).lt("due_at", new Date().toISOString()),
        supabase.from("client_events").select("client_id,kind").gte("created_at", from).lt("created_at", to).in("kind", ["adjust", "plan_adjust"]),
      ]);
      const doneCols = new Set(((cols.data as { id: string; role: string | null }[]) || []).filter((x) => x.role === "concluido").map((x) => x.id));
      setClients((c.data as Cli[]) || []); setMembers((m.data as Mem[]) || []); setDels((d.data as Del[]) || []);
      setPosts((p.data as P[]) || []); setDone((td.data as T[]) || []);
      setOpen(((to2.data as T[]) || []).filter((t) => !doneCols.has(t.column_id)));
      setEvs((ev.data as Ev[]) || []);
      setLoading(false);
    })();
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const mem = (id: string) => members.find((m) => m.user_id === id);
  const cli = (id: string) => clients.find((c) => c.id === id);
  const assignees = (t: T) => (t.task_assignees.length ? t.task_assignees.map((a) => a.user_id) : ["—"]);

  const doneBy = useMemo(() => [...countBy(done, assignees)].map(([k, v]) => ({ label: k === "—" ? "Sem responsável" : who(mem(k)), value: v })).sort((a, b) => b.value - a.value), [done, members]); // eslint-disable-line react-hooks/exhaustive-deps
  const lateBy = useMemo(() => [...countBy(open, assignees)].map(([k, v]) => ({ label: k === "—" ? "Sem responsável" : who(mem(k)), value: v })).sort((a, b) => b.value - a.value), [open, members]); // eslint-disable-line react-hooks/exhaustive-deps
  const byClient = useMemo(() => [...deliveriesByClient(posts)].map(([k, v]) => ({ id: k, ...v })).sort((a, b) => b.planned - a.planned), [posts]);
  const adjBy = useMemo(() => [...countBy(evs, (e) => [e.client_id])].map(([k, v]) => ({ label: cli(k)?.name || "—", color: cli(k)?.color, value: v })).sort((a, b) => b.value - a.value), [evs, clients]); // eslint-disable-line react-hooks/exhaustive-deps
  const planTime = avgHours(dels.map((d) => [d.plan_sent_at, d.plan_approved_at]));
  const finalTime = avgHours(dels.map((d) => [d.sent_at, d.approved_at]));
  const planned = posts.length, published = posts.filter((p) => p.ig_media_id || p.posted).length, failed = posts.filter((p) => !p.ig_media_id && !p.posted && p.publish_error).length;
  const approved = posts.filter((p) => p.approval_at);
  const firstPass = approved.length ? Math.round((approved.filter((p) => p.adjust_count === 0).length / approved.length) * 100) : null;

  const shift = (n: number) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="title-wide text-[clamp(30px,4.4vw,44px)]">Relatórios</h1>
          <p className="text-sm text-mute">Publicado conta só o que saiu de fato no Instagram (ou foi marcado como postado), não o que está agendado.</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => shift(-1)} aria-label="Mês anterior">←</button>
          <span className="min-w-36 text-center font-bold">{MONTHS[mo - 1]} <span className="num">{y}</span></span>
          <button className="btn" onClick={() => shift(1)} aria-label="Próximo mês">→</button>
        </div>
      </div>
      {loading && <p className="mt-4 text-sm text-mute">Carregando…</p>}

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { v: `${published}/${planned}`, l: "publicados / planejados no mês" },
          { v: String(failed), l: "falhas de publicação", bad: failed > 0 },
          { v: fmtHours(planTime), l: "tempo médio para aprovar o cronograma" },
          { v: fmtHours(finalTime), l: "tempo médio para a aprovação final" },
          { v: firstPass == null ? "—" : `${firstPass}%`, l: "aprovados sem nenhum ajuste" },
        ].map((k) => (
          <div key={k.l} className="card p-4">
            <p className={`num text-2xl font-extrabold ${k.bad ? "text-bad" : ""}`}>{k.v}</p>
            <p className="mt-1 text-xs text-mute">{k.l}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-bold">Demandas concluídas por pessoa</h2>
          <p className="mb-4 text-xs text-mute">Concluídas no mês. Demanda com duas pessoas conta para as duas.</p>
          <Bars rows={doneBy} tone="bg-ok" />
        </section>
        <section className="card p-5">
          <h2 className="font-bold">Demandas atrasadas agora</h2>
          <p className="mb-4 text-xs text-mute">Abertas com prazo vencido, por responsável.</p>
          <Bars rows={lateBy} tone="bg-bad" />
        </section>
        <section className="card p-5">
          <h2 className="font-bold">Entregas por cliente</h2>
          <p className="mb-4 text-xs text-mute">Posts com data no mês: publicados de planejados.</p>
          {byClient.length ? (
            <ul className="grid gap-2.5">
              {byClient.map((r) => (
                <li key={r.id} className="text-sm">
                  <div className="flex justify-between gap-2"><span className="truncate"><span style={{ color: cli(r.id)?.color }}>● </span>{cli(r.id)?.name}</span>
                    <span className="num font-semibold">{r.published}/{r.planned}{r.failed ? <span className="ml-1 text-xs text-bad">{r.failed} falha{r.failed > 1 ? "s" : ""}</span> : null}</span></div>
                  <span className="mt-1 block h-2 overflow-hidden rounded-full bg-paper"><span className="block h-full rounded-full bg-ok" style={{ width: `${(r.published / Math.max(1, r.planned)) * 100}%` }} /></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-mute">Nada no período.</p>}
        </section>
        <section className="card p-5">
          <h2 className="font-bold">Pedidos de ajuste por cliente</h2>
          <p className="mb-4 text-xs text-mute">No cronograma e na aprovação final, feitos no mês.</p>
          <Bars rows={adjBy} tone="bg-warn" />
        </section>
      </div>
    </div>
  );
}

export default function Page() {
  return <Shell><Reports /></Shell>;
}
