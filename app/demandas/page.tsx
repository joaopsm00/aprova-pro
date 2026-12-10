"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Avatar from "@/components/Avatar";
import TaskDetail from "@/components/TaskDetail";
import { Calendar } from "@/components/DateInput";
import TaskSettings from "@/components/TaskSettings";
import TaskCalendar, { type CalPost } from "@/components/TaskCalendar";
import { supabase, getMe } from "@/lib/supabase";
import { fmtDate, fmtTime, localParts, toIso } from "@/lib/dates";
import { coverOf, thumb } from "@/lib/drive";
import { useDrag } from "@/lib/useDrag";
import {
  APPROVAL_CHIP, EMPTY_FILTERS, PRIORITIES, TASK_SELECT, activeCount, byPosition, initials, isLate, loadSaved, matches, memberName, positionAt, store,
  type Board, type ClientLite, type Column, type DueFilter, type Filters, type Label, type LabelGroup, type Member, type Task,
} from "@/lib/tasks";
import Sheet from "@/components/Sheet";
import NewTaskSheet from "@/components/NewTaskSheet";

type SavedView = { name: string; f: Filters };
type View = "quadro" | "calendario";

const DUE: { v: DueFilter; label: string }[] = [
  { v: "atrasadas", label: "Atrasadas" }, { v: "hoje", label: "Hoje" }, { v: "semana", label: "Próximos 7 dias" }, { v: "sem", label: "Sem prazo" },
];

function Demandas() {
  const router = useRouter();
  const params = useSearchParams();
  const [b, setB] = useState<Board | null>(null);
  const [posts, setPosts] = useState<CalPost[]>([]);
  const [f, setF] = useState<Filters>(EMPTY_FILTERS);
  const [views, setViews] = useState<SavedView[]>([]);
  const [view, setView] = useState<View>("quadro");
  const [panel, setPanel] = useState(false);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [mcol, setMcol] = useState<string | null>(null); // coluna aberta no celular
  const [moving, setMoving] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState("");
  const openId = params.get("d");
  // aberto pela barra de etapas: Produção de um cliente (e mês)
  const scopeClient = params.get("cliente");
  const scopeMonth = params.get("mes");
  const ready = useRef(false);

  const load = useCallback(async () => {
    const { data: u } = await getMe();
    const [c, g, l, m, cl, t, p] = await Promise.all([
      supabase.from("task_columns").select("id,name,color,position,role,start_kinds").order("position"),
      supabase.from("label_groups").select("id,name,position,exclusive").order("position"),
      supabase.from("labels").select("id,group_id,name,color,position").order("position"),
      supabase.from("members").select("*,cargo:cargos(scope)").order("created_at")
        .then((r) => (r.error ? supabase.from("members").select("*").order("created_at") : r)),
      supabase.from("clients").select("id,name,color,avatar_url").eq("archived", false).order("name"),
      supabase.from("tasks").select(TASK_SELECT).order("position"),
      supabase.from("posts").select("id,client_id,delivery_id,kind,number,title,scheduled_at")
        .gte("scheduled_at", new Date(Date.now() - 62 * 86400000).toISOString())
        .lte("scheduled_at", new Date(Date.now() + 120 * 86400000).toISOString()),
    ]);
    const firstErr = [c, g, l, m, cl, t].find((r) => r.error)?.error;
    if (firstErr) { setErr("Não deu para carregar as demandas. Atualize a página."); return; }
    setB({
      me: u.user?.id || "", columns: (c.data as Column[]) || [], groups: (g.data as LabelGroup[]) || [], labels: (l.data as Label[]) || [],
      members: (m.data as Member[]) || [], clients: (cl.data as ClientLite[]) || [], tasks: (t.data as unknown as Task[]) || [],
    });
    setPosts((p.data as CalPost[]) || []);
  }, []);

  // filtros e visão salvos por pessoa, neste aparelho
  useEffect(() => {
    if (!b?.me || ready.current) return;
    ready.current = true;
    // designer, editor e filmmaker abrem nas próprias demandas (dá para tirar o filtro)
    const mine = (b.members.find((m) => m.user_id === b.me) as { role?: string; cargo?: { scope: string } | null } | undefined);
    const onlyMine = mine?.role !== "owner" && mine?.cargo?.scope === "meu";
    setF(loadSaved(`demandas:f:${b.me}`, onlyMine ? { ...EMPTY_FILTERS, people: [b.me] } : EMPTY_FILTERS));
    setViews(loadSaved<{ v: SavedView[] }>(`demandas:views:${b.me}`, { v: [] }).v);
    const v = loadSaved<{ v: View }>(`demandas:view:${b.me}`, { v: "quadro" }).v;
    setView(v === "calendario" ? "calendario" : "quadro");
  }, [b?.me]);
  useEffect(() => { if (b?.me && ready.current) store(`demandas:f:${b.me}`, f); }, [f, b?.me]);
  useEffect(() => { if (b?.me && ready.current) store(`demandas:view:${b.me}`, { v: view }); }, [view, b?.me]);

  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout>;
    const ch = supabase.channel("tasks-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => { clearTimeout(t); t = setTimeout(load, 400); })
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [load]);

  const doneCols = useMemo(() => new Set((b?.columns || []).filter((c) => c.role === "concluido").map((c) => c.id)), [b?.columns]);
  const fx = useMemo(() => (scopeClient ? { ...f, clients: [scopeClient] } : f), [f, scopeClient]);
  const shown = useMemo(() => (b ? b.tasks.filter((t) => matches(t, fx, b.labels, doneCols)
    && (!scopeMonth || t.post?.delivery_id === scopeMonth || t.delivery_id === scopeMonth || (!t.post_id && !t.delivery_id))) : []), [b, fx, doneCols, scopeMonth]);

  const base = scopeClient ? `cliente=${scopeClient}${scopeMonth ? `&mes=${scopeMonth}` : ""}` : "";
  const open = (id: string | null) => router.replace(`/demandas?${[base, id ? `d=${id}` : ""].filter(Boolean).join("&")}`, { scroll: false });

  // soltar card: em coluna (data-drop="col:<id>") ou em dia do calendário (data-drop="day:yyyy-mm-dd")
  const { drag, start } = useDrag(async ({ id, target, y }) => {
    if (!b) return;
    const t = b.tasks.find((x) => x.id === id);
    if (!t) return;
    let patch: Partial<Task> = {};
    if (target.startsWith("col:")) {
      const col = target.slice(4);
      const others = b.tasks.filter((x) => x.column_id === col && x.id !== id && shown.includes(x)).sort(byPosition);
      const els = others.map((o) => document.querySelector<HTMLElement>(`[data-card="${o.id}"]`));
      let idx = others.length;
      for (let i = 0; i < els.length; i++) {
        const r = els[i]?.getBoundingClientRect();
        if (r && y < r.top + r.height / 2) { idx = i; break; }
      }
      patch = { column_id: col, position: positionAt(others, idx) };
    } else if (target.startsWith("day:")) {
      const day = target.slice(4);
      const time = t.due_at && t.due_has_time ? fmtTime(t.due_at) : "12:00";
      patch = { due_at: new Date(`${day}T${time}:00-03:00`).toISOString(), due_has_time: !!(t.due_at && t.due_has_time) };
    }
    if (!Object.keys(patch).length) return;
    setB({ ...b, tasks: b.tasks.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    const { error } = await supabase.from("tasks").update(patch).eq("id", id);
    if (error) { setErr("Não deu para mover. Tente de novo."); load(); }
  });

  const quickAdd = async (col: string, title: string) => {
    if (!b || !title.trim()) return;
    const last = b.tasks.filter((t) => t.column_id === col).sort(byPosition).at(-1);
    // já nasce com o filtro de pessoa/cliente ativo, para não sumir da tela
    const person = f.people.find((p) => p !== "none");
    const client = fx.clients.length === 1 && fx.clients[0] !== "none" ? fx.clients[0] : null;
    const { data, error } = await supabase.from("tasks")
      .insert({ title: title.trim().slice(0, 200), column_id: col, client_id: client, position: (last?.position ?? 0) + 1000 })
      .select("id").single();
    if (error || !data) { setErr("Não deu para criar a demanda."); return; }
    if (person) await supabase.from("task_assignees").insert({ task_id: data.id, user_id: person });
    await load();
    return data.id as string;
  };
  // edição rápida direto no card (responsável, prazo, prioridade)
  const patchTask = async (t: Task, patch: Partial<Task>) => {
    if (!b) return;
    setB({ ...b, tasks: b.tasks.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) });
    const { error } = await supabase.from("tasks").update(patch).eq("id", t.id);
    if (error) { setErr("Não deu para salvar. Tente de novo."); load(); }
  };
  const toggleWho = async (t: Task, uid: string) => {
    if (!b) return;
    const on = t.task_assignees.some((a) => a.user_id === uid);
    const next = on ? t.task_assignees.filter((a) => a.user_id !== uid) : [...t.task_assignees, { user_id: uid }];
    setB({ ...b, tasks: b.tasks.map((x) => (x.id === t.id ? { ...x, task_assignees: next } : x)) });
    const { error } = on
      ? await supabase.from("task_assignees").delete().eq("task_id", t.id).eq("user_id", uid)
      : await supabase.from("task_assignees").insert({ task_id: t.id, user_id: uid });
    if (error) { setErr("Não deu para salvar. Tente de novo."); load(); }
  };
  const moveTo = async (t: Task, col: string) => {
    if (!b || col === t.column_id) return;
    const top = b.tasks.filter((x) => x.column_id === col).sort(byPosition)[0];
    const patch = { column_id: col, position: (top?.position ?? 1000) - 1000 };
    setB({ ...b, tasks: b.tasks.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) });
    const { error } = await supabase.from("tasks").update(patch).eq("id", t.id);
    if (error) { setErr("Não deu para mover. Tente de novo."); load(); }
  };

  if (err && !b) return <p className="text-bad">{err}</p>;
  if (!b) return <div className="h-96 animate-pulse rounded-2xl bg-card" aria-busy="true" />;

  const n = activeCount(f);
  const mine = f.people.length === 1 && f.people[0] === b.me;
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const lateCount = b.tasks.filter((t) => isLate(t) && !doneCols.has(t.column_id)).length;
  const task = openId ? b.tasks.find((t) => t.id === openId) : null;
  const active = b.columns.find((c) => c.id === mcol) || b.columns[0];
  const activeList = shown.filter((t) => t.column_id === active?.id).sort(byPosition);

  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {scopeClient && <p className="text-xs font-semibold text-accent">Demandas deste cliente</p>}
          <h1 className="title-wide text-[clamp(28px,5vw,52px)]">Demandas</h1>
          <p className="mt-1 text-sm text-mute sm:mt-2 sm:text-[15px]">
            {shown.filter((t) => !doneCols.has(t.column_id)).length} abertas{n > 0 && " no filtro"}
            {lateCount > 0 && <> · <button className="font-semibold text-bad hover:underline" onClick={() => setF({ ...EMPTY_FILTERS, due: "atrasadas" })}>{lateCount} atrasada{lateCount > 1 ? "s" : ""}</button></>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-line bg-raised p-0.5" role="tablist" aria-label="Visão">
            {(["quadro", "calendario"] as View[]).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} aria-label={v === "quadro" ? "Quadro" : "Calendário"}
                className={`rounded-md px-2.5 py-1.5 text-sm font-semibold sm:px-3 ${view === v ? "bg-paper text-ink" : "text-mute hover:text-ink"}`}>
                <span className="sm:hidden">{v === "quadro" ? <BoardIcon /> : <CalIcon />}</span>
                <span className="hidden sm:inline">{v === "quadro" ? "Quadro" : "Calendário"}</span>
              </button>
            ))}
          </div>
          <button className="btn-pri hidden h-10 sm:inline-flex" onClick={() => setCreating(true)}>+ Nova demanda</button>
          <button className="btn size-10 px-0" onClick={() => setSettings(true)} aria-label="Personalizar colunas e marcadores" title="Personalizar">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
          </button>
        </div>
      </div>

      {/* Barra de filtros: atalhos sempre visíveis; o resto no painel */}
      <div className="-mx-4 mt-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:mt-6 sm:flex-wrap sm:overflow-visible sm:px-0" style={{ scrollbarWidth: "none" }}>
        <input className="field hidden h-10 w-56 py-0 sm:block" placeholder="Buscar demanda" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar demanda" />
        <button className="btn h-10 shrink-0" onClick={() => setPanel(true)} aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z" /></svg>
          Filtros{n > 0 && <span className="num rounded-full bg-accent px-1.5 text-xs font-bold text-[#120c06]">{n}</span>}
        </button>
        <Pill on={mine} onClick={() => setF({ ...f, people: mine ? [] : [b.me] })}>Minhas</Pill>
        <Pill on={f.due === "atrasadas"} onClick={() => setF({ ...f, due: f.due === "atrasadas" ? "" : "atrasadas" })}>Atrasadas</Pill>
        <Pill on={f.due === "semana"} onClick={() => setF({ ...f, due: f.due === "semana" ? "" : "semana" })}>Esta semana</Pill>
        {n > 0 && <button className="shrink-0 text-sm font-semibold text-mute hover:text-ink" onClick={() => setF(EMPTY_FILTERS)}>Limpar</button>}
        {views.map((v) => (
          <span key={v.name} className="inline-flex shrink-0 items-center rounded-full border border-line bg-raised text-sm">
            <button className="py-1.5 pl-3 pr-1 font-semibold hover:text-accent" onClick={() => setF(v.f)}>{v.name}</button>
            <button className="px-2 py-1.5 text-mute hover:text-bad" aria-label={`Apagar filtro ${v.name}`}
              onClick={() => { const nv = views.filter((x) => x.name !== v.name); setViews(nv); store(`demandas:views:${b.me}`, { v: nv }); }}>×</button>
          </span>
        ))}
      </div>
      <ActiveChips b={b} f={f} setF={setF} />
      {err && <p className="mt-3 text-sm text-bad" role="alert">{err}</p>}

      {view === "quadro" && active && (
        <div className="sticky top-14 z-10 -mx-4 mt-3 border-b border-line bg-[#0f0d0c]/95 backdrop-blur-md sm:hidden">
          <nav className="flex overflow-x-auto px-2" role="tablist" aria-label="Colunas" style={{ scrollbarWidth: "none" }}>
            {b.columns.map((c) => {
              const k = shown.filter((t) => t.column_id === c.id).length;
              const on = c.id === active.id;
              return (
                <button key={c.id} role="tab" aria-selected={on}
                  ref={(el) => { if (on && el) el.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
                  onClick={() => setMcol(c.id)}
                  className={`relative flex shrink-0 items-center gap-1.5 px-3 py-3 text-sm font-bold ${on ? "text-ink" : "text-mute"}`}>
                  <span className="size-2 rounded-full" style={{ background: c.color }} />{c.name}
                  <span className={`num rounded-full px-1.5 text-xs ${on ? "bg-paper text-ink" : "text-mute"}`}>{k}</span>
                  {on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full" style={{ background: c.color }} />}
                </button>
              );
            })}
          </nav>
        </div>
      )}
      {view === "quadro" && active && (
        <div className="mt-3 grid gap-2 pb-24 sm:hidden">
          {activeList.map((t) => (
            <Card key={t.id} t={t} b={b} dragging={false} onOpen={() => open(t.id)} onMove={() => setMoving(t)} done={doneCols.has(t.column_id)} onPatch={patchTask} onWho={toggleWho} />
          ))}
          {activeList.length === 0 && (
            <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-mute">
              {n > 0 ? "Nada nesta coluna com esse filtro." : active.role === "cliente" ? "Quando uma entrega for enviada, os posts aparecem aqui." : active.role === "ajuste" ? "Pedidos de ajuste do cliente caem aqui sozinhos." : active.role === "concluido" ? "O que o cliente aprovar vem para cá." : "Nada aqui. Toque em + para criar."}
            </p>
          )}
        </div>
      )}
      {view === "quadro" ? (
        <div data-board className="mt-6 hidden h-[calc(100vh-250px)] min-h-[440px] gap-3 overflow-x-auto pb-3 sm:flex mx-[calc(50%-50vw)] px-[max(1rem,calc(50vw-36rem))]" style={{ scrollbarWidth: "thin" }}>
          {b.columns.map((c) => {
            const list = shown.filter((t) => t.column_id === c.id).sort(byPosition);
            const over = drag?.over === `col:${c.id}`;
            return (
              <section key={c.id} data-drop={`col:${c.id}`} aria-label={c.name}
                className={`flex h-full w-[272px] shrink-0 flex-col rounded-xl transition-colors ${over ? "ring-2 ring-accent/70" : ""}`}
                style={{ background: `color-mix(in srgb, ${c.color} 7%, #151210)` }}>
                <header className="flex items-center gap-2 px-2.5 pb-2 pt-2.5">
                  <span className="flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#120c06]" style={{ background: c.color }}>
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="num text-xs font-bold text-mute">{list.length}</span>
                  <button className="ml-auto grid size-7 place-items-center rounded-md text-mute hover:bg-white/5 hover:text-ink" onClick={() => setAdding(c.id)} aria-label={`Nova demanda em ${c.name}`}>
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
                  </button>
                </header>
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2" style={{ scrollbarWidth: "thin" }}>
                  {adding === c.id && <QuickAdd onDone={(t) => { setAdding(null); if (t) quickAdd(c.id, t); }} />}
                  {list.map((t) => (
                    <Card key={t.id} t={t} b={b} dragging={drag?.id === t.id} onOpen={() => open(t.id)} handle={start(t.id, t.title)} done={doneCols.has(t.column_id)} onPatch={patchTask} onWho={toggleWho} />
                  ))}
                  {adding !== c.id && (
                    <button className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-left text-sm font-semibold text-mute hover:bg-white/5 hover:text-ink" onClick={() => setAdding(c.id)}>
                      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
                      {list.length === 0 && n > 0 ? "Nada aqui com esse filtro" : "Nova demanda"}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <TaskCalendar b={b} tasks={shown} posts={posts.filter((p) => !f.clients.length || f.clients.includes(p.client_id))}
          dragOver={drag?.over || null} onOpen={open} handle={(t) => start(t.id, t.title)} />
      )}

      {/* Fantasma do card durante o arraste */}
      {drag && (
        <div className="pointer-events-none fixed z-[80] max-w-64 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-accent bg-raised px-3 py-2 text-sm font-semibold shadow-2xl shadow-black/60"
          style={{ left: drag.x, top: drag.y }}>{drag.label}</div>
      )}

      {view === "quadro" && (
        <button onClick={() => setCreating(true)} aria-label="Nova demanda"
          className={`fixed right-5 z-30 bottom-[max(1.25rem,env(safe-area-inset-bottom))] grid size-14 place-items-center rounded-full bg-accent text-3xl font-light text-[#120c06] shadow-xl shadow-black/50 active:scale-95 sm:hidden`}>+</button>
      )}
      {creating && (
        <NewTaskSheet b={b} clientId={scopeClient || (fx.clients.length === 1 && fx.clients[0] !== "none" ? fx.clients[0] : null)} deliveryId={scopeMonth}
          onClose={() => setCreating(false)}
          onCreated={async (id) => { setCreating(false); await load(); const col = b.columns.find((c) => !c.role); if (col) setMcol(col.id); open(id); }} />
      )}
      {moving && (
        <Sheet title="Mover para" onClose={() => setMoving(null)}>
          <p className="mb-3 truncate text-sm text-mute">{moving.title}</p>
          <div className="grid gap-1.5">
            {b.columns.map((c) => (
              <button key={c.id} disabled={c.id === moving.column_id}
                onClick={() => { moveTo(moving, c.id); setMoving(null); }}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-line bg-raised px-4 text-left font-semibold disabled:opacity-50">
                <span className="size-3 rounded-full" style={{ background: c.color }} />
                <span className="flex-1">{c.name}</span>
                {c.id === moving.column_id && <span className="text-xs text-mute">aqui agora</span>}
                {c.role && moving.post_id && c.id !== moving.column_id && <span className="text-xs text-mute">o cliente move sozinho</span>}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {panel && (
        <FilterPanel b={b} f={f} setF={setF} toggle={toggle} onClose={() => setPanel(false)}
          onSave={(name) => { const nv = [...views.filter((v) => v.name !== name), { name, f }]; setViews(nv); store(`demandas:views:${b.me}`, { v: nv }); }} />
      )}
      {settings && <TaskSettings b={b} onClose={() => setSettings(false)} onChanged={load} />}
      {openId && (task ? <TaskDetail key={task.id} task={task} b={b} onClose={() => open(null)} onChanged={load} />
        : <Missing onClose={() => open(null)} />)}
    </>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={`h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors ${on ? "border-accent bg-accent/15 text-accent" : "border-line bg-raised text-mute hover:text-ink"}`}>
      {children}
    </button>
  );
}

function ActiveChips({ b, f, setF }: { b: Board; f: Filters; setF: (f: Filters) => void }) {
  const chips: { k: string; text: string; color?: string; off: () => void }[] = [];
  if (f.q.trim()) chips.push({ k: "q", text: `“${f.q.trim()}”`, off: () => setF({ ...f, q: "" }) });
  f.people.forEach((p) => chips.push({ k: "p" + p, text: p === "none" ? "Sem responsável" : p === b.me ? "Eu" : memberName(b.members.find((m) => m.user_id === p)), off: () => setF({ ...f, people: f.people.filter((x) => x !== p) }) }));
  f.clients.forEach((c) => { const cl = b.clients.find((x) => x.id === c); chips.push({ k: "c" + c, text: c === "none" ? "Sem cliente" : cl?.name || "Cliente", color: cl?.color, off: () => setF({ ...f, clients: f.clients.filter((x) => x !== c) }) }); });
  f.labels.forEach((l) => { const lb = b.labels.find((x) => x.id === l); if (lb) chips.push({ k: "l" + l, text: lb.name, color: lb.color, off: () => setF({ ...f, labels: f.labels.filter((x) => x !== l) }) }); });
  f.priorities.forEach((p) => chips.push({ k: "pr" + p, text: `Prioridade ${PRIORITIES[p].label.toLowerCase()}`, off: () => setF({ ...f, priorities: f.priorities.filter((x) => x !== p) }) }));
  if (f.due && f.due !== "atrasadas" && f.due !== "semana") chips.push({ k: "due", text: DUE.find((d) => d.v === f.due)!.label, off: () => setF({ ...f, due: "" }) });
  if (f.hideDone) chips.push({ k: "hd", text: "Sem concluídas", off: () => setF({ ...f, hideDone: false }) });
  if (!chips.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <button key={c.k} onClick={c.off} className="chip gap-1.5 border border-line bg-raised py-1 text-ink hover:border-bad" aria-label={`Tirar filtro ${c.text}`}>
          {c.color && <span className="size-2 rounded-full" style={{ background: c.color }} />}{c.text}<span className="text-mute">×</span>
        </button>
      ))}
    </div>
  );
}

type Pop = { kind: "who" | "due" | "prio"; x: number; y: number } | null;

function Card({ t, b, onOpen, handle, onMove, dragging, done, onPatch, onWho }: {
  t: Task; b: Board; onOpen: () => void; handle?: (e: React.PointerEvent) => void; onMove?: () => void; dragging: boolean; done: boolean;
  onPatch: (t: Task, patch: Partial<Task>) => void; onWho: (t: Task, uid: string) => void;
}) {
  const [pop, setPop] = useState<Pop>(null);
  const openPop = (kind: "who" | "due" | "prio") => (e: React.MouseEvent) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPop(pop?.kind === kind ? null : { kind, x: Math.min(r.left, window.innerWidth - 248), y: r.bottom + 6 });
  };
  const ctl = "flex shrink-0 items-center gap-1 rounded-md px-1 py-0.5 transition hover:bg-white/10 hover:text-ink";
  const client = b.clients.find((c) => c.id === t.client_id);
  const labels = t.task_labels.map((l) => b.labels.find((x) => x.id === l.label_id)).filter(Boolean) as Label[];
  const who = t.task_assignees.map((a) => b.members.find((m) => m.user_id === a.user_id)).filter(Boolean) as Member[];
  const late = !done && isLate(t);
  const ck = t.task_checklist;
  const ckDone = ck.filter((x) => x.done).length;
  const cover = t.post ? coverOf(t.post) : null;
  const inClient = b.columns.find((c) => c.id === t.column_id)?.role === "cliente";
  const chip = t.post && (t.post.approval !== "pendente" || inClient) ? APPROVAL_CHIP[t.post.approval] : null;
  const parent = t.parent_id ? b.tasks.find((x) => x.id === t.parent_id) : null;
  return (
    <article data-card={t.id} className={`group relative shrink-0 overflow-hidden rounded-lg border border-white/5 bg-[#221e1b] shadow-sm shadow-black/40 transition ${dragging ? "opacity-40" : "hover:border-white/15 hover:bg-[#26221e]"}`}>
      <div role="button" tabIndex={0} className="block w-full cursor-pointer text-left" onClick={onOpen} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>
        {cover && <span className="block h-28 w-full overflow-hidden bg-paper"><img src={thumb(cover, 400)} alt="" loading="lazy" className="size-full object-cover" referrerPolicy="no-referrer" /></span>}
        <span className="block p-3 pr-9">
          {parent && <span className="mb-1 block truncate text-[11px] font-semibold text-mute">↳ {parent.title}</span>}
          <span className={`block text-sm font-semibold leading-snug ${done ? "text-mute line-through decoration-mute/50" : "text-ink"}`}>{t.title}</span>
          {client && (
            <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-mute">
              <Avatar name={client.name} color={client.color} url={client.avatar_url} className="size-4 text-[9px]" /><span className="truncate">{client.name}</span>
            </span>
          )}
          {(labels.length > 0 || chip) && (
            <span className="mt-2 flex flex-wrap gap-1">
              {chip && <span className={`chip ${chip.cls}`}>{chip.text}</span>}
              {labels.map((l) => <span key={l.id} className="rounded px-1.5 py-0.5 text-[10px] font-bold leading-none" style={{ background: l.color + "26", color: l.color }}>{l.name}</span>)}
            </span>
          )}
          <span className="mt-2.5 flex items-center gap-1 text-xs text-mute">
            <button type="button" className={`${ctl} -ml-1`} onClick={openPop("who")} aria-label="Responsáveis" title="Responsáveis">
              <span className="flex -space-x-1.5">
                {who.length ? who.slice(0, 3).map((m) => (
                  <span key={m.user_id} title={memberName(m)} className="grid size-6 place-items-center rounded-full border-2 border-[#221e1b] bg-gradient-to-br from-accent to-accent2 text-[10px] font-extrabold text-[#1a0d00]">{initials(memberName(m))}</span>
                )) : (
                  <span className="grid size-6 place-items-center rounded-full border border-dashed border-mute/50">
                    <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
                  </span>
                )}
              </span>
            </button>
            <button type="button" className={`${ctl} num font-semibold ${late ? "text-bad" : ""}`} onClick={openPop("due")} aria-label="Prazo" title="Prazo">
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
              {t.due_at ? <>{fmtDate(t.due_at)}{t.due_has_time ? ` ${fmtTime(t.due_at)}` : ""}</> : null}
            </button>
            <button type="button" className={`${ctl} ${t.priority >= 2 ? PRIORITIES[t.priority].cls : "opacity-60"}`} onClick={openPop("prio")} aria-label="Prioridade" title={`Prioridade ${PRIORITIES[t.priority]?.label || ""}`}>
              <svg viewBox="0 0 24 24" className="size-3.5" fill={t.priority >= 2 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M5 21V4h11l-1.5 4L16 12H7" /></svg>
            </button>
            {ck.length > 0 && (
              <span className={`num ml-auto flex shrink-0 items-center gap-1 ${ckDone === ck.length ? "text-ok" : ""}`} title="Checklist">
                <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m9 11 3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
                {ckDone}/{ck.length}
              </span>
            )}
          </span>
        </span>
      </div>
      {pop && (
        <>
          <div className="fixed inset-0 z-[60]" onClick={(e) => { e.stopPropagation(); setPop(null); }} />
          <div className={`fixed z-[61] ${pop.kind === "due" ? "w-72" : "w-60"} rounded-xl border border-line bg-card p-1.5 shadow-2xl shadow-black/70`} style={{ left: Math.min(pop.x, window.innerWidth - 296), top: Math.max(8, Math.min(pop.y, window.innerHeight - (pop.kind === "due" ? 470 : 280))) }} onClick={(e) => e.stopPropagation()}>
            {pop.kind === "who" && (
              <div className="grid max-h-64 gap-0.5 overflow-y-auto">
                <p className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-mute">Responsáveis</p>
                {b.members.map((m) => {
                  const on = t.task_assignees.some((a) => a.user_id === m.user_id);
                  return (
                    <button key={m.user_id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper" onClick={() => onWho(t, m.user_id)}>
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-accent2 text-[10px] font-extrabold text-[#1a0d00]">{initials(memberName(m))}</span>
                      <span className="min-w-0 flex-1 truncate">{memberName(m)}{m.user_id === b.me ? " (você)" : ""}</span>
                      {on && <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="m5 12 5 5L20 7" /></svg>}
                    </button>
                  );
                })}
              </div>
            )}
            {pop.kind === "due" && (() => {
              const d = localParts(t.due_at);
              const set = (date: string | null) => { onPatch(t, { due_at: date ? toIso(date, t.due_has_time && d.time ? d.time : "12:00") : null, due_has_time: !!date && t.due_has_time }); setPop(null); };
              const today = new Date(); const iso = (n: number) => { const x = new Date(today); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); };
              const mon = (() => { const x = new Date(today); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); return x.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); })();
              return (
                <div className="grid gap-0.5">
                  <p className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-mute">Prazo</p>
                  {[["Hoje", iso(0)], ["Amanhã", iso(1)], ["Próxima segunda", mon], ["Daqui a 1 semana", iso(7)]].map(([l, v]) => (
                    <button key={l} className="rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper" onClick={() => set(v)}>{l}</button>
                  ))}
                  <div className="mt-1 border-t border-line px-1 pt-2"><Calendar value={d.date} onPick={(v) => set(v)} /></div>
                  {t.due_at && <button className="mt-0.5 rounded-lg px-2 py-1.5 text-left text-sm text-bad hover:bg-bad/10" onClick={() => set(null)}>Tirar prazo</button>}
                </div>
              );
            })()}
            {pop.kind === "prio" && (
              <div className="grid gap-0.5">
                <p className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-mute">Prioridade</p>
                {[...PRIORITIES].reverse().map((p) => (
                  <button key={p.v} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-semibold hover:bg-paper ${p.cls}`} onClick={() => { onPatch(t, { priority: p.v }); setPop(null); }}>
                    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d="M5 21V4h11l-1.5 4L16 12H7v9z" /></svg>
                    {p.label}
                    {t.priority === p.v && <svg viewBox="0 0 24 24" className="ml-auto size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="m5 12 5 5L20 7" /></svg>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {onMove ? (
        <button onClick={onMove} aria-label={`Mover ${t.title}`}
          className="absolute right-1 top-1 grid size-10 place-items-center rounded-lg text-mute active:bg-paper">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      ) : handle && <span onPointerDown={handle} role="button" aria-label={`Arrastar ${t.title}`} title="Arrastar"
        className={`absolute right-1 top-1.5 ${cover ? "bg-black/50 text-white" : ""} grid size-7 cursor-grab touch-none place-items-center rounded-md text-mute/60 opacity-0 transition group-hover:opacity-100 hover:bg-white/5 hover:text-ink focus:opacity-100 active:cursor-grabbing`}>
        <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
      </span>}
    </article>
  );
}

function QuickAdd({ onDone }: { onDone: (title: string | null) => void }) {
  const [v, setV] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onDone(v); }}>
      <textarea autoFocus className="field min-h-20 resize-none" placeholder="O que precisa ser feito?" value={v} maxLength={200}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onDone(v); } if (e.key === "Escape") onDone(null); }} />
      <div className="mt-2 flex gap-2">
        <button className="btn-pri min-h-9">Adicionar</button>
        <button type="button" className="btn min-h-9" onClick={() => onDone(null)}>Cancelar</button>
      </div>
    </form>
  );
}

function FilterPanel({ b, f, setF, toggle, onClose, onSave }: {
  b: Board; f: Filters; setF: (f: Filters) => void; toggle: <T>(a: T[], v: T) => T[]; onClose: () => void; onSave: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const Opt = ({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: React.ReactNode; color?: string }) => (
    <button onClick={onClick} aria-pressed={on}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-mute hover:text-ink"}`}>
      {color && <span className="size-2.5 rounded-full" style={{ background: color }} />}{children}
    </button>
  );
  return (
    <Sheet title="Filtros" onClose={onClose}>
      <div className="grid gap-5">
        <input className="field sm:hidden" placeholder="Buscar demanda" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar demanda" />
        <fieldset>
          <legend className="label">Responsável</legend>
          <div className="flex flex-wrap gap-2">
            {b.members.map((m) => <Opt key={m.user_id} on={f.people.includes(m.user_id)} onClick={() => setF({ ...f, people: toggle(f.people, m.user_id) })}>{m.user_id === b.me ? `${memberName(m)} (eu)` : memberName(m)}</Opt>)}
            <Opt on={f.people.includes("none")} onClick={() => setF({ ...f, people: toggle(f.people, "none") })}>Sem responsável</Opt>
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Cliente</legend>
          <div className="flex flex-wrap gap-2">
            {b.clients.map((c) => <Opt key={c.id} color={c.color} on={f.clients.includes(c.id)} onClick={() => setF({ ...f, clients: toggle(f.clients, c.id) })}>{c.name}</Opt>)}
            <Opt on={f.clients.includes("none")} onClick={() => setF({ ...f, clients: toggle(f.clients, "none") })}>Sem cliente</Opt>
          </div>
        </fieldset>
        {[...b.groups, ...(b.labels.some((l) => !l.group_id) ? [{ id: "", name: "Outros" } as LabelGroup] : [])].map((g) => {
          const ls = b.labels.filter((l) => (l.group_id || "") === g.id);
          if (!ls.length) return null;
          return (
            <fieldset key={g.id || "outros"}>
              <legend className="label">{g.name}</legend>
              <div className="flex flex-wrap gap-2">
                {ls.map((l) => <Opt key={l.id} color={l.color} on={f.labels.includes(l.id)} onClick={() => setF({ ...f, labels: toggle(f.labels, l.id) })}>{l.name}</Opt>)}
              </div>
            </fieldset>
          );
        })}
        <fieldset>
          <legend className="label">Prazo</legend>
          <div className="flex flex-wrap gap-2">
            {DUE.map((d) => <Opt key={d.v} on={f.due === d.v} onClick={() => setF({ ...f, due: f.due === d.v ? "" : d.v })}>{d.label}</Opt>)}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Prioridade</legend>
          <div className="flex flex-wrap gap-2">
            {PRIORITIES.map((p) => <Opt key={p.v} on={f.priorities.includes(p.v)} onClick={() => setF({ ...f, priorities: toggle(f.priorities, p.v) })}>{p.label}</Opt>)}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={f.hideDone} onChange={(e) => setF({ ...f, hideDone: e.target.checked })} />
          Esconder concluídas
        </label>
        <form className="flex gap-2 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onSave(name.trim().slice(0, 30)); setName(""); } }}>
          <input className="field" placeholder="Nome para salvar este filtro" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do filtro" />
          <button className="btn shrink-0" disabled={!name.trim() || activeCount(f) === 0}>Salvar</button>
        </form>
        <button className="btn-pri" onClick={onClose}>Ver demandas</button>
      </div>
    </Sheet>
  );
}

function Missing({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Demanda" onClose={onClose}>
      <p className="text-mute">Essa demanda não existe mais ou não é da sua agência.</p>
    </Sheet>
  );
}

export default function Page() {
  return <Shell><Suspense><Demandas /></Suspense></Shell>;
}

const BoardIcon = () => <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="10" rx="1.5" /><rect x="17" y="4" width="4" height="13" rx="1.5" /></svg>;
const CalIcon = () => <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
