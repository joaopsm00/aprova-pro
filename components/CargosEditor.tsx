"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PAGES, SCOPES, type CargoRow } from "@/lib/cargos";

/** Criar e editar cargos: telas do menu, o que vê, se gerencia e se recebe avisos do cliente. */
export default function CargosEditor({ cargos, canEdit, onChange }: { cargos: CargoRow[]; canEdit: boolean; onChange: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<CargoRow | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { setDraft(open ? cargos.find((c) => c.id === open) || null : null); setErr(""); }, [open, cargos]);

  const create = async () => {
    setErr("");
    let n = 1;
    while (cargos.some((c) => c.name === `Novo cargo${n > 1 ? ` ${n}` : ""}`)) n++;
    const { data, error } = await supabase.from("cargos")
      .insert({ name: `Novo cargo${n > 1 ? ` ${n}` : ""}`, scope: "meu", pages: ["/demandas", "/calendario"], position: cargos.length })
      .select("id").single();
    if (error) { setErr(error.message); return; }
    onChange(); setOpen((data as { id: string }).id);
  };
  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) { setErr("Dê um nome ao cargo."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.from("cargos").update({
      name: draft.name.trim(), scope: draft.scope, pages: draft.pages, manage: draft.manage, client_notices: draft.client_notices,
    }).eq("id", draft.id);
    setBusy(false);
    if (error) { setErr(error.message.includes("duplicate") ? "Já existe um cargo com esse nome." : error.message); return; }
    onChange(); setOpen(null);
  };
  const remove = async () => {
    if (!draft || !window.confirm(`Apagar o cargo "${draft.name}"? Quem está nele fica sem cargo (vê tudo, mas não gerencia).`)) return;
    const { error } = await supabase.from("cargos").delete().eq("id", draft.id);
    if (error) { setErr(error.message); return; }
    onChange(); setOpen(null);
  };
  const togglePage = (h: string) => draft && setDraft({ ...draft, pages: draft.pages.includes(h) ? draft.pages.filter((x) => x !== h) : [...draft.pages, h] });

  return (
    <section className="card min-w-0 p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight">Cargos</h2>
          <p className="text-sm text-mute">Cada cargo define as telas e o que a pessoa enxerga. O banco bloqueia o resto.</p>
        </div>
        {canEdit && <button className="btn shrink-0" onClick={create}>+ Novo cargo</button>}
      </div>
      <ul className="mt-4 grid gap-2">
        {cargos.map((c) => (
          <li key={c.id} className="min-w-0 overflow-hidden rounded-xl border border-line bg-raised">
            <button className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => canEdit && setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{c.name}</span>
                <span className="block truncate text-xs text-mute">
                  {c.scope === "tudo" ? "Vê tudo" : "Só o que é dele"} · {PAGES.filter((p) => c.pages.includes(p.href)).map((p) => p.label).join(", ") || "nenhuma tela"}
                </span>
              </span>
              {c.manage && <span className="chip bg-accent/10 text-accent">Gerencia</span>}
              {canEdit && <span className="text-sm font-semibold text-mute">{open === c.id ? "Fechar" : "Editar"}</span>}
            </button>
            {open === c.id && draft && (
              <div className="grid gap-4 border-t border-line px-4 py-4">
                <div>
                  <label className="label" htmlFor={`cn-${c.id}`}>Nome do cargo</label>
                  <input id={`cn-${c.id}`} className="field" maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </div>
                <fieldset>
                  <legend className="label">O que enxerga</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {SCOPES.map((s) => (
                      <label key={s.key} className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm ${draft.scope === s.key ? "border-accent bg-accent/5" : "border-line"}`}>
                        <input type="radio" name={`scope-${c.id}`} className="mt-0.5" checked={draft.scope === s.key} onChange={() => setDraft({ ...draft, scope: s.key })} />
                        <span><b className="block">{s.label}</b><span className="text-xs text-mute">{s.hint}</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="label">Telas no menu</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {PAGES.map((p) => (
                      <label key={p.href} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={draft.pages.includes(p.href)} onChange={() => togglePage(p.href)} /> {p.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="grid gap-2">
                  <label className="flex items-start gap-2.5 text-sm">
                    <input type="checkbox" className="mt-0.5" checked={draft.manage} onChange={(e) => setDraft({ ...draft, manage: e.target.checked })} />
                    <span><b>Gerencia a agência</b><span className="block text-xs text-mute">Cria cargos, muda o cargo das pessoas, convida e edita a marca.</span></span>
                  </label>
                  <label className="flex items-start gap-2.5 text-sm">
                    <input type="checkbox" className="mt-0.5" checked={draft.client_notices} onChange={(e) => setDraft({ ...draft, client_notices: e.target.checked })} />
                    <span><b>Recebe avisos do cliente</b><span className="block text-xs text-mute">Cliente abriu o link, aprovou, pediu ajuste. Sem isso, só avisos das demandas dele e menções.</span></span>
                  </label>
                </div>
                {err && <p className="text-sm text-bad">{err}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn-pri" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar cargo"}</button>
                  <button className="btn" onClick={() => setOpen(null)}>Cancelar</button>
                  <button className="ml-auto text-sm font-semibold text-bad" onClick={remove}>Apagar cargo</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!open && err && <p className="mt-2 text-sm text-bad">{err}</p>}
      {!canEdit && <p className="mt-3 text-sm text-mute">Só quem gerencia a agência cria e edita cargos.</p>}
    </section>
  );
}
