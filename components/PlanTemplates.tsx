"use client";
import { useEffect, useState } from "react";
import { supabase, type Kind, type Post } from "@/lib/supabase";
import { dayInMonth, localParts, monthOfTitle, toIso } from "@/lib/dates";
import { deleteTemplate, listTemplates, saveTemplate, type PlanItem, type Template } from "@/lib/templates";
import { KIND_LABEL } from "@/lib/drive";

const count = (items: PlanItem[]) => {
  const n: Record<string, number> = {};
  for (const i of items) n[i.kind] = (n[i.kind] || 0) + 1;
  return (["reels", "carrossel", "estatico"] as Kind[]).filter((k) => n[k]).map((k) => `${n[k]} ${KIND_LABEL[k].toLowerCase()}`).join(" · ");
};

/** Modelos de cronograma: cria os posts do mês de uma vez, ou salva os posts atuais como modelo. */
export default function PlanTemplates({ posts, deliveryId, clientId, title, me, onAdded }: {
  posts: Post[]; deliveryId: string; clientId: string; title: string; me: string; onAdded: (ps: Post[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Template<{ items: PlanItem[] }>[]>([]);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => { if (open) listTemplates<{ items: PlanItem[] }>("cronograma").then(setList); }, [open]);

  const save = async () => {
    if (!name.trim() || !posts.length) return;
    setBusy("save");
    const items: PlanItem[] = posts.map((p) => {
      const lp = localParts(p.scheduled_at);
      return { kind: p.kind, title: p.title || null, caption: p.caption || null, script: p.script || null, day: lp.date ? +lp.date.slice(8, 10) : null, time: lp.time || null };
    });
    const { error } = await saveTemplate("cronograma", name, { items });
    setBusy("");
    if (error) { setMsg("Não deu para salvar o modelo."); return; }
    setName(""); setSaving(false); setMsg("Modelo salvo.");
    listTemplates<{ items: PlanItem[] }>("cronograma").then(setList);
  };

  const apply = async (t: Template<{ items: PlanItem[] }>) => {
    setBusy(t.id); setMsg("");
    const month = monthOfTitle(title) || (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return { y: d.getFullYear(), m0: d.getMonth() }; })();
    const next: Record<string, number> = {};
    for (const p of posts) next[p.kind] = Math.max(next[p.kind] || 0, p.number);
    const rows = (t.data.items || []).map((i) => {
      next[i.kind] = (next[i.kind] || 0) + 1;
      return {
        delivery_id: deliveryId, client_id: clientId, kind: i.kind, number: next[i.kind],
        title: i.title, caption: i.caption, script: i.script,
        scheduled_at: i.day ? toIso(dayInMonth(month.y, month.m0, i.day), i.time || "12:00") : null,
      };
    });
    const { data, error } = await supabase.from("posts").insert(rows).select("*");
    setBusy("");
    if (error) { setMsg("Não deu para usar o modelo. Tente de novo."); return; }
    onAdded((data as Post[]) || []);
    setOpen(false);
  };

  const remove = async (t: Template) => {
    setList((l) => l.filter((x) => x.id !== t.id));
    const { error } = await deleteTemplate(t.id);
    if (error) { setMsg("Só quem criou ou um gestor apaga o modelo."); listTemplates<{ items: PlanItem[] }>("cronograma").then(setList); }
  };

  return (
    <div className="relative">
      <button className="btn" onClick={() => { setOpen(!open); setMsg(""); }} aria-expanded={open}>
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 17.5h7M17.5 14v7" /></svg>
        Modelos
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-30 mt-1 w-80 rounded-xl border border-line bg-card p-1.5 shadow-2xl shadow-black/60">
            <p className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-mute">Usar modelo de cronograma</p>
            <div className="grid max-h-72 gap-0.5 overflow-y-auto">
              {list.length === 0 && <p className="px-2 py-2 text-sm text-mute">Nenhum modelo ainda. Monte um mês e salve abaixo.</p>}
              {list.map((t) => (
                <div key={t.id} className="group flex items-center gap-1 rounded-lg hover:bg-paper">
                  <button className="min-w-0 flex-1 px-2 py-2 text-left" disabled={!!busy} onClick={() => apply(t)}>
                    <span className="block truncate text-sm font-semibold">{busy === t.id ? "Criando posts…" : t.name}</span>
                    <span className="block truncate text-xs text-mute">{count(t.data.items || [])}</span>
                  </button>
                  {(t.created_by === me || !t.created_by) && (
                    <button className="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-mute opacity-0 hover:text-bad group-hover:opacity-100 focus:opacity-100" onClick={() => remove(t)} aria-label={`Apagar modelo ${t.name}`}>✕</button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-1 border-t border-line p-1 pt-2">
              {saving ? (
                <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
                  <input autoFocus className="field h-9 py-1 text-sm" placeholder="Nome do modelo, ex.: Pacote 12 posts" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
                  <button className="btn-pri h-9 shrink-0 px-3 text-sm" disabled={!name.trim() || busy === "save"}>Salvar</button>
                </form>
              ) : (
                <button className="w-full rounded-lg px-2 py-2 text-left text-sm font-semibold text-accent hover:bg-accent/10 disabled:text-mute disabled:hover:bg-transparent" disabled={!posts.length} onClick={() => setSaving(true)}>
                  + Salvar os {posts.length} posts deste mês como modelo
                </button>
              )}
              <p className="px-2 pt-1 text-[11px] text-mute">Guarda formato, tema, legenda, roteiro e dia do mês. Arquivos do Drive não entram.</p>
            </div>
            {msg && <p className="px-2 pb-1 text-xs font-semibold text-accent">{msg}</p>}
          </div>
        </>
      )}
    </div>
  );
}
