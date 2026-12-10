"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import DeleteButton from "@/components/Confirm";
import Avatar from "@/components/Avatar";
import { supabase, type Client } from "@/lib/supabase";
import { fmtDate, localParts, relTime, toIso } from "@/lib/dates";
import { KIND_LABEL } from "@/lib/drive";
import {
  PRIORITY_LABEL, ROLE_LABEL, STATUS_LABEL, STATUS_TONE, VIEW_LABEL,
  blockers, dueLabel, filterTasks, isLate, isOpen, ownerOf, peopleOf, personName, sortTasks,
  type Category, type ChecklistItem, type Filters, type Person, type Sort, type Task, type TaskEvent,
  type TaskPriority, type TaskRole, type TaskStatus, type TaskType, type View,
} from "@/lib/tasks";

type Dep = { task_id: string; depends_on: string };
type MiniClient = Pick<Client, "id" | "name" | "color" | "avatar_url" | "archived">;

export type TaskData = {
  me: string;
  tasks: Task[];
  people: Person[];
  clients: MiniClient[];
  cats: Category[];
  types: TaskType[];
  deps: Dep[];
  reload: () => Promise<void>;
  /** muda a lista na hora (antes da resposta do banco) */
  mutate: (fn: (ts: Task[]) => Task[]) => void;
};

const SELECT = "*, task_members(task_id,user_id,role)";

/** Carrega tudo que a central precisa (a agência é garantida pelo RLS). */
export function useTaskData(clientId?: string): TaskData | null {
  const [d, setD] = useState<Omit<TaskData, "reload" | "mutate"> | null>(null);
  const reload = useCallback(async () => {
    let tq = supabase.from("tasks").select(SELECT).order("created_at", { ascending: false }).limit(2000);
    if (clientId) tq = tq.eq("client_id", clientId);
    const [u, t, m, c, k, y, dp] = await Promise.all([
      supabase.auth.getUser(),
      tq,
      supabase.from("members").select("user_id,email,name").order("created_at"),
      supabase.from("clients").select("id,name,color,avatar_url,archived").order("name"),
      supabase.from("task_categories").select("*").order("position"),
      supabase.from("task_types").select("*").order("name"),
      supabase.from("task_dependencies").select("task_id,depends_on"),
    ]);
    setD({
      me: u.data.user?.id || "",
      tasks: (t.data as Task[]) || [],
      people: (m.data as Person[]) || [],
      clients: (c.data as MiniClient[]) || [],
      cats: (k.data as Category[]) || [],
      types: (y.data as TaskType[]) || [],
      deps: (dp.data as Dep[]) || [],
    });
  }, [clientId]);
  useEffect(() => { reload(); }, [reload]);
  const mutate = useCallback((fn: (ts: Task[]) => Task[]) => setD((x) => (x ? { ...x, tasks: fn(x.tasks) } : x)), []);
  return d ? { ...d, reload, mutate } : null;
}

const errText = (e: { message?: string } | null) => {
  const m = e?.message || "";
  if (/depende de outra|ciclo/.test(m)) return m;
  if (/one_owner/.test(m)) return "A tarefa já tem um responsável principal.";
  return m ? "Não consegui salvar. Tente de novo." : "";
};

// ————————————————————————————————————————————————————————————————
// Central (lista + filtros)
// ————————————————————————————————————————————————————————————————

export default function TaskCenter({ clientId, title = true }: { clientId?: string; title?: boolean }) {
  const data = useTaskData(clientId);
  const [view, setView] = useState<View>(clientId ? "equipe" : "minhas");
  const [f, setF] = useState<Filters>({});
  const [sort, setSort] = useState<Sort>("prazo");
  const [open, setOpen] = useState<string | "new" | null>(null);
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"lista" | "quadro">("lista");
  useEffect(() => { const m = localStorage.getItem("tarefas-modo"); if (m === "quadro") setMode("quadro"); }, []);
  const pickMode = (m: "lista" | "quadro") => { setMode(m); try { localStorage.setItem("tarefas-modo", m); } catch {} };

  // /tarefas?t=<id> abre a tarefa direto (para links e avisos)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("t");
    if (id) setOpen(id);
  }, []);

  const list = useMemo(() => {
    if (!data) return [];
    return sortTasks(filterTasks(data.tasks, view, data.me, clientId ? { ...f, client: clientId } : f), sort);
  }, [data, view, f, sort, clientId]);

  // quadro: todas as etapas (menos canceladas); concluídas só das últimas 2 semanas
  const board = useMemo(() => {
    if (!data) return [];
    const two = Date.now() - 14 * 86400000;
    return sortTasks(filterTasks(data.tasks, view, data.me, { ...(clientId ? { ...f, client: clientId } : f), status: "todas" }), sort)
      .filter((t) => t.status !== "cancelada" && (t.status !== "concluida" || new Date(t.completed_at || t.updated_at).getTime() > two));
  }, [data, view, f, sort, clientId]);

  const counts = useMemo(() => {
    if (!data) return {} as Record<View, number>;
    const v = (x: View) => filterTasks(data.tasks, x, data.me, clientId ? { client: clientId } : {}).length;
    return { minhas: v("minhas"), equipe: v("equipe"), atrasadas: v("atrasadas"), sem_responsavel: v("sem_responsavel") };
  }, [data, clientId]);

  if (!data) return <p className="text-mute">Carregando…</p>;
  const set = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }));
  const active = Object.entries(f).filter(([k, v]) => v && !(k === "status" && v === "abertas")).length;
  const peopleById = Object.fromEntries(data.people.map((p) => [p.user_id, p]));
  const clientById = Object.fromEntries(data.clients.map((c) => [c.id, c]));
  const catById = Object.fromEntries(data.cats.map((c) => [c.id, c]));
  const typeById = Object.fromEntries(data.types.map((c) => [c.id, c]));
  const subsOf = (id: string) => data.tasks.filter((t) => t.parent_id === id);

  // edição direto na lista: muda na tela na hora e desfaz se o banco recusar
  const patch = async (t: Task, p: Partial<Task>) => {
    setErr("");
    data.mutate((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...p } : x)));
    const { error } = await supabase.from("tasks").update(p).eq("id", t.id);
    if (error) { setErr(errText(error)); data.mutate((ts) => ts.map((x) => (x.id === t.id ? t : x))); }
    else data.reload();
  };
  const toggleDone = (t: Task) => patch(t, { status: t.status === "concluida" ? "a_fazer" : "concluida" });
  // passar a tarefa: o novo responsável substitui o anterior
  const setOwner = async (t: Task, uid: string) => {
    setErr("");
    const cur = ownerOf(t);
    if (cur === uid) return;
    const rest = (t.task_members || []).filter((m) => m.role !== "responsavel" && m.user_id !== uid);
    data.mutate((ts) => ts.map((x) => (x.id === t.id ? { ...x, task_members: uid ? [...rest, { task_id: t.id, user_id: uid, role: "responsavel" }] : rest } : x)));
    if (cur) await supabase.from("task_members").delete().eq("task_id", t.id).eq("user_id", cur);
    const { error } = uid ? await supabase.from("task_members").upsert({ task_id: t.id, user_id: uid, role: "responsavel" }, { onConflict: "task_id,user_id" }) : { error: null };
    if (error) setErr(errText(error));
    data.reload();
  };
  const setDue = (t: Task, date: string) => {
    const time = t.due_at ? localParts(t.due_at).time : "18:00";
    patch(t, { due_at: toIso(date, time) });
  };
  const rowProps = { people: data.people, me: data.me, peopleById, clientById, catById, typeById, subsOf, deps: data.deps, all: data.tasks, onOpen: setOpen, onDone: toggleDone, onPatch: patch, onOwner: setOwner, onDue: setDue };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {title ? (
          <div>
            <h1 className="title-wide text-[clamp(36px,5vw,52px)]">Tarefas</h1>
            <p className="mt-2 text-[15px] text-mute">Quem faz o quê, até quando, e o que está travando.</p>
          </div>
        ) : <span />}
        <button className="btn-pri min-h-11 px-5" onClick={() => setOpen("new")}>+ Nova tarefa</button>
      </div>

      {/* Visões */}
      <div className="mt-6 flex h-11 gap-6 overflow-x-auto border-b border-line">
        {(Object.keys(VIEW_LABEL) as View[]).map((k) => (
          <button key={k} onClick={() => setView(k)} aria-current={view === k ? "page" : undefined}
            className={`relative flex h-full shrink-0 items-center gap-2 text-sm font-semibold transition-colors ${view === k ? "text-ink" : "text-mute hover:text-ink"}`}>
            {VIEW_LABEL[k]}
            <span className={`num rounded-full px-1.5 text-xs ${k === "atrasadas" && counts[k] ? "bg-bad text-white" : "bg-ink/5"}`}>{counts[k] ?? 0}</span>
            {view === k && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-accent" />}
          </button>
        ))}
      </div>

      {/* Filtros (combinam entre si) */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <input className="field col-span-2 sm:col-span-3 lg:col-span-2" placeholder="Buscar tarefa" aria-label="Buscar tarefa" value={f.q || ""} onChange={(e) => set({ q: e.target.value })} />
        <select className="field" aria-label="Responsável" value={f.owner || ""} onChange={(e) => set({ owner: e.target.value || undefined })}>
          <option value="">Responsável: todos</option>
          {data.people.map((p) => <option key={p.user_id} value={p.user_id}>{personName(p)}</option>)}
        </select>
        {!clientId && (
          <select className="field" aria-label="Cliente" value={f.client || ""} onChange={(e) => set({ client: e.target.value || undefined })}>
            <option value="">Cliente: todos</option>
            <option value="none">Sem cliente (interna)</option>
            {data.clients.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <select className="field" aria-label="Categoria" value={f.category || ""} onChange={(e) => set({ category: e.target.value || undefined, type: undefined })}>
          <option value="">Categoria: todas</option>
          {data.cats.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="field" aria-label="Status" value={f.status || "abertas"} onChange={(e) => set({ status: e.target.value as Filters["status"] })}>
          <option value="abertas">Status: abertas</option>
          <option value="todas">Todas</option>
          {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-semibold text-mute hover:text-ink">Mais filtros{active ? ` · ${active} ativo${active > 1 ? "s" : ""}` : ""}</summary>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <select className="field" aria-label="Tipo de material" value={f.type || ""} onChange={(e) => set({ type: e.target.value || undefined })}>
            <option value="">Tipo: todos</option>
            {data.types.filter((y) => !y.archived && (!f.category || y.category_id === f.category)).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
          </select>
          <select className="field" aria-label="Prioridade" value={f.priority || ""} onChange={(e) => set({ priority: (e.target.value || undefined) as TaskPriority | undefined })}>
            <option value="">Prioridade: todas</option>
            {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <select className="field" aria-label="Observador" value={f.observer || ""} onChange={(e) => set({ observer: e.target.value || undefined })}>
            <option value="">Observador: todos</option>
            {data.people.map((p) => <option key={p.user_id} value={p.user_id}>{personName(p)}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-mute">De <input type="date" className="field" value={f.from || ""} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
          <label className="flex items-center gap-2 text-sm text-mute">Até <input type="date" className="field" value={f.to || ""} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
          <select className="field" aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="prazo">Ordenar: prazo</option>
            <option value="prioridade">Ordenar: prioridade</option>
            <option value="recentes">Ordenar: mais recentes</option>
          </select>
        </div>
        {active > 0 && <button className="mt-2 text-sm font-semibold text-accent hover:underline" onClick={() => setF({})}>Limpar filtros</button>}
      </details>

      {err && <p className="mt-3 text-sm font-semibold text-bad" role="alert">{err}</p>}

      {/* Criar rápido + modo de ver */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <QuickAdd people={data.people} me={data.me} clientId={clientId} defaultOwner={view === "sem_responsavel" ? "" : data.me}
          onCreated={() => data.reload()} onError={setErr} />
        <div className="ml-auto flex rounded-lg border border-line p-0.5 text-sm font-semibold" role="group" aria-label="Modo de ver">
          {(["lista", "quadro"] as const).map((m) => (
            <button key={m} onClick={() => pickMode(m)} aria-pressed={mode === m}
              className={`rounded-md px-3 py-1.5 ${mode === m ? "bg-ink/10 text-ink" : "text-mute hover:text-ink"}`}>{m === "lista" ? "Lista" : "Quadro"}</button>
          ))}
        </div>
      </div>

      {mode === "lista" ? (
        <div className="card mt-3 divide-y divide-line">
          {list.length === 0 ? (
            <p className="p-6 text-center text-mute">
              {data.tasks.length === 0 ? "Nenhuma tarefa ainda. Escreva a primeira na linha acima e aperte Enter." : "Nada por aqui com esses filtros."}
            </p>
          ) : list.map((t) => <TaskRow key={t.id} t={t} {...rowProps} />)}
        </div>
      ) : (
        <Board tasks={board} {...rowProps} />
      )}
      {open && (
        <TaskPanel key={open} id={open === "new" ? null : open} data={data} defaults={{ client_id: clientId || null }}
          onClose={() => setOpen(null)} onOpen={(id) => setOpen(id)} />
      )}
    </>
  );
}

// ————————————————————————————————————————————————————————————————
// Criação rápida, linha da lista e quadro
// ————————————————————————————————————————————————————————————————

function QuickAdd({ people, me, clientId, defaultOwner, onCreated, onError }: {
  people: Person[]; me: string; clientId?: string; defaultOwner: string; onCreated: () => void; onError: (m: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(defaultOwner);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setOwner(defaultOwner), [defaultOwner]);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true); onError("");
    const { data: x, error } = await supabase.from("tasks").insert({ title: t, client_id: clientId || null, due_at: toIso(date, "18:00") }).select("id").single();
    if (!error && x && owner) await supabase.from("task_members").insert({ task_id: x.id, user_id: owner, role: "responsavel" });
    setBusy(false);
    if (error) { onError(errText(error) || "Não consegui criar."); return; }
    setTitle(""); setDate("");
    onCreated();
  };
  return (
    <form onSubmit={go} className="card flex min-w-0 flex-[1_1_520px] flex-wrap items-center gap-2 p-1.5 sm:flex-nowrap">
      <label className="flex min-w-0 flex-[1_1_100%] items-center gap-2 sm:flex-1">
        <span className="pl-2 text-lg font-bold text-accent" aria-hidden="true">+</span>
        <input className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-mute" placeholder="Nova tarefa… (Enter para criar)"
          aria-label="Título da nova tarefa" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <select className="inline-field min-w-0 flex-1 sm:w-32 sm:flex-none" aria-label="Responsável da nova tarefa" value={owner} onChange={(e) => setOwner(e.target.value)}>
        <option value="">Sem responsável</option>
        {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.user_id === me ? "Eu" : personName(p)}</option>)}
      </select>
      <input type="date" className="inline-field min-w-0 flex-1 sm:w-36 sm:flex-none" aria-label="Prazo da nova tarefa" value={date} onChange={(e) => setDate(e.target.value)} />
      <button className="btn-pri shrink-0 px-3 py-1.5 text-sm" disabled={!title.trim() || busy}>{busy ? "…" : "Criar"}</button>
    </form>
  );
}

type RowProps = {
  people: Person[]; me: string;
  peopleById: Record<string, Person>; clientById: Record<string, MiniClient>; catById: Record<string, Category>; typeById: Record<string, TaskType>;
  subsOf: (id: string) => Task[]; deps: Dep[]; all: Task[];
  onOpen: (id: string) => void; onDone: (t: Task) => void; onPatch: (t: Task, p: Partial<Task>) => void;
  onOwner: (t: Task, uid: string) => void; onDue: (t: Task, date: string) => void;
};

function Meta({ t, clientById, catById, typeById, subsOf, deps, all }: { t: Task } & Pick<RowProps, "clientById" | "catById" | "typeById" | "subsOf" | "deps" | "all">) {
  const cl = t.client_id ? clientById[t.client_id] : null;
  const cat = t.category_id ? catById[t.category_id] : null;
  const typ = t.type_id ? typeById[t.type_id] : null;
  const subs = subsOf(t.id);
  const blocked = blockers(t.id, deps, all).length > 0;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mute">
      {cl && <span className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: cl.color }} />{cl.name}</span>}
      {cat && <span className="flex items-center gap-1"><span className="size-2 rounded-sm" style={{ background: cat.color }} />{cat.name}{typ ? ` · ${typ.name}` : ""}</span>}
      {subs.length > 0 && <span>{subs.filter((s) => s.status === "concluida").length}/{subs.length} subtarefas</span>}
      {blocked && <span className="font-semibold text-warn">Bloqueada</span>}
      {(t.priority === "alta" || t.priority === "urgente") && <span className={`font-semibold ${t.priority === "urgente" ? "text-bad" : "text-warn"}`}>{PRIORITY_LABEL[t.priority]}</span>}
    </span>
  );
}

function DoneButton({ t, onDone }: { t: Task; onDone: (t: Task) => void }) {
  return (
    <button aria-label={t.status === "concluida" ? `Reabrir ${t.title}` : `Concluir ${t.title}`} onClick={() => onDone(t)}
      className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors ${t.status === "concluida" ? "border-ok bg-ok text-white" : "border-line hover:border-ok"}`}>
      {t.status === "concluida" && <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12l5 5 9-10" /></svg>}
    </button>
  );
}

function TaskRow({ t, ...p }: { t: Task } & RowProps) {
  const owner = ownerOf(t) || "";
  const late = isLate(t);
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2 p-3 hover:bg-paper sm:flex-nowrap">
      <DoneButton t={t} onDone={p.onDone} />
      <button className="min-w-0 flex-1 basis-[calc(100%-2rem)] text-left sm:basis-auto" onClick={() => p.onOpen(t.id)}>
        <span className={`block font-semibold leading-snug ${t.status === "concluida" ? "text-mute line-through" : ""}`}>{t.title}</span>
        <Meta t={t} {...p} />
      </button>
      <div className="ml-8 grid flex-1 grid-cols-3 items-start gap-1 sm:ml-0 sm:flex sm:flex-none sm:gap-2">
        <select className={`inline-field w-full font-semibold sm:w-32 ${STATUS_TONE[t.status]}`} aria-label={`Status de ${t.title}`} value={t.status}
          onChange={(e) => p.onPatch(t, { status: e.target.value as TaskStatus })}>
          {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <span className="grid min-w-0 sm:w-36">
          <input type="date" className={`inline-field ${late ? "text-bad" : ""}`} aria-label={`Prazo de ${t.title}`}
            value={t.due_at ? localParts(t.due_at).date : ""} onChange={(e) => p.onDue(t, e.target.value)} />
          {t.due_at && <span className={`px-2 text-[11px] ${late ? "font-semibold text-bad" : "text-mute"}`}>{dueLabel(t)}</span>}
        </span>
        <select className={`inline-field w-full sm:w-32 ${owner ? "" : "font-semibold text-warn"}`} aria-label={`Responsável por ${t.title}`} value={owner}
          onChange={(e) => p.onOwner(t, e.target.value)}>
          <option value="">Sem responsável</option>
          {p.people.map((x) => <option key={x.user_id} value={x.user_id}>{x.user_id === p.me ? "Eu" : personName(x)}</option>)}
        </select>
      </div>
    </div>
  );
}

const COLUMNS: TaskStatus[] = ["a_fazer", "em_andamento", "em_revisao", "concluida"];

function Board({ tasks, ...p }: { tasks: Task[] } & RowProps) {
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const drop = (s: TaskStatus) => {
    const t = tasks.find((x) => x.id === dragging);
    setOver(null); setDragging(null);
    if (t && t.status !== s) p.onPatch(t, { status: s });
  };
  return (
    <div className="mt-3 grid gap-3 overflow-x-auto pb-2 md:grid-cols-4">
      {COLUMNS.map((s) => {
        const col = tasks.filter((t) => t.status === s);
        return (
          <section key={s} aria-label={STATUS_LABEL[s]}
            onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver((o) => (o === s ? null : o))} onDrop={(e) => { e.preventDefault(); drop(s); }}
            className={`flex min-h-40 min-w-0 flex-col rounded-xl border p-2 transition-colors ${over === s ? "border-accent bg-accent/5" : "border-line bg-ink/[0.02]"}`}>
            <h3 className="flex items-center justify-between px-1.5 pb-2 pt-1 text-sm font-extrabold">
              <span className="flex items-center gap-2"><span className={`size-2 rounded-full ${s === "concluida" ? "bg-ok" : s === "em_revisao" ? "bg-warn" : s === "em_andamento" ? "bg-accent" : "bg-mute"}`} />{STATUS_LABEL[s]}</span>
              <span className="num text-xs text-mute">{col.length}</span>
            </h3>
            <div className="grid gap-2">
              {col.map((t) => {
                const owner = p.peopleById[ownerOf(t) || ""];
                const late = isLate(t);
                return (
                  <article key={t.id} draggable onDragStart={(e) => { setDragging(t.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.id); }}
                    onDragEnd={() => { setDragging(null); setOver(null); }}
                    className={`card cursor-grab p-3 active:cursor-grabbing ${dragging === t.id ? "opacity-40" : ""}`}>
                    <div className="flex items-start gap-2">
                      <DoneButton t={t} onDone={p.onDone} />
                      <button className="min-w-0 flex-1 text-left" onClick={() => p.onOpen(t.id)}>
                        <span className={`block text-sm font-semibold leading-snug ${t.status === "concluida" ? "text-mute line-through" : ""}`}>{t.title}</span>
                        <Meta t={t} {...p} />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                      <span className={late ? "font-semibold text-bad" : "text-mute"}>{t.due_at ? `${fmtDate(t.due_at)} · ${dueLabel(t)}` : "sem prazo"}</span>
                      <span className={owner ? "truncate text-mute" : "font-semibold text-warn"}>{owner ? (owner.user_id === p.me ? "Eu" : personName(owner)) : "sem responsável"}</span>
                    </div>
                    {/* sem arrastar (teclado, celular): troca a etapa por aqui */}
                    <select className="inline-field mt-2 w-full text-xs md:sr-only md:focus:not-sr-only" aria-label={`Mover ${t.title} para`} value={t.status}
                      onChange={(e) => p.onPatch(t, { status: e.target.value as TaskStatus })}>
                      {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                    </select>
                  </article>
                );
              })}
              {col.length === 0 && <p className="px-1.5 py-4 text-center text-xs text-mute">{over === s ? "Solte aqui" : "Nada aqui"}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ————————————————————————————————————————————————————————————————
// Painel da tarefa (criar e editar)
// ————————————————————————————————————————————————————————————————

type Draft = Pick<Task, "title" | "description" | "client_id" | "delivery_id" | "post_id" | "category_id" | "type_id" | "due_at" | "priority" | "status" | "parent_id">;
const EMPTY: Draft = { title: "", description: null, client_id: null, delivery_id: null, post_id: null, category_id: null, type_id: null, due_at: null, priority: "media", status: "a_fazer", parent_id: null };

export function TaskPanel({ id, data, defaults, onClose, onOpen }: {
  id: string | null; data: TaskData; defaults?: Partial<Draft>; onClose: () => void; onOpen: (id: string) => void;
}) {
  const task = id ? data.tasks.find((t) => t.id === id) : null;
  const [d, setD] = useState<Draft>(() => task ? pick(task) : { ...EMPTY, ...defaults });
  const [owner, setOwner] = useState<string>(() => (task ? ownerOf(task) : data.me) || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [dels, setDels] = useState<{ id: string; title: string }[]>([]);
  const [posts, setPosts] = useState<{ id: string; kind: keyof typeof KIND_LABEL; number: number; title: string | null }[]>([]);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [newItem, setNewItem] = useState("");
  const [newSub, setNewSub] = useState("");
  const [depPick, setDepPick] = useState("");

  const due = localParts(d.due_at);
  const peopleById = Object.fromEntries(data.people.map((p) => [p.user_id, p]));

  // entregas e posts do cliente escolhido (para vincular)
  useEffect(() => {
    if (!d.client_id) { setDels([]); return; }
    supabase.from("deliveries").select("id,title").eq("client_id", d.client_id).order("created_at", { ascending: false }).limit(24)
      .then(({ data: x }) => setDels((x as { id: string; title: string }[]) || []));
  }, [d.client_id]);
  useEffect(() => {
    if (!d.delivery_id) { setPosts([]); return; }
    supabase.from("posts").select("id,kind,number,title").eq("delivery_id", d.delivery_id).order("scheduled_at", { nullsFirst: false })
      .then(({ data: x }) => setPosts((x as typeof posts) || []));
  }, [d.delivery_id]);

  const loadExtras = useCallback(async () => {
    if (!id) return;
    const [c, e] = await Promise.all([
      supabase.from("task_checklist_items").select("*").eq("task_id", id).order("position").order("created_at"),
      supabase.from("task_events").select("*").eq("task_id", id).order("created_at", { ascending: false }).limit(50),
    ]);
    setItems((c.data as ChecklistItem[]) || []);
    setEvents((e.data as TaskEvent[]) || []);
  }, [id]);
  useEffect(() => { loadExtras(); }, [loadExtras]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  if (id && !task) {
    return (
      <Drawer onClose={onClose}>
        <p className="text-mute">Tarefa não encontrada. Ela pode ter sido apagada ou não ser desta agência.</p>
      </Drawer>
    );
  }

  const set = (p: Partial<Draft>) => { setD((x) => ({ ...x, ...p })); setSaved(false); };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!d.title.trim()) return;
    setBusy(true); setErr("");
    const row = { ...d, title: d.title.trim(), description: d.description?.trim() || null };
    if (!id) {
      const { data: x, error } = await supabase.from("tasks").insert(row).select("id").single();
      if (error || !x) { setBusy(false); setErr(errText(error) || "Não consegui criar."); return; }
      if (owner) await supabase.from("task_members").insert({ task_id: x.id, user_id: owner, role: "responsavel" });
      await data.reload();
      setBusy(false);
      onOpen(x.id);
      return;
    }
    const { error } = await supabase.from("tasks").update(row).eq("id", id);
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    setSaved(true);
    await data.reload(); loadExtras();
  };

  // participantes (salva na hora)
  const setRole = async (uid: string, role: TaskRole | null) => {
    if (!id) return;
    setErr("");
    if (role === "responsavel") {
      const cur = ownerOf(task!);
      if (cur && cur !== uid) await supabase.from("task_members").update({ role: "colaborador" }).eq("task_id", id).eq("user_id", cur);
    }
    const { error } = role
      ? await supabase.from("task_members").upsert({ task_id: id, user_id: uid, role }, { onConflict: "task_id,user_id" })
      : await supabase.from("task_members").delete().eq("task_id", id).eq("user_id", uid);
    if (error) setErr(errText(error));
    await data.reload(); loadExtras();
  };

  // checklist
  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newItem.trim();
    if (!id || !text) return;
    setNewItem("");
    await supabase.from("task_checklist_items").insert({ task_id: id, text, position: items.length });
    loadExtras();
  };
  const toggleItem = async (it: ChecklistItem) => {
    setItems((x) => x.map((y) => (y.id === it.id ? { ...y, done: !y.done } : y)));
    await supabase.from("task_checklist_items").update({ done: !it.done }).eq("id", it.id);
  };
  const delItem = async (it: ChecklistItem) => {
    setItems((x) => x.filter((y) => y.id !== it.id));
    await supabase.from("task_checklist_items").delete().eq("id", it.id);
  };

  // subtarefas (tarefas filhas, herdam cliente/categoria)
  const subs = id ? data.tasks.filter((t) => t.parent_id === id) : [];
  const addSub = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSub.trim();
    if (!id || !title) return;
    setNewSub("");
    const { error } = await supabase.from("tasks").insert({ title, parent_id: id, client_id: d.client_id, category_id: d.category_id, delivery_id: d.delivery_id, post_id: d.post_id });
    if (error) setErr(errText(error));
    data.reload();
  };
  const toggleSub = async (s: Task) => {
    const { error } = await supabase.from("tasks").update({ status: s.status === "concluida" ? "a_fazer" : "concluida" }).eq("id", s.id);
    if (error) setErr(errText(error));
    data.reload();
  };

  // dependências
  const myDeps = id ? data.deps.filter((x) => x.task_id === id) : [];
  const dependents = id ? data.deps.filter((x) => x.depends_on === id) : [];
  const taskById = Object.fromEntries(data.tasks.map((t) => [t.id, t]));
  const candidates = data.tasks.filter((t) => t.id !== id && t.parent_id !== id && isOpen(t) && !myDeps.some((x) => x.depends_on === t.id));
  const addDep = async () => {
    if (!id || !depPick) return;
    setErr("");
    const { error } = await supabase.from("task_dependencies").insert({ task_id: id, depends_on: depPick });
    if (error) setErr(errText(error));
    setDepPick("");
    data.reload();
  };
  const delDep = async (dep: string) => {
    await supabase.from("task_dependencies").delete().eq("task_id", id!).eq("depends_on", dep);
    data.reload();
  };
  const blocking = id ? blockers(id, data.deps, data.tasks) : [];

  const del = async () => {
    await supabase.from("tasks").delete().eq("id", id!);
    await data.reload();
    onClose();
  };

  const typesHere = data.types.filter((y) => !y.archived && (!d.category_id || y.category_id === d.category_id));
  const parent = d.parent_id ? taskById[d.parent_id] : null;

  return (
    <Drawer onClose={onClose}>
      <form onSubmit={save}>
        {parent && <button type="button" className="mb-2 text-sm font-semibold text-mute hover:text-ink" onClick={() => onOpen(parent.id)}>← {parent.title}</button>}
        <label className="sr-only" htmlFor="tt">Título</label>
        <input id="tt" className="w-full bg-transparent text-2xl font-extrabold tracking-tight outline-none placeholder:text-mute/60" placeholder="O que precisa ser feito?"
          value={d.title} onChange={(e) => set({ title: e.target.value })} autoFocus={!id} required />
        {blocking.length > 0 && (
          <p className="mt-2 rounded-lg bg-warn/10 p-2 text-sm text-warn">Bloqueada até concluir: {blocking.map((b) => b.title).join(", ")}</p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="ts">Status</label>
            <select id="ts" className="field" value={d.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
              {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => <option key={s} value={s} disabled={s === "concluida" && blocking.length > 0}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="tp">Prioridade</label>
            <select id="tp" className="field" value={d.priority} onChange={(e) => set({ priority: e.target.value as TaskPriority })}>
              {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="tdd">Prazo</label>
            <input id="tdd" type="date" className="field" value={due.date} onChange={(e) => set({ due_at: toIso(e.target.value, due.time || "18:00") })} />
          </div>
          <div>
            <label className="label" htmlFor="tdt">Hora</label>
            <input id="tdt" type="time" className="field" value={due.time} disabled={!due.date} onChange={(e) => set({ due_at: toIso(due.date, e.target.value) })} />
          </div>
          <div>
            <label className="label" htmlFor="tc">Categoria</label>
            <select id="tc" className="field" value={d.category_id || ""} onChange={(e) => set({ category_id: e.target.value || null, type_id: null })}>
              <option value="">—</option>
              {data.cats.filter((c) => !c.archived || c.id === d.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ty">Tipo de material</label>
            <select id="ty" className="field" value={d.type_id || ""} onChange={(e) => {
              const y = data.types.find((x) => x.id === e.target.value);
              set({ type_id: e.target.value || null, ...(y?.category_id && !d.category_id ? { category_id: y.category_id } : {}) });
            }}>
              <option value="">—</option>
              {typesHere.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <label className="label" htmlFor="tcl">Cliente</label>
            <select id="tcl" className="field" value={d.client_id || ""} disabled={!!d.parent_id} onChange={(e) => set({ client_id: e.target.value || null, delivery_id: null, post_id: null })}>
              <option value="">Nenhum (tarefa interna)</option>
              {data.clients.filter((c) => !c.archived || c.id === d.client_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          {d.client_id && (
            <>
              <div>
                <label className="label" htmlFor="tde">Entrega</label>
                <select id="tde" className="field" value={d.delivery_id || ""} onChange={(e) => set({ delivery_id: e.target.value || null, post_id: null })}>
                  <option value="">—</option>
                  {dels.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="tpo">Post</label>
                <select id="tpo" className="field" value={d.post_id || ""} disabled={!d.delivery_id} onChange={(e) => set({ post_id: e.target.value || null })}>
                  <option value="">—</option>
                  {posts.map((x) => <option key={x.id} value={x.id}>{KIND_LABEL[x.kind]} {x.number}{x.title ? ` · ${x.title}` : ""}</option>)}
                </select>
              </div>
            </>
          )}
          {!id && (
            <div className="col-span-2">
              <label className="label" htmlFor="tow">Responsável principal</label>
              <select id="tow" className="field" value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">Sem responsável</option>
                {data.people.map((p) => <option key={p.user_id} value={p.user_id}>{personName(p)}{p.user_id === data.me ? " (eu)" : ""}</option>)}
              </select>
            </div>
          )}
          <div className="col-span-2">
            <label className="label" htmlFor="tds">Descrição / briefing</label>
            <textarea id="tds" className="field min-h-24" value={d.description || ""} onChange={(e) => set({ description: e.target.value })} />
          </div>
        </div>
        {err && <p className="mt-3 text-sm font-semibold text-bad" role="alert">{err}</p>}
        <div className="mt-4 flex items-center gap-2">
          <button className="btn-pri" disabled={busy || !d.title.trim()}>{busy ? "Salvando…" : id ? (saved ? "Salvo ✓" : "Salvar") : "Criar tarefa"}</button>
          <button type="button" className="btn" onClick={onClose}>Fechar</button>
          {id && <span className="ml-auto"><DeleteButton title="Apagar tarefa?" detail="Apaga a tarefa, as subtarefas, o checklist e o histórico dela." onConfirm={del} /></span>}
        </div>
      </form>

      {id && task && (
        <div className="mt-8 grid gap-8">
          {/* Participantes */}
          <section>
            <h3 className="font-extrabold tracking-tight">Pessoas</h3>
            <p className="text-xs text-mute">Responsável responde pela entrega, colaboradores ajudam, observadores só acompanham.</p>
            <ul className="mt-3 grid gap-2">
              {data.people.map((p) => {
                const role = task.task_members?.find((m) => m.user_id === p.user_id)?.role || "";
                return (
                  <li key={p.user_id} className="flex items-center gap-3">
                    <Avatar name={personName(p)} color="#6b6a67" url={null} className="size-7 text-xs" />
                    <span className={`min-w-0 flex-1 truncate text-sm ${role ? "font-semibold" : "text-mute"}`}>{personName(p)}{p.user_id === data.me ? " (eu)" : ""}</span>
                    <select className="field w-40 py-1 text-sm" aria-label={`Papel de ${personName(p)}`} value={role}
                      onChange={(e) => setRole(p.user_id, (e.target.value || null) as TaskRole | null)}>
                      <option value="">—</option>
                      {(Object.keys(ROLE_LABEL) as TaskRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Subtarefas */}
          {!d.parent_id && (
            <section>
              <h3 className="font-extrabold tracking-tight">Subtarefas {subs.length > 0 && <span className="text-mute">{subs.filter((s) => s.status === "concluida").length}/{subs.length}</span>}</h3>
              <ul className="mt-2 grid gap-1">
                {subs.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-[var(--color-ok)]" checked={s.status === "concluida"} onChange={() => toggleSub(s)} aria-label={`Concluir ${s.title}`} />
                    <button className={`min-w-0 flex-1 truncate text-left text-sm hover:underline ${s.status === "concluida" ? "text-mute line-through" : ""}`} onClick={() => onOpen(s.id)}>{s.title}</button>
                    <span className="text-xs text-mute">{personName(peopleById[ownerOf(s) || ""]) === "—" ? "" : personName(peopleById[ownerOf(s)!])}{s.due_at ? ` · ${fmtDate(s.due_at)}` : ""}</span>
                  </li>
                ))}
              </ul>
              <form className="mt-2 flex gap-2" onSubmit={addSub}>
                <input className="field" placeholder="Nova subtarefa" aria-label="Nova subtarefa" value={newSub} onChange={(e) => setNewSub(e.target.value)} />
                <button className="btn shrink-0" disabled={!newSub.trim()}>Adicionar</button>
              </form>
            </section>
          )}

          {/* Checklist */}
          <section>
            <h3 className="font-extrabold tracking-tight">Checklist {items.length > 0 && <span className="text-mute">{items.filter((i) => i.done).length}/{items.length}</span>}</h3>
            <ul className="mt-2 grid gap-1">
              {items.map((it) => (
                <li key={it.id} className="group flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-[var(--color-ok)]" checked={it.done} onChange={() => toggleItem(it)} aria-label={it.text} />
                  <span className={`min-w-0 flex-1 text-sm ${it.done ? "text-mute line-through" : ""}`}>{it.text}</span>
                  <button className="text-xs text-mute opacity-0 hover:text-bad group-hover:opacity-100 focus:opacity-100" onClick={() => delItem(it)} aria-label={`Tirar ${it.text}`}>Tirar</button>
                </li>
              ))}
            </ul>
            <form className="mt-2 flex gap-2" onSubmit={addItem}>
              <input className="field" placeholder="Novo item" aria-label="Novo item do checklist" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
              <button className="btn shrink-0" disabled={!newItem.trim()}>Adicionar</button>
            </form>
          </section>

          {/* Dependências */}
          <section>
            <h3 className="font-extrabold tracking-tight">Depende de</h3>
            <p className="text-xs text-mute">Esta tarefa só pode ser concluída depois destas.</p>
            <ul className="mt-2 grid gap-1">
              {myDeps.map((x) => {
                const t = taskById[x.depends_on];
                if (!t) return null;
                return (
                  <li key={x.depends_on} className="flex items-center gap-2 text-sm">
                    <span className={`chip ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                    <button className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => onOpen(t.id)}>{t.title}</button>
                    <button className="text-xs text-mute hover:text-bad" onClick={() => delDep(x.depends_on)}>Tirar</button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex gap-2">
              <select className="field" aria-label="Escolher tarefa" value={depPick} onChange={(e) => setDepPick(e.target.value)}>
                <option value="">Escolher tarefa aberta…</option>
                {candidates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
              <button className="btn shrink-0" disabled={!depPick} onClick={addDep}>Adicionar</button>
            </div>
            {dependents.length > 0 && (
              <p className="mt-2 text-xs text-mute">Travando: {dependents.map((x) => taskById[x.task_id]?.title).filter(Boolean).join(", ")}</p>
            )}
          </section>

          {/* Histórico */}
          <section>
            <h3 className="font-extrabold tracking-tight">Histórico</h3>
            <ul className="mt-2 grid gap-1.5 text-sm">
              {events.map((e) => (
                <li key={e.id} className="flex gap-2">
                  <span className="min-w-0 flex-1"><b>{personName(peopleById[e.actor || ""]) === "—" ? "Sistema" : personName(peopleById[e.actor!])}</b> {eventLine(e, peopleById)}</span>
                  <span className="shrink-0 text-xs text-mute">{relTime(e.created_at)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Drawer>
  );
}

function pick(t: Task): Draft {
  const { title, description, client_id, delivery_id, post_id, category_id, type_id, due_at, priority, status, parent_id } = t;
  return { title, description, client_id, delivery_id, post_id, category_id, type_id, due_at, priority, status, parent_id };
}

function eventLine(e: TaskEvent, people: Record<string, Person>) {
  const x = e.detail as Record<string, string | null>;
  switch (e.kind) {
    case "created": return "criou a tarefa";
    case "status": return `mudou o status para ${STATUS_LABEL[x.to as TaskStatus] || x.to}`;
    case "due": return x.to ? `mudou o prazo para ${fmtDate(x.to, true)}` : "tirou o prazo";
    case "priority": return `mudou a prioridade para ${PRIORITY_LABEL[x.to as TaskPriority] || x.to}`;
    case "title": return `renomeou para “${x.to}”`;
    case "member": return `colocou ${personName(people[x.user_id || ""])} como ${ROLE_LABEL[x.role as TaskRole]?.toLowerCase() || x.role}`;
    case "member_removed": return `tirou ${personName(people[x.user_id || ""])} da tarefa`;
    default: return e.kind;
  }
}

function Drawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose} role="dialog" aria-modal="true" aria-label="Tarefa">
      <div className="h-full w-full max-w-xl overflow-y-auto border-l border-line bg-card p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

