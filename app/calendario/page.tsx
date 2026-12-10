"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Shell from "@/components/Shell";
import { supabase, type Kind } from "@/lib/supabase";
import { MONTHS, WEEKDAYS, addDays, fmtDate, fmtTime, mondayOf } from "@/lib/dates";
import { KIND_LABEL } from "@/lib/drive";
import { spDay } from "@/lib/tasks";
import { STATUS_FILTERS, postStatus, type DelLite, type PostStatus } from "@/lib/calendario";

type Cli = { id: string; name: string; color: string };
type Mem = { user_id: string; email: string; name: string | null };
type Del = DelLite & { id: string; client_id: string; title: string; sent_at: string | null; plan_sent_at: string | null };
type P = { id: string; client_id: string; delivery_id: string; kind: Kind; number: number; title: string | null; scheduled_at: string;
  approval: "pendente" | "aprovado" | "ajuste"; posted: boolean; ig_media_id: string | null; auto_publish: boolean; publish_error: string | null };
type T = { id: string; title: string; client_id: string | null; post_id: string | null; due_at: string; due_has_time: boolean; completed_at: string | null; task_assignees: { user_id: string }[] };

type R = { id: string; filmmaker: string; starts_at: string; ends_at: string; place: string | null; status: "livre" | "reservado" | "confirmado"; client_id: string | null; delivery_id: string | null };

type Item =
  | { type: "post"; at: string; p: P; st: PostStatus }
  | { type: "task"; at: string; t: T }
  | { type: "rec"; at: string; r: R };

const itemKey = (it: Item) => it.type + (it.type === "post" ? it.p.id : it.type === "task" ? it.t.id : it.r.id);

const TONE: Record<PostStatus["tone"], string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", accent: "bg-accent", mute: "bg-mute" };
const memberName = (m?: Mem) => (m ? m.name?.trim() || m.email.split("@")[0] : "—");

/** Calendário da agência: posts de todos os clientes, prazos das demandas e aprovações pendentes. Só leitura. */
function Calendar() {
  const today = spDay(new Date().toISOString());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const [clients, setClients] = useState<Cli[]>([]);
  const [members, setMembers] = useState<Mem[]>([]);
  const [dels, setDels] = useState<Del[]>([]);
  const [posts, setPosts] = useState<P[]>([]);
  const [tasks, setTasks] = useState<T[]>([]);
  const [fClient, setFClient] = useState("");
  const [fWho, setFWhoRaw] = useState("");
  const [me, setMe] = useState("");
  // Cada pessoa abre o calendário no próprio filtro; a escolha fica salva neste navegador.
  const setFWho = (v: string) => { setFWhoRaw(v); try { localStorage.setItem("cal-who", v || "all"); } catch {} };
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const id = data.user?.id || "";
      setMe(id);
      let saved: string | null = null;
      try { saved = localStorage.getItem("cal-who"); } catch {}
      setFWhoRaw(saved === "all" ? "" : saved || id);
    });
  }, []);
  const [fStatus, setFStatus] = useState("");
  const [showPosts, setShowPosts] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [recs, setRecs] = useState<R[]>([]);
  const [showRecs, setShowRecs] = useState(true);
  const [loading, setLoading] = useState(true);

  const [y, mo] = month.split("-").map(Number);
  const gridStart = mondayOf(`${month}-01`);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const weeks = days[35].slice(0, 7) === month ? 6 : 5;

  useEffect(() => {
    (async () => {
      setLoading(true);
      const from = new Date(`${gridStart}T00:00:00-03:00`).toISOString();
      const to = new Date(`${addDays(gridStart, 42)}T00:00:00-03:00`).toISOString();
      const [c, m, d, p, t, r] = await Promise.all([
        supabase.from("clients").select("id,name,color").eq("archived", false).order("name"),
        supabase.from("members").select("user_id,email,name"),
        supabase.from("deliveries").select("id,client_id,title,status,plan_status,sent_at,plan_sent_at"),
        supabase.from("posts").select("id,client_id,delivery_id,kind,number,title,scheduled_at,approval,posted,ig_media_id,auto_publish,publish_error").gte("scheduled_at", from).lt("scheduled_at", to),
        supabase.from("tasks").select("id,title,client_id,post_id,due_at,due_has_time,completed_at,task_assignees(user_id)").gte("due_at", from).lt("due_at", to),
        supabase.from("recording_slots").select("id,filmmaker,starts_at,ends_at,place,status,client_id,delivery_id").neq("status", "livre").gte("starts_at", from).lt("starts_at", to),
      ]);
      setRecs((r.data as R[]) || []);
      setClients((c.data as Cli[]) || []); setMembers((m.data as Mem[]) || []); setDels((d.data as Del[]) || []);
      setPosts((p.data as P[]) || []); setTasks((t.data as T[]) || []);
      setLoading(false);
    })();
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const delOf = useMemo(() => new Map(dels.map((d) => [d.id, d])), [dels]);
  const postWho = useMemo(() => {
    const m = new Map<string, string[]>();
    tasks.forEach((t) => { if (t.post_id) m.set(t.post_id, t.task_assignees.map((a) => a.user_id)); });
    return m;
  }, [tasks]);

  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>();
    const push = (k: string, it: Item) => m.set(k, [...(m.get(k) || []), it]);
    if (showPosts) for (const p of posts) {
      if (fClient && p.client_id !== fClient) continue;
      if (fWho && !(postWho.get(p.id) || []).includes(fWho)) continue;
      const st = postStatus(p, delOf.get(p.delivery_id));
      if (fStatus && st.key !== fStatus) continue;
      push(spDay(p.scheduled_at), { type: "post", at: p.scheduled_at, p, st });
    }
    if (showTasks && !fStatus) for (const t of tasks) {
      if (fClient && t.client_id !== fClient) continue;
      if (fWho && !t.task_assignees.some((a) => a.user_id === fWho)) continue;
      push(spDay(t.due_at), { type: "task", at: t.due_at, t });
    }
    if (showRecs && !fStatus) for (const r of recs) {
      if (fClient && r.client_id !== fClient) continue;
      if (fWho && r.filmmaker !== fWho) continue;
      push(spDay(r.starts_at), { type: "rec", at: r.starts_at, r });
    }
    for (const v of m.values()) v.sort((a, b) => a.at.localeCompare(b.at));
    return m;
  }, [posts, tasks, recs, delOf, postWho, fClient, fWho, fStatus, showPosts, showTasks, showRecs]);

  const pending = dels.filter((d) => (d.status === "enviado" || d.plan_status === "enviado") && (!fClient || d.client_id === fClient));
  const client = (id: string | null) => clients.find((c) => c.id === id);
  const shift = (n: number) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const selItems = byDay.get(sel) || [];

  const Chip = ({ it, big = false }: { it: Item; big?: boolean }) => {
    if (it.type === "post") {
      const c = client(it.p.client_id);
      return (
        <Link href={`/entregas/${it.p.delivery_id}#post-${it.p.id}`} title={`${c?.name} · ${KIND_LABEL[it.p.kind]} ${it.p.number} · ${it.st.label}`}
          className={`flex min-w-0 items-center gap-1.5 overflow-hidden rounded-md bg-paper px-1.5 hover:bg-line ${big ? "py-2 text-sm" : "py-0.5 text-[11px]"}`}>
          <span className={`size-1.5 shrink-0 rounded-full ${TONE[it.st.tone]}`} />
          <span className={`num shrink-0 text-mute ${big ? "" : "hidden"}`}>{fmtTime(it.at)}</span>
          <span className="min-w-0 truncate"><span style={{ color: c?.color }}>●</span> {big ? `${c?.name} · ` : ""}{KIND_LABEL[it.p.kind]} {it.p.number}{big ? ` · ${it.st.label}` : ""}</span>
        </Link>
      );
    }
    if (it.type === "rec") {
      const r = it.r; const c = client(r.client_id);
      const who = memberName(members.find((m) => m.user_id === r.filmmaker));
      const ok = r.status === "confirmado";
      return (
        <Link href={r.delivery_id ? `/entregas/${r.delivery_id}` : "/gravacoes"} title={`Gravação · ${c?.name || ""} · ${fmtTime(r.starts_at)}–${fmtTime(r.ends_at)} · ${who} · ${ok ? "confirmada" : "aguardando confirmar"}`}
          className={`flex min-w-0 items-center gap-1.5 overflow-hidden rounded-md border px-1.5 hover:border-mute ${ok ? "border-accent/50 bg-accent/10" : "border-dashed border-warn/60"} ${big ? "py-2 text-sm" : "py-0.5 text-[11px]"}`}>
          <span className="shrink-0">🎥</span>
          <span className={`num shrink-0 text-mute ${big ? "" : "hidden"}`}>{fmtTime(r.starts_at)}–{fmtTime(r.ends_at)}</span>
          <span className="min-w-0 truncate">{c?.name || "Gravação"}{big ? ` · ${who}${r.place ? ` · ${r.place}` : ""} · ${ok ? "confirmada" : "aguardando confirmar"}` : ""}</span>
        </Link>
      );
    }
    const done = !!it.t.completed_at;
    const late = !done && (it.t.due_has_time ? it.at < new Date().toISOString() : spDay(it.at) < today);
    return (
      <Link href={`/demandas?d=${it.t.id}`} title={`Prazo: ${it.t.title}`}
        className={`flex min-w-0 items-center gap-1.5 overflow-hidden rounded-md border px-1.5 hover:border-mute ${late ? "border-bad/50 text-bad" : "border-line"} ${done ? "line-through opacity-60" : ""} ${big ? "py-2 text-sm" : "py-0.5 text-[11px]"}`}>
        <span className="shrink-0">⏱</span>
        {it.t.due_has_time && <span className="num shrink-0 text-mute">{fmtTime(it.at)}</span>}
        <span className="min-w-0 truncate">{it.t.title}{big && it.t.task_assignees.length ? ` · ${it.t.task_assignees.map((a) => memberName(members.find((m) => m.user_id === a.user_id))).join(", ")}` : ""}</span>
      </Link>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="title-wide text-[clamp(30px,4.4vw,44px)]">Calendário</h1>
          <p className="text-sm text-mute">Posts de todos os clientes, gravações marcadas e prazos das demandas. Para mudar uma data, abra o post ou a demanda.</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => shift(-1)} aria-label="Mês anterior">←</button>
          <span className="min-w-36 text-center font-bold">{MONTHS[mo - 1]} <span className="num">{y}</span></span>
          <button className="btn" onClick={() => shift(1)} aria-label="Próximo mês">→</button>
          <button className="btn" onClick={() => { setMonth(today.slice(0, 7)); setSel(today); }}>Hoje</button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select aria-label="Cliente" className="field w-auto" value={fClient} onChange={(e) => setFClient(e.target.value)}>
          <option value="">Todos os clientes</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Responsável" className="field w-auto" value={fWho} onChange={(e) => setFWho(e.target.value)}>
          <option value="">Toda a equipe</option>{[...members].sort((a, b) => (a.user_id === me ? -1 : b.user_id === me ? 1 : 0)).map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === me ? `Minhas (${memberName(m)})` : memberName(m)}</option>)}
        </select>
        <select aria-label="Situação do post" className="field w-auto" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
          <option value="">Qualquer situação</option>{STATUS_FILTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <label className="ml-1 flex items-center gap-1.5 text-sm"><input type="checkbox" checked={showPosts} onChange={(e) => setShowPosts(e.target.checked)} /> Posts</label>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={showTasks} onChange={(e) => setShowTasks(e.target.checked)} /> Prazos</label>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={showRecs} onChange={(e) => setShowRecs(e.target.checked)} /> Gravações</label>
        {loading && <span className="text-sm text-mute">Carregando…</span>}
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="card overflow-hidden">
          <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] border-b border-line text-center text-xs font-semibold text-mute">
            {[1, 2, 3, 4, 5, 6, 0].map((w) => <span key={w} className="py-2">{WEEKDAYS[w].slice(0, 3)}</span>)}
          </div>
          <div className="grid grid-cols-[repeat(7,minmax(0,1fr))]">
            {days.slice(0, weeks * 7).map((k) => {
              const items = byDay.get(k) || [];
              const out = k.slice(0, 7) !== month;
              return (
                <div key={k} onClick={() => setSel(k)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") setSel(k); }}
                  className={`min-h-28 min-w-0 overflow-hidden cursor-pointer border-b border-r border-line p-1.5 text-left ${out ? "opacity-40" : ""} ${sel === k ? "bg-accent/5 ring-1 ring-inset ring-accent/40" : "hover:bg-paper/50"}`}>
                  <span className={`num inline-grid size-6 place-items-center rounded-full text-xs font-bold ${k === today ? "bg-accent text-[#1a0d00]" : ""}`}>{Number(k.slice(8))}</span>
                  <div className="mt-1 hidden min-w-0 grid-cols-1 gap-0.5 sm:grid">
                    {items.slice(0, 3).map((it) => <Chip key={itemKey(it)} it={it} />)}
                    {items.length > 3 && <span className="px-1.5 text-[11px] font-semibold text-mute">+{items.length - 3}</span>}
                  </div>
                  {items.length > 0 && <span className="mt-1 block text-center text-[11px] font-bold text-accent sm:hidden">{items.length}</span>}
                </div>
              );
            })}
          </div>
        </div>

        <aside className="grid content-start gap-4">
          <section className="card p-4">
            <h2 className="font-bold">{fmtDate(`${sel}T12:00:00-03:00`)}</h2>
            <div className="mt-3 grid gap-1.5">
              {selItems.map((it) => <Chip key={itemKey(it)} it={it} big />)}
              {!selItems.length && <p className="text-sm text-mute">Nada neste dia.</p>}
            </div>
          </section>
          <section className="card p-4">
            <h2 className="font-bold">Aprovações pendentes</h2>
            <ul className="mt-2 grid gap-2 text-sm">
              {pending.map((d) => (
                <li key={d.id}>
                  <Link className="hover:underline" href={`/entregas/${d.id}`}>
                    <span style={{ color: client(d.client_id)?.color }}>●</span> <b>{client(d.client_id)?.name}</b> · {d.title}
                  </Link>
                  <span className="block text-xs text-mute">{d.plan_status === "enviado" ? `Cronograma enviado ${d.plan_sent_at ? fmtDate(d.plan_sent_at) : ""}` : `Aprovação final enviada ${d.sent_at ? fmtDate(d.sent_at) : ""}`}</span>
                </li>
              ))}
              {!pending.length && <li className="text-mute">Nenhuma aprovação esperando o cliente.</li>}
            </ul>
          </section>
          <section className="card p-4 text-xs text-mute">
            <p className="font-semibold text-ink">Legenda</p>
            <ul className="mt-2 grid gap-1">
              <li><span className="mr-1.5 inline-block size-2 rounded-full bg-mute" />Planejado ou em produção</li>
              <li><span className="mr-1.5 inline-block size-2 rounded-full bg-warn" />Esperando o cliente</li>
              <li><span className="mr-1.5 inline-block size-2 rounded-full bg-bad" />Ajuste ou falha</li>
              <li><span className="mr-1.5 inline-block size-2 rounded-full bg-ok" />Aprovado ou publicado</li>
              <li><span className="mr-1.5 inline-block size-2 rounded-full bg-accent" />Agendado no Instagram</li>
              <li>🎥 Gravação (tracejada = aguardando confirmar)</li>
              <li>⏱ Prazo de demanda</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function Page() {
  return <Shell><Calendar /></Shell>;
}
