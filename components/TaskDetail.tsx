"use client";
import MentionBox, { CommentText } from "@/components/MentionBox";
import { useEffect, useState } from "react";
import DeleteButton from "@/components/Confirm";
import { supabase } from "@/lib/supabase";
import { fmtDate, localParts, relTime, toIso } from "@/lib/dates";
import { APPROVAL_CHIP, PRIORITIES, initials, isLate, memberName, type Board, type Task } from "@/lib/tasks";
import { coverOf, thumb } from "@/lib/drive";
import Link from "next/link";
import { Calendar, TimeInput } from "@/components/DateInput";
import { saveTemplate, toTrash } from "@/lib/templates";

type Item = { id: string; text: string; done: boolean; position: number };
type Comment = { id: string; user_id: string | null; body: string; created_at: string };
type Ev = { id: string; user_id: string | null; kind: string; detail: string | null; created_at: string };

const EV: Record<string, string> = { create: "criou a demanda", move: "moveu", assign: "atribuiu a", due: "mudou o prazo para" };

export default function TaskDetail({ task, b, onClose, onChanged }: { task: Task; b: Board; onClose: () => void; onChanged: () => void }) {
  const [t, setT] = useState(task);
  const [items, setItems] = useState<Item[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [newItem, setNewItem] = useState("");
  const [err, setErr] = useState("");
  
  const loadExtra = async () => {
    const [i, c, e] = await Promise.all([
      supabase.from("task_checklist").select("id,text,done,position").eq("task_id", task.id).order("position"),
      supabase.from("task_comments").select("id,user_id,body,created_at").eq("task_id", task.id).order("created_at"),
      supabase.from("task_events").select("id,user_id,kind,detail,created_at").eq("task_id", task.id).order("created_at", { ascending: false }).limit(50),
    ]);
    setItems((i.data as Item[]) || []); setComments((c.data as Comment[]) || []); setEvents((e.data as Ev[]) || []);
  };
  useEffect(() => { loadExtra(); }, [task.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setT((cur) => ({ ...task, title: cur.title, description: cur.description })); }, [task]);

  const fail = (e: { message: string } | null) => { if (e) { setErr("Não deu para salvar. Tente de novo."); return true; } setErr(""); return false; };

  const save = async (patch: Partial<Task>) => {
    setT((x) => ({ ...x, ...patch }));
    const { error } = await supabase.from("tasks").update(patch).eq("id", t.id);
    if (!fail(error)) { onChanged(); if ("column_id" in patch || "due_at" in patch) loadExtra(); }
  };

  const toggleAssignee = async (uid: string) => {
    const on = t.task_assignees.some((a) => a.user_id === uid);
    setT((x) => ({ ...x, task_assignees: on ? x.task_assignees.filter((a) => a.user_id !== uid) : [...x.task_assignees, { user_id: uid }] }));
    const { error } = on
      ? await supabase.from("task_assignees").delete().eq("task_id", t.id).eq("user_id", uid)
      : await supabase.from("task_assignees").insert({ task_id: t.id, user_id: uid });
    if (!fail(error)) { onChanged(); loadExtra(); }
  };

  const toggleLabel = async (lid: string) => {
    const label = b.labels.find((l) => l.id === lid);
    const group = b.groups.find((g) => g.id === label?.group_id);
    const on = t.task_labels.some((l) => l.label_id === lid);
    // grupo exclusivo (ex.: Formato): marcar um tira os outros do mesmo grupo
    const drop = !on && group?.exclusive
      ? t.task_labels.filter((l) => b.labels.find((x) => x.id === l.label_id)?.group_id === group.id).map((l) => l.label_id)
      : [];
    setT((x) => ({ ...x, task_labels: on ? x.task_labels.filter((l) => l.label_id !== lid) : [...x.task_labels.filter((l) => !drop.includes(l.label_id)), { label_id: lid }] }));
    if (drop.length) await supabase.from("task_labels").delete().eq("task_id", t.id).in("label_id", drop);
    const { error } = on
      ? await supabase.from("task_labels").delete().eq("task_id", t.id).eq("label_id", lid)
      : await supabase.from("task_labels").insert({ task_id: t.id, label_id: lid });
    if (!fail(error)) onChanged();
  };

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newItem.trim().slice(0, 300);
    if (!text) return;
    setNewItem("");
    const { error } = await supabase.from("task_checklist").insert({ task_id: t.id, text, position: (items.at(-1)?.position ?? 0) + 1 });
    if (!fail(error)) { loadExtra(); onChanged(); }
  };
  const toggleItem = async (it: Item) => {
    setItems((xs) => xs.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)));
    const { error } = await supabase.from("task_checklist").update({ done: !it.done }).eq("id", it.id);
    if (!fail(error)) onChanged();
  };
  const removeItem = async (it: Item) => {
    setItems((xs) => xs.filter((x) => x.id !== it.id));
    const { error } = await supabase.from("task_checklist").delete().eq("id", it.id);
    if (!fail(error)) onChanged();
  };

  const comment = async (body: string, mentions: string[]) => {
    const { error } = await supabase.from("task_comments").insert({ task_id: t.id, body, user_id: b.me, mentions });
    if (fail(error)) return false;
    loadExtra();
    return true;
  };
  const removeComment = async (id: string) => {
    const { error } = await supabase.from("task_comments").delete().eq("id", id);
    if (!fail(error)) loadExtra();
  };

  const remove = async () => {
    const { error } = await toTrash("task", t.id);
    if (!fail(error)) { onChanged(); onClose(); }
  };

  const due = localParts(t.due_at);
  const setDue = (date: string, time: string, hasTime: boolean) =>
    save({ due_at: date ? toIso(date, hasTime && time ? time : "12:00") : null, due_has_time: !!date && hasTime && !!time });
  const col = b.columns.find((c) => c.id === t.column_id);
  const name = (uid: string | null) => (uid ? memberName(b.members.find((m) => m.user_id === uid)) : "Cliente");
  const done = items.filter((i) => i.done).length;

  const [menu, setMenu] = useState<{ kind: string; x: number; y: number } | null>(null);
  const [feed, setFeed] = useState<"tudo" | "comentarios">("tudo");
  const [tplName, setTplName] = useState("");
  const [tplMsg, setTplMsg] = useState("");
  const saveTpl = async () => {
    const n = tplName.trim();
    if (!n) return;
    const { error } = await saveTemplate("demanda", n, {
      title: t.title, description: t.description || null, priority: t.priority,
      checklist: items.map((i) => i.text), labels: t.task_labels.map((l) => l.label_id),
    });
    setTplMsg(error ? "Não deu para salvar." : "Modelo salvo. Aparece em Nova demanda.");
    if (!error) setTplName("");
  };
  const openMenu = (kind: string) => (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu(menu?.kind === kind ? null : { kind, x: Math.max(8, Math.min(r.left, window.innerWidth - 264)), y: r.bottom + 6 });
  };
  const client = b.clients.find((c) => c.id === t.client_id);
  const who = t.task_assignees.map((a) => b.members.find((m) => m.user_id === a.user_id)).filter(Boolean) as typeof b.members;
  const doneCol = b.columns.find((c) => c.role === "concluido");
  const late = isLate(t) && col?.role !== "concluido";
  const prio = PRIORITIES.find((p) => p.v === t.priority) || PRIORITIES[1];
  const activity = [
    ...comments.map((c) => ({ k: "c" as const, id: c.id, at: c.created_at, c })),
    ...(feed === "tudo" ? events.map((e) => ({ k: "e" as const, id: e.id, at: e.created_at, e })) : []),
  ].sort((x, y) => x.at.localeCompare(y.at));
  const subs = b.tasks.filter((x) => x.parent_id === t.id);
  const parent = t.parent_id ? b.tasks.find((x) => x.id === t.parent_id) : null;
  const val = "flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left text-sm transition hover:bg-white/5";
  const check = <svg viewBox="0 0 24 24" className="ml-auto size-4 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="m5 12 5 5L20 7" /></svg>;
  const today = new Date();
  const dayIso = (n: number) => { const x = new Date(today); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); };
  const monday = (() => { const x = new Date(today); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); return x.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); })();

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { if (menu) setMenu(null); else onClose(); } };
    window.addEventListener("keydown", k);
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = o; };
  }, [onClose, menu]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={t.title}>
      <div className="flex h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-t-2xl border border-line bg-card shadow-2xl shadow-black/60 sm:h-[90dvh] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Topo: caminho + ações */}
        <header className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm">
          <nav className="flex min-w-0 flex-1 items-center gap-1.5 text-mute" aria-label="Caminho">
            <span className="shrink-0">Demandas</span>
            {client && <><span className="text-mute/50">/</span><span className="truncate">{client.name}</span></>}
            {parent && <><span className="text-mute/50">/</span><Link href={`/demandas?d=${parent.id}`} className="truncate hover:text-ink">{parent.title}</Link></>}
          </nav>
          <span className="hidden text-xs text-mute sm:inline">Criada {relTime(t.created_at)}</span>
          <button className="btn h-9 gap-1.5 px-2.5 text-sm" onClick={(e) => { setTplMsg(""); setTplName(t.title); openMenu("tpl")(e); }} title="Salvar como modelo">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 17.5h7M17.5 14v7" /></svg>
            <span className="hidden sm:inline">Modelo</span>
          </button>
          <DeleteButton label="Apagar" title="Apagar esta demanda?" detail="Vai para a lixeira com as subtarefas, checklist e comentários. Dá para restaurar por 30 dias." onConfirm={remove} />
          <button className="grid size-8 place-items-center rounded-lg text-mute hover:bg-paper hover:text-ink" onClick={onClose} aria-label="Fechar">✕</button>
        </header>

        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_380px] md:overflow-hidden">
          {/* Esquerda: a tarefa */}
          <section className="min-w-0 px-5 py-5 md:overflow-y-auto md:px-10 md:py-7">
            <div className="mb-3 flex items-center gap-2">
              <button className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide text-white" style={{ background: col?.color || "#666" }} onClick={openMenu("status")}>
                {col?.name || "Sem coluna"}
                <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {doneCol && col?.role !== "concluido" && (
                <button className="grid size-7 place-items-center rounded-md border border-line text-mute hover:border-ok hover:text-ok" title={`Mover para ${doneCol.name}`} aria-label={`Mover para ${doneCol.name}`} onClick={() => save({ column_id: doneCol.id })}>
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="m5 12 5 5L20 7" /></svg>
                </button>
              )}
            </div>
            <textarea className="w-full resize-none bg-transparent text-2xl font-extrabold leading-tight outline-none focus:ring-0 md:text-[28px]" rows={t.title.length > 40 ? 2 : 1} maxLength={200}
              value={t.title} aria-label="Título"
              onChange={(e) => setT({ ...t, title: e.target.value })}
              onBlur={() => { const v = t.title.trim(); if (v && v !== task.title) save({ title: v }); else setT({ ...t, title: task.title }); }} />

            {/* Propriedades em linhas, como no ClickUp */}
            <dl className="mt-4 grid gap-x-8 gap-y-0.5 sm:grid-cols-2">
              <Prop icon="status" label="Status">
                <button className={val} onClick={openMenu("status")}><span className="size-2.5 shrink-0 rounded-full" style={{ background: col?.color }} /><span className="truncate font-semibold">{col?.name}</span></button>
              </Prop>
              <Prop icon="who" label="Responsáveis">
                <button className={val} onClick={openMenu("who")}>
                  {who.length ? <>
                    <span className="flex -space-x-1.5">{who.slice(0, 4).map((m) => <span key={m.user_id} className="grid size-6 place-items-center rounded-full border-2 border-card bg-gradient-to-br from-accent to-accent2 text-[10px] font-extrabold text-[#1a0d00]">{initials(memberName(m))}</span>)}</span>
                    <span className="truncate">{who.length === 1 ? memberName(who[0]) : `${who.length} pessoas`}</span>
                  </> : <span className="text-mute">Vazio</span>}
                </button>
              </Prop>
              <Prop icon="due" label="Prazo">
                <button className={`${val} ${late ? "text-bad" : ""}`} onClick={openMenu("due")}>
                  {t.due_at ? <span className="num font-semibold">{fmtDate(t.due_at)}{t.due_has_time ? ` · ${due.time}` : ""}{late ? " · atrasada" : ""}</span> : <span className="text-mute">Vazio</span>}
                </button>
              </Prop>
              <Prop icon="prio" label="Prioridade">
                <button className={`${val} ${prio.cls} font-semibold`} onClick={openMenu("prio")}>
                  <svg viewBox="0 0 24 24" className="size-4" fill={t.priority >= 2 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M5 21V4h11l-1.5 4L16 12H7" /></svg>{prio.label}
                </button>
              </Prop>
              <Prop icon="client" label="Cliente">
                <button className={val} onClick={openMenu("client")}>{client ? <span className="truncate">{client.name}</span> : <span className="text-mute">Vazio</span>}</button>
              </Prop>
              {b.groups.map((g) => {
                const ls = b.labels.filter((l) => l.group_id === g.id);
                if (!ls.length) return null;
                const on = ls.filter((l) => t.task_labels.some((x) => x.label_id === l.id));
                return (
                  <Prop key={g.id} icon="tag" label={g.name}>
                    <button className={`${val} flex-wrap`} onClick={openMenu(`g:${g.id}`)}>
                      {on.length ? on.map((l) => <span key={l.id} className="rounded px-1.5 py-0.5 text-[11px] font-bold" style={{ background: l.color + "2e", color: l.color }}>{l.name}</span>) : <span className="text-mute">Vazio</span>}
                    </button>
                  </Prop>
                );
              })}
            </dl>
            {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}

            {t.delivery_id && !t.post && (
              <Link href={`/entregas/${t.delivery_id}`} className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-line bg-raised p-3 hover:border-mute/60">
                <span className="text-sm"><b>Cronograma da entrega</b><span className="block text-xs text-mute">O card anda sozinho conforme o cliente responde</span></span>
                <span className="shrink-0 text-sm font-semibold text-accent">Abrir →</span>
              </Link>
            )}
            {t.post && (() => {
              const p = t.post!, cv = coverOf(p), chip = APPROVAL_CHIP[p.approval];
              return (
                <Link href={`/entregas/${p.delivery_id}`} className="mt-6 flex items-center gap-3 rounded-xl border border-line bg-raised p-2.5 hover:border-mute/60">
                  <span className="h-14 w-11 shrink-0 overflow-hidden rounded-md bg-paper">{cv && <img src={thumb(cv, 160)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`chip ${chip.cls}`}>{chip.text}</span>
                    {p.approval === "ajuste" && p.approval_note && <span className="mt-1 block truncate text-sm">“{p.approval_note}”</span>}
                    <span className="mt-1 block text-xs text-mute">Post da entrega · a aprovação é do cliente</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-accent">Abrir na entrega →</span>
                </Link>
              );
            })()}

            <h3 className="mb-2 mt-7 text-sm font-extrabold">Descrição</h3>
            <textarea id="desc" className="min-h-24 w-full resize-y rounded-lg border border-transparent bg-transparent px-3 py-2 text-sm leading-relaxed outline-none transition hover:border-line focus:border-accent/60 focus:bg-raised" placeholder="Adicionar descrição: briefing, referências, links do Drive…" value={t.description || ""} aria-label="Descrição"
              onChange={(e) => setT({ ...t, description: e.target.value })}
              onBlur={() => { if ((t.description || "") !== (task.description || "")) save({ description: t.description?.trim() || null }); }} />
            <Links text={t.description || ""} />

            {subs.length > 0 && (
              <section className="mt-7">
                <h3 className="text-sm font-extrabold">Subtarefas <span className="num font-semibold text-mute">{subs.filter((x) => b.columns.find((c) => c.id === x.column_id)?.role === "concluido").length}/{subs.length}</span></h3>
                <ul className="mt-2 overflow-hidden rounded-lg border border-line">
                  {subs.map((x) => {
                    const c = b.columns.find((cc) => cc.id === x.column_id);
                    const w = x.task_assignees.map((a) => b.members.find((m) => m.user_id === a.user_id)).filter(Boolean) as typeof b.members;
                    return (
                      <li key={x.id} className="border-b border-line last:border-0">
                        <Link href={`/demandas?d=${x.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-white/5">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: c?.color }} />
                          <span className={`min-w-0 flex-1 truncate font-semibold ${c?.role === "concluido" ? "text-mute line-through" : ""}`}>{x.title}</span>
                          <span className="hidden shrink-0 text-xs text-mute sm:inline">{c?.name}</span>
                          <span className="flex shrink-0 -space-x-1.5">{w.length ? w.slice(0, 3).map((m) => <span key={m.user_id} title={memberName(m)} className="grid size-6 place-items-center rounded-full border-2 border-card bg-gradient-to-br from-accent to-accent2 text-[10px] font-extrabold text-[#1a0d00]">{initials(memberName(m))}</span>) : <span className="text-xs text-mute">—</span>}</span>
                          {x.due_at && <span className="num w-12 shrink-0 text-right text-xs text-mute">{fmtDate(x.due_at)}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section className="mt-7">
              <h3 className="flex items-center gap-2 text-sm font-extrabold">Checklist {items.length > 0 && <span className="num text-xs font-semibold text-mute">{done}/{items.length}</span>}</h3>
              {t.title.startsWith("Gravação ·") && <p className="mt-1 text-xs text-mute">Marque cada reels quando gravar: ele entra na checklist da Edição do mês. Concluir este card marca todos.</p>}
              {t.title.startsWith("Edição ·") && <p className="mt-1 text-xs text-mute">Marque cada reels quando editar: ele vira uma demanda própria em Revisão interna e segue para o cliente. Concluir este card marca todos.</p>}
              {items.length > 0 && <div className="mt-2 h-1 overflow-hidden rounded-full bg-paper"><div className="h-full bg-ok transition-all" style={{ width: `${(done / items.length) * 100}%` }} /></div>}
              <ul className="mt-2 grid">
                {items.map((it) => (
                  <li key={it.id} className="group flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-white/5">
                    <input type="checkbox" className="size-4 shrink-0" checked={it.done} onChange={() => toggleItem(it)} aria-label={it.text} />
                    <span className={`min-w-0 flex-1 text-sm ${it.done ? "text-mute line-through" : ""}`}>{it.text}</span>
                    <button className="text-xs text-mute opacity-0 hover:text-bad group-hover:opacity-100 focus:opacity-100" onClick={() => removeItem(it)} aria-label={`Apagar ${it.text}`}>✕</button>
                  </li>
                ))}
              </ul>
              <form className="mt-1 flex items-center gap-2.5 px-2" onSubmit={addItem}>
                <span className="grid size-4 shrink-0 place-items-center text-mute">+</span>
                <input className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-mute" placeholder="Adicionar item (Enter)" value={newItem} onChange={(e) => setNewItem(e.target.value)} aria-label="Novo item da checklist" />
              </form>
            </section>
          </section>

          {/* Direita: atividade */}
          <aside className="flex min-h-[420px] min-w-0 flex-col border-t border-line bg-[#171411] md:min-h-0 md:border-l md:border-t-0">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h3 className="text-sm font-extrabold">Atividade</h3>
              <div className="flex rounded-lg border border-line p-0.5 text-xs font-semibold">
                {(["tudo", "comentarios"] as const).map((k) => (
                  <button key={k} onClick={() => setFeed(k)} aria-pressed={feed === k} className={`rounded-md px-2 py-1 ${feed === k ? "bg-paper text-ink" : "text-mute hover:text-ink"}`}>
                    {k === "tudo" ? "Tudo" : `Comentários${comments.length ? ` ${comments.length}` : ""}`}
                  </button>
                ))}
              </div>
            </div>
            <ul className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {activity.map((a) => a.k === "e" ? (
                <li key={a.id} className="flex gap-2 text-xs text-mute">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-mute/50" />
                  <span className="min-w-0 flex-1"><b className="font-semibold text-ink/80">{a.e.user_id ? name(a.e.user_id) : "Automático"}</b> {EV[a.e.kind] || a.e.kind}{a.e.detail ? <> <b className="font-semibold text-ink/80">{a.e.detail}</b></> : null}</span>
                  <span className="shrink-0">{relTime(a.e.created_at)}</span>
                </li>
              ) : (
                <li key={a.id} className="rounded-xl border border-line bg-card p-3">
                  <p className="flex items-center gap-2 text-xs text-mute">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-accent2 text-[10px] font-extrabold text-[#1a0d00]">{initials(name(a.c.user_id))}</span>
                    <b className="text-ink">{name(a.c.user_id)}</b> · {relTime(a.c.created_at)}
                    {a.c.user_id === b.me && <button className="ml-auto hover:text-bad" onClick={() => removeComment(a.c.id)}>apagar</button>}
                  </p>
                  <div className="mt-1.5 text-sm"><CommentText body={a.c.body} members={b.members} /></div>
                </li>
              ))}
              {activity.length === 0 && <li className="text-sm text-mute">Nenhum comentário ainda. Quem está na demanda recebe aviso de cada comentário novo; use @ para chamar mais alguém.</li>}
            </ul>
            <div className="border-t border-line px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
              <MentionBox members={b.members} me={b.me} onSend={comment} />
            </div>
          </aside>
        </div>
      </div>

      {menu && (
        <>
          <div className="fixed inset-0 z-[70]" onClick={(e) => { e.stopPropagation(); setMenu(null); }} />
          <div className={`fixed z-[71] ${menu.kind === "due" ? "w-72" : "w-64"} rounded-xl border border-line bg-card p-1.5 shadow-2xl shadow-black/70`} style={{ left: Math.min(menu.x, window.innerWidth - 296), top: Math.max(8, Math.min(menu.y, window.innerHeight - (menu.kind === "due" ? 520 : 320))) }} onClick={(e) => e.stopPropagation()}>
            <div className={`grid gap-0.5 ${menu.kind === "due" ? "" : "max-h-72 overflow-y-auto"}`}>
              {menu.kind === "tpl" && (
                <form className="grid gap-2 p-1" onSubmit={(e) => { e.preventDefault(); saveTpl(); }}>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-mute">Salvar como modelo</p>
                  <input autoFocus className="field h-9 py-1 text-sm" maxLength={60} value={tplName} onChange={(e) => setTplName(e.target.value)} aria-label="Nome do modelo" />
                  <p className="text-xs text-mute">Guarda título, descrição, prioridade, marcadores e os {items.length} itens da checklist.</p>
                  <button className="btn-pri h-9 text-sm" disabled={!tplName.trim()}>Salvar modelo</button>
                  {tplMsg && <p className="text-xs font-semibold text-accent">{tplMsg}</p>}
                </form>
              )}
              {menu.kind === "status" && b.columns.map((c) => (
                <button key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-semibold hover:bg-paper" onClick={() => { save({ column_id: c.id }); setMenu(null); }}>
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: c.color }} />{c.name}{c.id === t.column_id && check}
                </button>
              ))}
              {menu.kind === "who" && b.members.map((m) => (
                <button key={m.user_id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper" onClick={() => toggleAssignee(m.user_id)}>
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-accent2 text-[10px] font-extrabold text-[#1a0d00]">{initials(memberName(m))}</span>
                  <span className="min-w-0 flex-1 truncate">{memberName(m)}{m.user_id === b.me ? " (você)" : ""}</span>
                  {t.task_assignees.some((a) => a.user_id === m.user_id) && check}
                </button>
              ))}
              {menu.kind === "due" && <>
                {[["Hoje", dayIso(0)], ["Amanhã", dayIso(1)], ["Próxima segunda", monday], ["Daqui a 1 semana", dayIso(7)]].map(([l, v]) => (
                  <button key={l} className="rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper" onClick={() => { setDue(v, due.time, t.due_has_time); setMenu(null); }}>{l}</button>
                ))}
                <div className="mt-1 border-t border-line px-1 pt-2"><Calendar key={due.date} value={due.date} onPick={(v) => setDue(v, due.time, t.due_has_time)} /></div>
                {t.due_at && (
                  <div className="mt-1 flex items-center gap-2 px-1">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-mute">
                      <input type="checkbox" checked={t.due_has_time} onChange={(e) => setDue(due.date, due.time || "09:00", e.target.checked)} /> Com horário
                    </label>
                    {t.due_has_time && <TimeInput className="ml-auto h-8 w-24 py-1 text-sm" value={due.time} aria-label="Horário" onChange={(v) => setDue(due.date, v, true)} />}
                  </div>
                )}
                {t.due_at && <button className="mt-1 rounded-lg px-2 py-1.5 text-left text-sm text-bad hover:bg-bad/10" onClick={() => { save({ due_at: null, due_has_time: false }); setMenu(null); }}>Tirar prazo</button>}
              </>}
              {menu.kind === "prio" && [...PRIORITIES].reverse().map((p) => (
                <button key={p.v} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-semibold hover:bg-paper ${p.cls}`} onClick={() => { save({ priority: p.v }); setMenu(null); }}>
                  <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d="M5 21V4h11l-1.5 4L16 12H7v9z" /></svg>{p.label}{t.priority === p.v && check}
                </button>
              ))}
              {menu.kind === "client" && [{ id: "", name: "Sem cliente" }, ...b.clients].map((c) => (
                <button key={c.id || "none"} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper" onClick={() => { save({ client_id: c.id || null }); setMenu(null); }}>
                  <span className={`min-w-0 flex-1 truncate ${c.id ? "" : "text-mute"}`}>{c.name}</span>{(t.client_id || "") === c.id && check}
                </button>
              ))}
              {menu.kind.startsWith("g:") && (() => {
                const g = b.groups.find((x) => x.id === menu.kind.slice(2));
                return <>
                  {g?.exclusive && <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold text-mute">Escolha um só</p>}
                  {b.labels.filter((l) => l.group_id === g?.id).map((l) => (
                    <button key={l.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper" onClick={() => { toggleLabel(l.id); if (g?.exclusive) setMenu(null); }}>
                      <span className="rounded px-1.5 py-0.5 text-xs font-bold" style={{ background: l.color + "2e", color: l.color }}>{l.name}</span>
                      {t.task_labels.some((x) => x.label_id === l.id) && check}
                    </button>
                  ))}
                </>;
              })()}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  status: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  who: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  due: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
  prio: <path d="M5 21V4h11l-1.5 4L16 12H7" />,
  client: <><path d="M3 21h18M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /></>,
  tag: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
};

/** Uma linha de propriedade: ícone + nome à esquerda, valor clicável à direita. */
function Prop({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="flex w-32 shrink-0 items-center gap-2 text-sm text-mute">
        <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[icon]}</svg>
        <span className="truncate">{label}</span>
      </dt>
      <dd className="flex min-w-0 flex-1">{children}</dd>
    </div>
  );
}

/** Links da descrição viram botões (só http/https, abre em outra aba sem passar referência). */
function Links({ text }: { text: string }) {
  const urls = Array.from(new Set(text.match(/https?:\/\/[^\s<>"')]+/g) || [])).slice(0, 6);
  if (!urls.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {urls.map((u) => {
        let host = u;
        try { host = new URL(u).hostname.replace(/^www\./, ""); } catch { return null; }
        return <a key={u} href={u} target="_blank" rel="noopener noreferrer nofollow" className="chip border border-line bg-raised py-1 text-ink hover:border-accent">↗ {host}</a>;
      })}
    </div>
  );
}
