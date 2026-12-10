"use client";
import { useEffect, useState } from "react";
import Sheet from "@/components/Sheet";
import DeleteButton from "@/components/Confirm";
import { supabase } from "@/lib/supabase";
import { localParts, relTime, toIso } from "@/lib/dates";
import { APPROVAL_CHIP, PRIORITIES, initials, isLate, memberName, type Board, type Task } from "@/lib/tasks";
import { coverOf, thumb } from "@/lib/drive";
import Link from "next/link";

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
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"comentarios" | "historico">("comentarios");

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

  const comment = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = msg.trim().slice(0, 4000);
    if (!body) return;
    setMsg("");
    const { error } = await supabase.from("task_comments").insert({ task_id: t.id, body, user_id: b.me });
    if (!fail(error)) loadExtra();
  };
  const removeComment = async (id: string) => {
    const { error } = await supabase.from("task_comments").delete().eq("id", id);
    if (!fail(error)) loadExtra();
  };

  const remove = async () => {
    const { error } = await supabase.from("tasks").delete().eq("id", t.id);
    if (!fail(error)) { onChanged(); onClose(); }
  };

  const due = localParts(t.due_at);
  const setDue = (date: string, time: string, hasTime: boolean) =>
    save({ due_at: date ? toIso(date, hasTime && time ? time : "12:00") : null, due_has_time: !!date && hasTime && !!time });
  const col = b.columns.find((c) => c.id === t.column_id);
  const name = (uid: string | null) => (uid ? memberName(b.members.find((m) => m.user_id === uid)) : "Cliente");
  const done = items.filter((i) => i.done).length;

  return (
    <Sheet title={col ? col.name : "Demanda"} onClose={onClose} wide>
      <textarea className="mb-4 w-full resize-none bg-transparent text-xl font-extrabold leading-snug outline-none focus:ring-0" rows={t.title.length > 45 ? 2 : 1} maxLength={200}
            value={t.title} aria-label="Título"
            onChange={(e) => setT({ ...t, title: e.target.value })}
            onBlur={() => { const v = t.title.trim(); if (v && v !== task.title) save({ title: v }); else setT({ ...t, title: task.title }); }} />
      {t.delivery_id && !t.post && (
        <Link href={`/entregas/${t.delivery_id}`} className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-line bg-raised p-3 hover:border-mute/60">
          <span className="text-sm"><b>Cronograma da entrega</b><span className="block text-xs text-mute">O card anda sozinho conforme o cliente responde</span></span>
          <span className="shrink-0 text-sm font-semibold text-accent">Abrir →</span>
        </Link>
      )}
      {t.post && (() => {
        const p = t.post!, cv = coverOf(p), chip = APPROVAL_CHIP[p.approval];
        return (
          <Link href={`/entregas/${p.delivery_id}`} className="mb-5 flex items-center gap-3 rounded-xl border border-line bg-raised p-2.5 hover:border-mute/60">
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
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0">
          {(() => {
            const subs = b.tasks.filter((x) => x.parent_id === t.id);
            const parent = t.parent_id ? b.tasks.find((x) => x.id === t.parent_id) : null;
            return <>
              {parent && <Link href={`/demandas?d=${parent.id}`} className="mb-4 block text-sm font-semibold text-mute hover:text-ink">↳ Faz parte de <span className="text-ink">{parent.title}</span></Link>}
              {subs.length > 0 && (
                <div className="mb-5">
                  <h3 className="text-sm font-extrabold">Etapas deste post</h3>
                  <ul className="mt-2 grid gap-1.5">
                    {subs.map((x) => {
                      const col = b.columns.find((c) => c.id === x.column_id);
                      const who = x.task_assignees.map((a) => memberName(b.members.find((m) => m.user_id === a.user_id))).join(", ");
                      return (
                        <li key={x.id}>
                          <Link href={`/demandas?d=${x.id}`} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:border-mute/60">
                            <span className="size-2 shrink-0 rounded-full" style={{ background: col?.color }} />
                            <span className={`min-w-0 flex-1 truncate font-semibold ${col?.role === "concluido" ? "text-mute line-through" : ""}`}>{x.title}</span>
                            <span className="shrink-0 text-xs text-mute">{who || "sem responsável"}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>;
          })()}
          <label className="label" htmlFor="desc">Descrição</label>
          <textarea id="desc" className="field min-h-28" placeholder="Briefing, referências, links do Drive…" value={t.description || ""}
            onChange={(e) => setT({ ...t, description: e.target.value })}
            onBlur={() => { if ((t.description || "") !== (task.description || "")) save({ description: t.description?.trim() || null }); }} />
          <Links text={t.description || ""} />

          <h3 className="mt-6 flex items-baseline justify-between text-sm font-extrabold">
            Checklist {items.length > 0 && <span className="num text-xs font-semibold text-mute">{done}/{items.length}</span>}
          </h3>
          {items.length > 0 && (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-paper"><div className="h-full bg-ok transition-all" style={{ width: `${(done / items.length) * 100}%` }} /></div>
          )}
          <ul className="mt-2 grid gap-1">
            {items.map((it) => (
              <li key={it.id} className="group flex items-start gap-2 rounded-lg px-1 py-1 hover:bg-paper">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--color-ok)]" checked={it.done} onChange={() => toggleItem(it)} aria-label={it.text} />
                <span className={`min-w-0 flex-1 text-sm ${it.done ? "text-mute line-through" : ""}`}>{it.text}</span>
                <button className="text-xs text-mute opacity-60 hover:text-bad group-hover:opacity-100" onClick={() => removeItem(it)} aria-label={`Apagar ${it.text}`}>✕</button>
              </li>
            ))}
          </ul>
          <form className="mt-2 flex gap-2" onSubmit={addItem}>
            <input className="field py-2" placeholder="Adicionar item" value={newItem} onChange={(e) => setNewItem(e.target.value)} aria-label="Novo item da checklist" />
            <button className="btn shrink-0" disabled={!newItem.trim()}>+</button>
          </form>

          <div className="mt-6 flex gap-4 border-b border-line text-sm font-semibold" role="tablist">
            {(["comentarios", "historico"] as const).map((k) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`-mb-px border-b-2 pb-2 ${tab === k ? "border-accent text-ink" : "border-transparent text-mute hover:text-ink"}`}>
                {k === "comentarios" ? `Comentários${comments.length ? ` ${comments.length}` : ""}` : "Histórico"}
              </button>
            ))}
          </div>
          {tab === "comentarios" ? (
            <>
              <ul className="mt-3 grid gap-3">
                {comments.map((c) => (
                  <li key={c.id} className="flex gap-2.5">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-paper text-[11px] font-bold">{initials(name(c.user_id))}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-mute"><b className="text-ink">{name(c.user_id)}</b> · {relTime(c.created_at)}
                        {c.user_id === b.me && <button className="ml-2 hover:text-bad" onClick={() => removeComment(c.id)}>apagar</button>}</p>
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{c.body}</p>
                    </div>
                  </li>
                ))}
                {comments.length === 0 && <li className="text-sm text-mute">Nenhum comentário. Quem está na demanda recebe aviso de cada comentário novo.</li>}
              </ul>
              <form className="mt-3 flex gap-2" onSubmit={comment}>
                <textarea className="field min-h-11 resize-none py-2" rows={1} placeholder="Escrever comentário" value={msg} maxLength={4000}
                  onChange={(e) => setMsg(e.target.value)} aria-label="Comentário"
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) comment(e); }} />
                <button className="btn-pri shrink-0" disabled={!msg.trim()}>Enviar</button>
              </form>
            </>
          ) : (
            <ul className="mt-3 grid gap-2 text-sm">
              {events.map((e) => (
                <li key={e.id} className="text-mute"><b className="text-ink">{e.user_id ? name(e.user_id) : "Automático"}</b> {EV[e.kind] || e.kind}{e.detail ? <> <b className="text-ink">{e.detail}</b></> : null} · {relTime(e.created_at)}</li>
              ))}
            </ul>
          )}
          <div className="mt-8 border-t border-line pt-4 md:hidden">
            <DeleteButton label="Apagar demanda" title="Apagar esta demanda?" detail="Some com checklist, comentários e histórico. Não dá para desfazer." onConfirm={remove} />
          </div>
        </div>

        {/* Lateral: propriedades */}
        <aside className="order-first grid content-start gap-4 border-b border-line pb-5 md:order-none md:border-0 md:pb-0">
          <div>
            <label className="label" htmlFor="col">Coluna</label>
            <select id="col" className="field" value={t.column_id} onChange={(e) => save({ column_id: e.target.value })}>
              {b.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cli">Cliente</label>
            <select id="cli" className="field" value={t.client_id || ""} onChange={(e) => save({ client_id: e.target.value || null })}>
              <option value="">Sem cliente</option>
              {b.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <fieldset>
            <legend className="label">Responsáveis</legend>
            <div className="flex flex-wrap gap-1.5">
              {b.members.map((m) => {
                const on = t.task_assignees.some((a) => a.user_id === m.user_id);
                return (
                  <button key={m.user_id} onClick={() => toggleAssignee(m.user_id)} aria-pressed={on}
                    className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs font-semibold ${on ? "border-accent bg-accent/15" : "border-line text-mute hover:text-ink"}`}>
                    <span className="grid size-5 place-items-center rounded-full bg-paper text-[9px] font-bold text-ink">{initials(memberName(m))}</span>
                    {memberName(m)}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="label">Prazo</legend>
            <input type="date" className={`field ${isLate(t) && col?.role !== "concluido" ? "border-bad text-bad" : ""}`} value={due.date} aria-label="Data do prazo"
              onChange={(e) => setDue(e.target.value, due.time, t.due_has_time)} />
            {t.due_at && (
              <div className="mt-2 flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-mute">
                  <input type="checkbox" className="accent-[var(--color-accent)]" checked={t.due_has_time}
                    onChange={(e) => setDue(due.date, due.time || "09:00", e.target.checked)} /> Com horário
                </label>
                {t.due_has_time && <input type="time" className="field py-1.5" value={due.time} aria-label="Horário" onChange={(e) => setDue(due.date, e.target.value, true)} />}
                <button className="ml-auto text-xs text-mute hover:text-bad" onClick={() => save({ due_at: null, due_has_time: false })}>Tirar</button>
              </div>
            )}
          </fieldset>
          <fieldset>
            <legend className="label">Prioridade</legend>
            <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-line">
              {PRIORITIES.map((p) => (
                <button key={p.v} onClick={() => save({ priority: p.v })} aria-pressed={t.priority === p.v}
                  className={`py-1.5 text-xs font-semibold ${t.priority === p.v ? `bg-paper ${p.cls}` : "text-mute hover:text-ink"}`}>{p.label}</button>
              ))}
            </div>
          </fieldset>
          {b.groups.map((g) => {
            const ls = b.labels.filter((l) => l.group_id === g.id);
            if (!ls.length) return null;
            return (
              <fieldset key={g.id}>
                <legend className="label">{g.name}{g.exclusive && <span className="font-normal"> · um só</span>}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {ls.map((l) => {
                    const on = t.task_labels.some((x) => x.label_id === l.id);
                    return (
                      <button key={l.id} onClick={() => toggleLabel(l.id)} aria-pressed={on}
                        className="rounded-md border px-2 py-1 text-xs font-bold"
                        style={on ? { background: l.color + "2e", color: l.color, borderColor: l.color } : { borderColor: "var(--color-line)", color: "var(--color-mute)" }}>
                        {l.name}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          {err && <p className="text-sm text-bad" role="alert">{err}</p>}
          <div className="hidden border-t border-line pt-4 md:block">
            <DeleteButton label="Apagar demanda" title="Apagar esta demanda?" detail="Some com checklist, comentários e histórico. Não dá para desfazer." onConfirm={remove} />
          </div>
        </aside>
      </div>
    </Sheet>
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
