"use client";
import { useEffect, useMemo, useState } from "react";
import { DateInput, TimeInput } from "@/components/DateInput";
import Sheet from "@/components/Sheet";
import { supabase } from "@/lib/supabase";
import { fmtDate, toIso } from "@/lib/dates";
import { listTemplates, type Template, type TaskTpl } from "@/lib/templates";
import { PRIORITIES, byPosition, initials, memberName, spDay, type Board } from "@/lib/tasks";

// Criar demanda no estilo ClickUp: local no topo, tipo de trabalho, título grande
// e uma linha de propriedades compactas. O resumo no fim diz o que vai acontecer.

const TIPOS = [
  { k: "gravacao", label: "Gravação", tag: "captação", ph: "Gravar bastidores na clínica, 3 takes", ck: ["Roteiro aprovado", "Local e horário confirmados", "Equipamento separado"], off: 5 },
  { k: "edicao", label: "Edição", tag: "edição", ph: "Editar reels com legenda dinâmica", ck: ["Corte", "Cor e áudio", "Legenda na tela", "Exportar 9:16"], off: 3 },
  { k: "design", label: "Design", tag: "arte", ph: "Capa do reels no padrão da marca", ck: ["Kit da marca", "Tamanho certo (4:5 ou 9:16)"], off: 3 },
  { k: "legenda", label: "Legenda", tag: "copy", ph: "Legenda e hashtags do post", ck: ["Texto", "Chamada para ação", "Hashtags"], off: 2 },
  { k: "reuniao", label: "Reunião", tag: "reunião", ph: "Reunião de alinhamento do mês", ck: ["Pauta", "Link ou local"], off: 0 },
  { k: "outra", label: "Outra", tag: "", ph: "Descreva a demanda", ck: [], off: 0 },
] as const;
type Tipo = (typeof TIPOS)[number]["k"];

const addDaysKey = (key: string, n: number) => new Date(new Date(key + "T12:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);
const todayKey = () => spDay(new Date().toISOString());

export default function NewTaskSheet({ b, clientId, deliveryId, onClose, onCreated }: {
  b: Board; clientId: string | null; deliveryId: string | null; onClose: () => void; onCreated: (id: string) => void;
}) {
  const [client, setClient] = useState(clientId || "");
  const [month, setMonth] = useState(deliveryId || "");
  const [months, setMonths] = useState<{ id: string; title: string }[]>([]);
  const [tipo, setTipo] = useState<Tipo>("gravacao");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState<string | null>(null);
  const [who, setWho] = useState(b.me);
  const [parent, setParent] = useState("");
  const [due, setDue] = useState<string>("");
  const [time, setTime] = useState("");
  const [priority, setPriority] = useState(1);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<"" | "tipo" | "quem" | "prazo" | "post">("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [tpls, setTpls] = useState<Template<TaskTpl>[]>([]);
  const [tpl, setTpl] = useState<Template<TaskTpl> | null>(null);
  const T = TIPOS.find((x) => x.k === tipo)!;
  useEffect(() => { listTemplates<TaskTpl>("demanda").then(setTpls); }, []);
  const pickTpl = (x: Template<TaskTpl> | null) => {
    setTpl(x);
    if (!x) return;
    setTipo("outra"); setTitle(x.data.title || ""); setDesc(x.data.description || null); setPriority(x.data.priority ?? 1);
    if (x.data.priority !== 1) setMore(true);
  };
  const ck: readonly string[] = tpl ? tpl.data.checklist || [] : T.ck;

  useEffect(() => {
    if (!client) { setMonths([]); setMonth(""); return; }
    supabase.from("deliveries").select("id,title").eq("client_id", client).order("created_at", { ascending: false })
      .then(({ data }) => {
        const ds = (data as { id: string; title: string }[]) || [];
        setMonths(ds);
        setMonth((m) => (ds.some((d) => d.id === m) ? m : ds[0]?.id || ""));
      });
  }, [client]);

  // posts do cliente no mês, para ligar a demanda
  const posts = useMemo(() => b.tasks
    .filter((t) => t.post && t.client_id === client && (!month || t.post.delivery_id === month))
    .sort((x, y) => (x.post!.scheduled_at || "9").localeCompare(y.post!.scheduled_at || "9")), [b.tasks, client, month]);
  const parentTask = posts.find((p) => p.id === parent);
  const pubKey = parentTask?.post?.scheduled_at ? spDay(parentTask.post.scheduled_at) : null;
  const suggested = pubKey && T.off ? addDaysKey(pubKey, -T.off) : null;
  useEffect(() => { if (suggested && suggested >= todayKey()) setDue(suggested); }, [suggested]);

  const member = b.members.find((m) => m.user_id === who);
  const clientName = b.clients.find((c) => c.id === client)?.name;
  const label = b.labels.find((l) => l.name.toLowerCase() === T.tag && b.groups.find((g) => g.id === l.group_id)?.name.toLowerCase() === "trabalho");

  const create = async () => {
    const name = title.trim() || (parentTask ? `${T.label} · ${parentTask.title}` : "");
    if (!name) { setErr("Dê um nome para a demanda."); return; }
    const col = b.columns.find((c) => !c.role);
    if (!col) { setErr("Crie uma coluna em Personalizar."); return; }
    setBusy(true); setErr("");
    const last = b.tasks.filter((t) => t.column_id === col.id).sort(byPosition).at(-1);
    const { data, error } = await supabase.from("tasks").insert({
      title: name.slice(0, 200), description: desc?.trim() || null, client_id: client || null, parent_id: parent || null,
      column_id: col.id, position: (last?.position ?? 0) + 1000, priority,
      due_at: due ? toIso(due, time || "12:00") : null, due_has_time: !!(due && time),
    }).select("id").single();
    if (error || !data) { setBusy(false); setErr("Não deu para criar. Tente de novo."); return; }
    const id = data.id as string;
    await Promise.all([
      who ? supabase.from("task_assignees").insert({ task_id: id, user_id: who }) : null,
      (() => {
        const ids = Array.from(new Set([...(label ? [label.id] : []), ...(tpl?.data.labels || []).filter((l) => b.labels.some((x) => x.id === l))]));
        return ids.length ? supabase.from("task_labels").insert(ids.map((label_id) => ({ task_id: id, label_id }))) : null;
      })(),
      ck.length ? supabase.from("task_checklist").insert(ck.map((text, i) => ({ task_id: id, text, position: i }))) : null,
    ]);
    setBusy(false);
    onCreated(id);
  };

  const Pill = ({ k, icon, text, set }: { k: typeof open; icon: React.ReactNode; text: string; set: boolean }) => (
    <button type="button" onClick={() => setOpen(open === k ? "" : k)} aria-expanded={open === k}
      className={`inline-flex h-9 max-w-full items-center gap-1.5 rounded-lg border px-2.5 text-sm font-semibold ${open === k ? "border-accent" : "border-line"} ${set ? "text-ink" : "text-mute"}`}>
      <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{icon}</svg>
      <span className="truncate">{text}</span>
    </button>
  );
  const Opt = ({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button type="button" onClick={() => { onClick(); setOpen(""); }}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-paper ${on ? "text-accent" : ""}`}>{children}</button>
  );

  return (
    <Sheet title="Nova demanda" onClose={onClose}>
      {/* Onde vai parar */}
      <div className={`grid gap-2 text-sm ${months.length ? "grid-cols-2" : ""}`}>
        <select aria-label="Cliente" className="field h-10 min-w-0 py-0 text-sm font-semibold" value={client} onChange={(e) => { setClient(e.target.value); setParent(""); }}>
          <option value="">Sem cliente (interna)</option>
          {b.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {months.length > 0 && <>
          <select aria-label="Mês" className="field h-10 min-w-0 py-0 text-sm" value={month} onChange={(e) => { setMonth(e.target.value); setParent(""); }}>
            {months.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select>
        </>}
      </div>

      {tpls.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5" aria-label="Modelos de demanda">
          <span className="mr-1 text-xs font-bold uppercase tracking-wide text-mute">Modelos</span>
          {tpls.map((x) => (
            <button key={x.id} type="button" onClick={() => pickTpl(tpl?.id === x.id ? null : x)} aria-pressed={tpl?.id === x.id}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm font-semibold ${tpl?.id === x.id ? "border-accent bg-accent/15 text-ink" : "border-dashed border-line text-mute hover:text-ink"}`}>
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
              {x.name}
            </button>
          ))}
        </div>
      )}

      {/* Tipo de trabalho */}
      <div className="mt-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de trabalho">
        {TIPOS.map((x) => (
          <button key={x.k} type="button" role="radio" aria-checked={tipo === x.k} onClick={() => setTipo(x.k)}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${tipo === x.k ? "border-accent bg-accent/15 text-ink" : "border-line text-mute hover:text-ink"}`}>{x.label}</button>
        ))}
      </div>

      <textarea rows={2} maxLength={200} value={title} onChange={(e) => { setTitle(e.target.value); setErr(""); }}
        placeholder={parentTask ? `${T.label} · ${parentTask.title}` : T.ph} aria-label="Nome da demanda"
        className="mt-4 w-full resize-none bg-transparent text-xl font-extrabold leading-snug outline-none placeholder:font-semibold placeholder:text-mute/60" />
      {desc === null
        ? <button type="button" className="mt-1 text-sm font-semibold text-mute hover:text-ink" onClick={() => setDesc("")}>+ Adicionar descrição</button>
        : <textarea className="field mt-2 min-h-20" placeholder="Briefing, referências, links do Drive" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Descrição" />}

      {/* Propriedades */}
      <div className="relative mt-4">
        <div className="flex flex-wrap gap-1.5">
          <Pill k="quem" set={!!who} text={who === b.me ? "Eu" : member ? memberName(member) : "Responsável"} icon={<path d="M4 20a8 8 0 0 1 16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />} />
          <Pill k="prazo" set={!!due} text={due ? `${fmtDate(toIso(due, "12:00"))}${time ? ` ${time}` : ""}` : "Prazo"} icon={<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>} />
          {client && <Pill k="post" set={!!parent} text={parentTask ? parentTask.title : "Ligar a um post"} icon={<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />} />}
          <button type="button" onClick={() => setMore(!more)} aria-expanded={more} aria-label="Mais propriedades"
            className={`inline-flex h-9 items-center rounded-lg border px-2.5 text-sm font-semibold ${more ? "border-accent text-ink" : "border-line text-mute"}`}>{more ? "−" : "+"}</button>
        </div>

        {open === "quem" && (
          <div className="card mt-2 grid p-1">
            {b.members.map((m) => (
              <Opt key={m.user_id} on={who === m.user_id} onClick={() => setWho(m.user_id)}>
                <span className="grid size-6 place-items-center rounded-full bg-[#3a332c] text-[10px] font-bold">{initials(memberName(m))}</span>
                {m.user_id === b.me ? `${memberName(m)} (eu)` : memberName(m)}
              </Opt>
            ))}
            <Opt on={!who} onClick={() => setWho("")}>Sem responsável</Opt>
          </div>
        )}
        {open === "prazo" && (
          <div className="card mt-2 grid gap-1 p-1">
            {suggested && <Opt on={due === suggested} onClick={() => setDue(suggested)}>{fmtDate(toIso(suggested, "12:00"))} <span className="font-normal text-mute">· sugerido, {T.off} dias antes do post</span></Opt>}
            <Opt on={due === todayKey()} onClick={() => setDue(todayKey())}>Hoje</Opt>
            <Opt on={due === addDaysKey(todayKey(), 1)} onClick={() => setDue(addDaysKey(todayKey(), 1))}>Amanhã</Opt>
            <div className="flex items-center gap-2 px-2 pb-2 pt-1">
              <DateInput className="py-2" value={due} onChange={setDue} aria-label="Outra data" placeholder="Outra data" />
              <TimeInput className="w-28 shrink-0 py-2" value={time} onChange={setTime} aria-label="Horário (opcional)" placeholder="Horário" />
            </div>
            {due && <Opt onClick={() => { setDue(""); setTime(""); }}><span className="text-mute">Sem prazo</span></Opt>}
          </div>
        )}
        {open === "post" && (
          <div className="card mt-2 grid max-h-64 overflow-y-auto p-1">
            {posts.length === 0 && <p className="p-3 text-sm text-mute">Nenhum post deste mês no quadro ainda. Eles aparecem depois que o cronograma é aprovado.</p>}
            {posts.map((p) => (
              <Opt key={p.id} on={parent === p.id} onClick={() => setParent(p.id)}>
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                {p.post?.scheduled_at && <span className="num shrink-0 font-normal text-mute">{fmtDate(p.post.scheduled_at)}</span>}
              </Opt>
            ))}
            {parent && <Opt onClick={() => setParent("")}><span className="text-mute">Sem post</span></Opt>}
          </div>
        )}
        {more && (
          <div className="mt-3">
            <p className="label">Prioridade</p>
            <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-line">
              {PRIORITIES.map((p) => (
                <button key={p.v} type="button" onClick={() => setPriority(p.v)} aria-pressed={priority === p.v}
                  className={`py-2 text-xs font-semibold ${priority === p.v ? `bg-paper ${p.cls}` : "text-mute"}`}>{p.label}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* O que vai acontecer */}
      <div className="mt-4 grid gap-1 rounded-xl bg-paper p-3 text-sm text-mute">
        {parentTask && <p><b className="text-ink">{parentTask.title}</b>{pubKey ? ` publica ${fmtDate(toIso(pubKey, "12:00"))}` : ""}. Esta demanda fica dentro dele.</p>}
        <p>Entra em <b className="text-ink">A fazer</b>{clientName ? <> · {clientName}</> : null}{label ? <> · marcador {label.name}</> : null}</p>
        {ck.length > 0 && <p>Checklist: {ck.join(", ")}</p>}
        <p>{!who ? "Ninguém recebe aviso ainda" : who === b.me ? "Fica com você" : `${member ? memberName(member) : "A pessoa"} recebe aviso agora`}{due && who ? " e lembrete 24 h antes" : ""}</p>
      </div>
      {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}
      <button className="btn-pri mt-4 min-h-12 w-full" onClick={create} disabled={busy}>{busy ? "Criando…" : "Criar demanda"}</button>
    </Sheet>
  );
}
