"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Category, TaskType } from "@/lib/tasks";

// Configurações: categorias (área) e tipos de material, por agência.
export default function TaskCatalog() {
  const [cats, setCats] = useState<Category[]>([]);
  const [types, setTypes] = useState<TaskType[]>([]);
  const [newCat, setNewCat] = useState("");
  const [newType, setNewType] = useState<Record<string, string>>({});
  const [showArch, setShowArch] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    const [c, t] = await Promise.all([
      supabase.from("task_categories").select("*").order("position").order("created_at"),
      supabase.from("task_types").select("*").order("name"),
    ]);
    setCats((c.data as Category[]) || []); setTypes((t.data as TaskType[]) || []);
  };
  useEffect(() => { load(); }, []);

  const dup = (m?: string) => (m && /duplicate|unique/.test(m) ? "Já existe um com esse nome." : m ? "Não consegui salvar." : "");
  const addCat = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const name = newCat.trim(); if (!name) return;
    const { error } = await supabase.from("task_categories").insert({ name, position: cats.length + 1 });
    setErr(dup(error?.message)); if (!error) setNewCat("");
    load();
  };
  const addType = async (e: React.FormEvent, cid: string) => {
    e.preventDefault(); setErr("");
    const name = (newType[cid] || "").trim(); if (!name) return;
    const { error } = await supabase.from("task_types").insert({ name, category_id: cid });
    setErr(dup(error?.message)); if (!error) setNewType((x) => ({ ...x, [cid]: "" }));
    load();
  };
  const patchCat = async (id: string, p: Partial<Category>) => {
    setCats((x) => x.map((c) => (c.id === id ? { ...c, ...p } : c)));
    const { error } = await supabase.from("task_categories").update(p).eq("id", id);
    setErr(dup(error?.message));
  };
  const patchType = async (id: string, p: Partial<TaskType>) => {
    setTypes((x) => x.map((c) => (c.id === id ? { ...c, ...p } : c)));
    const { error } = await supabase.from("task_types").update(p).eq("id", id);
    setErr(dup(error?.message));
  };

  const visible = cats.filter((c) => showArch || !c.archived);
  return (
    <section className="card p-6 lg:col-span-2">
      <h2 className="text-2xl font-extrabold tracking-tight">Categorias e tipos de tarefa</h2>
      <p className="text-sm text-mute">A categoria é a área (Design, Audiovisual…); o tipo é o que será produzido (Carrossel, Reels…). Arquivar esconde das listas sem mexer nas tarefas antigas.</p>
      {err && <p className="mt-3 text-sm font-semibold text-bad" role="alert">{err}</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {visible.map((c) => (
          <div key={c.id} className={`rounded-xl border border-line p-4 ${c.archived ? "opacity-60" : ""}`}>
            <div className="flex items-center gap-2">
              <input type="color" className="h-8 w-9 shrink-0 rounded border border-line bg-card p-0.5" value={c.color} aria-label={`Cor de ${c.name}`}
                onChange={(e) => setCats((x) => x.map((y) => (y.id === c.id ? { ...y, color: e.target.value } : y)))} onBlur={(e) => patchCat(c.id, { color: e.target.value })} />
              <input className="field py-1 font-semibold" defaultValue={c.name} aria-label="Nome da categoria"
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.name && patchCat(c.id, { name: e.target.value.trim() })} />
              <button className="shrink-0 text-xs font-semibold text-mute hover:text-ink" onClick={() => patchCat(c.id, { archived: !c.archived })}>{c.archived ? "Reativar" : "Arquivar"}</button>
            </div>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {types.filter((t) => t.category_id === c.id && (showArch || !t.archived)).map((t) => (
                <li key={t.id} className={`chip gap-1 bg-ink/5 ${t.archived ? "line-through opacity-60" : ""}`}>
                  {t.name}
                  <button className="text-mute hover:text-ink" aria-label={t.archived ? `Reativar ${t.name}` : `Arquivar ${t.name}`} title={t.archived ? "Reativar" : "Arquivar"}
                    onClick={() => patchType(t.id, { archived: !t.archived })}>{t.archived ? "↺" : "×"}</button>
                </li>
              ))}
            </ul>
            {!c.archived && (
              <form className="mt-3 flex gap-2" onSubmit={(e) => addType(e, c.id)}>
                <input className="field py-1 text-sm" placeholder="Novo tipo" aria-label={`Novo tipo em ${c.name}`} value={newType[c.id] || ""} onChange={(e) => setNewType((x) => ({ ...x, [c.id]: e.target.value }))} />
                <button className="btn shrink-0 py-1 text-sm" disabled={!(newType[c.id] || "").trim()}>Adicionar</button>
              </form>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <form className="flex gap-2" onSubmit={addCat}>
          <input className="field" placeholder="Nova categoria" aria-label="Nova categoria" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
          <button className="btn-pri shrink-0" disabled={!newCat.trim()}>Adicionar</button>
        </form>
        {cats.some((c) => c.archived) || types.some((t) => t.archived) ? (
          <button className="text-sm font-semibold text-mute hover:text-ink" onClick={() => setShowArch(!showArch)}>{showArch ? "Esconder arquivados" : "Ver arquivados"}</button>
        ) : null}
      </div>
    </section>
  );
}
