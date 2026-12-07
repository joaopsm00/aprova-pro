"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Shell, { eventText } from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { WEEKDAYS, fmtDate, fmtTime, relTime } from "@/lib/dates";
import { TASK_SELECT, isLate, spDay, type Column, type Task } from "@/lib/tasks";

type C = { id: string; name: string; color: string };
type Ev = { id: string; kind: string; name: string | null; detail: string | null; delivery_id: string; client_id: string; created_at: string };

/** Hoje: o que é meu (atrasado, hoje, esta semana) e o que o cliente respondeu. */
function Hoje() {
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [cols, setCols] = useState<Column[]>([]);
  const [clients, setClients] = useState<Map<string, C>>(new Map());
  const [events, setEvents] = useState<(Ev & { title: string })[]>([]);

  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user?.id || "";
      const since = new Date(Date.now() - 3 * 86400000).toISOString();
      const [m, t, c, cl, ev] = await Promise.all([
        supabase.from("members").select("name,email").eq("user_id", uid).maybeSingle(),
        supabase.from("tasks").select(TASK_SELECT),
        supabase.from("task_columns").select("id,name,color,position,role").order("position"),
        supabase.from("clients").select("id,name,color"),
        supabase.from("client_events").select("id,kind,name,detail,delivery_id,client_id,created_at").neq("kind", "view").gte("created_at", since).order("created_at", { ascending: false }).limit(8),
      ]);
      const nm = (m.data?.name || m.data?.email?.split("@")[0] || "").split(" ")[0];
      setMe({ id: uid, name: nm });
      setCols((c.data as Column[]) || []);
      setClients(new Map(((cl.data as C[]) || []).map((x) => [x.id, x])));
      setTasks(((t.data as unknown as Task[]) || []).filter((x) => x.task_assignees.some((a) => a.user_id === uid)));
      const evs = (ev.data as Ev[]) || [];
      const ids = [...new Set(evs.map((e) => e.delivery_id))];
      const { data: ds } = ids.length ? await supabase.from("deliveries").select("id,title").in("id", ids) : { data: [] };
      const titles = new Map(((ds as { id: string; title: string }[]) || []).map((d) => [d.id, d.title]));
      setEvents(evs.map((e) => ({ ...e, title: titles.get(e.delivery_id) || "" })));
    })();
  }, []);

  if (!tasks || !me) return <div className="h-72 animate-pulse rounded-2xl bg-card" />;
  const done = new Set(cols.filter((c) => c.role === "concluido").map((c) => c.id));
  const open = tasks.filter((t) => !done.has(t.column_id));
  const today = spDay(new Date().toISOString());
  const week = spDay(new Date(Date.now() + 7 * 86400000).toISOString());
  const late = open.filter((t) => isLate(t)).sort((a, b) => a.due_at!.localeCompare(b.due_at!));
  const now = open.filter((t) => t.due_at && !isLate(t) && spDay(t.due_at) === today).sort((a, b) => a.due_at!.localeCompare(b.due_at!));
  const soon = open.filter((t) => t.due_at && spDay(t.due_at) > today && spDay(t.due_at) <= week).sort((a, b) => a.due_at!.localeCompare(b.due_at!));
  const noDue = open.filter((t) => !t.due_at);
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const d = new Date();

  const Row = ({ t, when }: { t: Task; when: string }) => {
    const c = t.client_id ? clients.get(t.client_id) : null;
    const col = cols.find((x) => x.id === t.column_id);
    return (
      <Link href={`/demandas?d=${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: c?.color || "var(--color-line)" }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{t.title}</span>
          <span className="block truncate text-xs text-mute">{c?.name || "Interna"}{col ? ` · ${col.name}` : ""}</span>
        </span>
        <span className={`num shrink-0 text-sm font-semibold ${isLate(t) ? "text-bad" : "text-mute"}`}>{when}</span>
      </Link>
    );
  };
  const Section = ({ title, list, when, empty, tone }: { title: string; list: Task[]; when: (t: Task) => string; empty?: string; tone?: string }) => (
    <section className="mt-7">
      <h2 className={`text-sm font-extrabold ${tone || ""}`}>{title} <span className="font-semibold text-mute">{list.length}</span></h2>
      {list.length === 0 ? (empty ? <p className="mt-2 text-sm text-mute">{empty}</p> : null)
        : <div className="card mt-2 divide-y divide-line overflow-hidden">{list.map((t) => <Row key={t.id} t={t} when={when(t)} />)}</div>}
    </section>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <p className="text-sm text-mute">{WEEKDAYS[d.getDay()]}, {d.getDate()}/{String(d.getMonth() + 1).padStart(2, "0")}</p>
      <h1 className="title-wide mt-1 text-[clamp(30px,5vw,44px)]">{hello}{me.name ? `, ${me.name}` : ""}</h1>
      <p className="mt-1 text-[15px] text-mute">
        {now.length + late.length === 0 ? "Nada vence hoje." : <>{now.length} para hoje{late.length > 0 && <> · <b className="text-bad">{late.length} atrasada{late.length > 1 ? "s" : ""}</b></>}</>}
      </p>

      {late.length > 0 && <Section title="Atrasadas" tone="text-bad" list={late} when={(t) => fmtDate(t.due_at)} />}
      <Section title="Hoje" list={now} when={(t) => (t.due_has_time ? fmtTime(t.due_at!) : "hoje")} empty="Nada com prazo para hoje." />
      <Section title="Próximos 7 dias" list={soon} when={(t) => `${WEEKDAYS[new Date(t.due_at!).getDay()].slice(0, 3)} ${fmtDate(t.due_at)}`} empty="Semana livre por enquanto." />
      {noDue.length > 0 && <Section title="Sem prazo" list={noDue} when={() => ""} />}

      <section className="mt-9">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-extrabold">O cliente respondeu</h2>
          <Link href="/avisos" className="text-sm font-semibold text-accent">Ver avisos</Link>
        </div>
        {events.length === 0 ? <p className="mt-2 text-sm text-mute">Nenhuma resposta nos últimos 3 dias.</p> : (
          <div className="card mt-2 divide-y divide-line overflow-hidden">
            {events.map((e) => {
              const c = clients.get(e.client_id);
              const t = eventText(e.kind, e.name, c?.name || "", e.title, e.detail);
              return (
                <Link key={e.id} href={`/entregas/${e.delivery_id}${e.kind.startsWith("plan") ? "?aba=roteiro" : "?aba=aprovacao"}`} className="flex items-start gap-3 px-4 py-3 hover:bg-paper">
                  <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${t.tone === "ok" ? "bg-ok" : t.tone === "adj" ? "bg-warn" : "bg-accent"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{t.text}</span>
                    <span className="block truncate text-xs text-mute">{t.sub}</span>
                  </span>
                  <span className="shrink-0 text-xs text-mute">{relTime(e.created_at)}</span>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return <Shell><Hoje /></Shell>;
}
