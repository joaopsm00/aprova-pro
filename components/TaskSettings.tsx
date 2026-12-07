"use client";
import { useState } from "react";
import Sheet from "@/components/Sheet";
import { supabase } from "@/lib/supabase";
import { SWATCHES, type Board, type Label, type LabelGroup } from "@/lib/tasks";

const KINDS = [["reels", "Reels"], ["carrossel", "Carrossel"], ["estatico", "Estático"]] as const;

const ROLE_HINT: Record<string, string> = {
  cliente: "Demandas aqui estão com o cliente para aprovar",
  ajuste: "O cliente pediu ajuste",
  concluido: "Conta como entregue e sai das pendências",
};

/** Personalizar o processo da agência: colunas do quadro e marcadores. */
export default function TaskSettings({ b, onClose, onChanged }: { b: Board; onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<"colunas" | "marcadores">("colunas");
  const [err, setErr] = useState("");
  const run = async (p: PromiseLike<{ error: { message: string; code?: string } | null }>, msg = "Não deu para salvar.") => {
    const { error } = await p;
    if (error) { setErr(error.code === "23503" ? "Essa coluna ainda tem demandas. Mova as demandas antes de apagar." : msg); return false; }
    setErr(""); onChanged(); return true;
  };

  return (
    <Sheet title="Personalizar o processo" onClose={onClose}>
      <div className="mb-4 flex gap-4 border-b border-line text-sm font-semibold" role="tablist">
        {(["colunas", "marcadores"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 pb-2 ${tab === k ? "border-accent text-ink" : "border-transparent text-mute hover:text-ink"}`}>
            {k === "colunas" ? "Colunas do quadro" : "Marcadores"}
          </button>
        ))}
      </div>
      {err && <p className="mb-3 text-sm text-bad" role="alert">{err}</p>}
      {tab === "colunas" ? <Columns b={b} run={run} /> : <Labels b={b} run={run} />}
    </Sheet>
  );
}

type Run = (p: PromiseLike<{ error: { message: string; code?: string } | null }>, msg?: string) => Promise<boolean>;

function Columns({ b, run }: { b: Board; run: Run }) {
  const [name, setName] = useState("");
  const cols = [...b.columns].sort((x, y) => x.position - y.position);
  const move = async (i: number, d: -1 | 1) => {
    const a = cols[i], c = cols[i + d];
    if (!a || !c) return;
    await run(supabase.from("task_columns").update({ position: c.position }).eq("id", a.id));
    await run(supabase.from("task_columns").update({ position: a.position }).eq("id", c.id));
  };
  return (
    <>
      <p className="mb-3 text-sm text-mute">As colunas com cadeado são usadas pelas automações da aprovação: dá para renomear, mudar a cor e a ordem, mas não apagar. Nas outras, escolha onde cada formato começa (ex.: reels em Gravação, carrossel em Design). Se um formato não começar em nenhuma, vai para a primeira coluna.</p>
      <ul className="grid gap-2">
        {cols.map((c, i) => (
          <li key={c.id} className="rounded-xl border border-line p-2.5">
            <div className="flex items-center gap-2">
              <ColorPick value={c.color} onChange={(color) => run(supabase.from("task_columns").update({ color }).eq("id", c.id))} />
              <Rename value={c.name} max={40} onSave={(v) => run(supabase.from("task_columns").update({ name: v }).eq("id", c.id))} />
              <button className="btn size-9 px-0" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir ${c.name}`}>↑</button>
              <button className="btn size-9 px-0" disabled={i === cols.length - 1} onClick={() => move(i, 1)} aria-label={`Descer ${c.name}`}>↓</button>
              {c.role ? <span className="grid size-9 place-items-center text-mute" title="Usada pelas automações">🔒</span>
                : <button className="btn size-9 px-0 hover:border-bad hover:text-bad" onClick={() => run(supabase.from("task_columns").delete().eq("id", c.id))} aria-label={`Apagar ${c.name}`}>✕</button>}
            </div>
            {c.role ? <p className="mt-1.5 pl-1 text-xs text-mute">{ROLE_HINT[c.role]}</p> : (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-1">
                <span className="text-xs text-mute">Posts que começam aqui:</span>
                {KINDS.map(([k, label]) => {
                  const on = (c.start_kinds || []).includes(k);
                  return (
                    <button key={k} aria-pressed={on}
                      onClick={() => run(supabase.from("task_columns").update({ start_kinds: on ? (c.start_kinds || []).filter((x) => x !== k) : [...(c.start_kinds || []), k] }).eq("id", c.id))}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-mute hover:text-ink"}`}>{label}</button>
                  );
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form className="mt-3 flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const v = name.trim().slice(0, 40);
        if (!v) return;
        // nova coluna entra antes de "Com o cliente": abre espaço empurrando as seguintes
        const anchor = cols.find((c) => c.role === "cliente");
        const pos = anchor ? anchor.position : (cols.at(-1)?.position ?? -1) + 1;
        if (anchor) for (const c of [...cols].reverse()) if (c.position >= pos) await run(supabase.from("task_columns").update({ position: c.position + 1 }).eq("id", c.id));
        if (await run(supabase.from("task_columns").insert({ name: v, position: pos }))) setName("");
      }}>
        <input className="field" placeholder="Nova coluna (ex.: Captação)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Nome da nova coluna" />
        <button className="btn-pri shrink-0" disabled={!name.trim()}>Adicionar</button>
      </form>
    </>
  );
}

function Labels({ b, run }: { b: Board; run: Run }) {
  const [group, setGroup] = useState("");
  const groups = [...b.groups].sort((x, y) => x.position - y.position);
  return (
    <>
      <p className="mb-3 text-sm text-mute">Grupos organizam os marcadores. Em grupo de <b className="text-ink">um só</b> (como Formato), a demanda leva no máximo um marcador dele.</p>
      <div className="grid gap-4">
        {groups.map((g) => <Group key={g.id} g={g} labels={b.labels.filter((l) => l.group_id === g.id)} run={run} />)}
      </div>
      <form className="mt-4 flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const v = group.trim().slice(0, 30);
        if (v && await run(supabase.from("label_groups").insert({ name: v, position: (groups.at(-1)?.position ?? 0) + 1 }))) setGroup("");
      }}>
        <input className="field" placeholder="Novo grupo (ex.: Campanha)" value={group} maxLength={30} onChange={(e) => setGroup(e.target.value)} aria-label="Nome do novo grupo" />
        <button className="btn-pri shrink-0" disabled={!group.trim()}>Criar grupo</button>
      </form>
    </>
  );
}

function Group({ g, labels, run }: { g: LabelGroup; labels: Label[]; run: Run }) {
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState(false);
  return (
    <section className="rounded-xl border border-line p-3">
      <div className="flex items-center gap-2">
        <Rename value={g.name} max={30} bold onSave={(v) => run(supabase.from("label_groups").update({ name: v }).eq("id", g.id))} />
        <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-mute">
          <input type="checkbox" className="accent-[var(--color-accent)]" checked={g.exclusive} onChange={(e) => run(supabase.from("label_groups").update({ exclusive: e.target.checked }).eq("id", g.id))} /> um só
        </label>
        {confirm ? (
          <button className="btn shrink-0 border-bad text-bad" onClick={() => run(supabase.from("label_groups").delete().eq("id", g.id))}>Apagar grupo e marcadores</button>
        ) : (
          <button className="btn size-9 shrink-0 px-0 hover:border-bad hover:text-bad" onClick={() => setConfirm(true)} aria-label={`Apagar grupo ${g.name}`}>✕</button>
        )}
      </div>
      <ul className="mt-2 grid gap-1.5">
        {[...labels].sort((x, y) => x.position - y.position).map((l) => (
          <li key={l.id} className="flex items-center gap-2">
            <ColorPick value={l.color} onChange={(color) => run(supabase.from("labels").update({ color }).eq("id", l.id))} />
            <Rename value={l.name} max={30} onSave={(v) => run(supabase.from("labels").update({ name: v }).eq("id", l.id))} />
            <button className="btn size-9 shrink-0 px-0 hover:border-bad hover:text-bad" onClick={() => run(supabase.from("labels").delete().eq("id", l.id))} aria-label={`Apagar marcador ${l.name}`}>✕</button>
          </li>
        ))}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const v = name.trim().slice(0, 30);
        if (v && await run(supabase.from("labels").insert({ name: v, group_id: g.id, color: SWATCHES[(labels.length + 1) % SWATCHES.length], position: labels.length }))) setName("");
      }}>
        <input className="field py-2" placeholder={`Novo marcador em ${g.name}`} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} aria-label={`Novo marcador em ${g.name}`} />
        <button className="btn shrink-0" disabled={!name.trim()}>+</button>
      </form>
    </section>
  );
}

function Rename({ value, onSave, max, bold = false }: { value: string; onSave: (v: string) => void; max: number; bold?: boolean }) {
  const [v, setV] = useState(value);
  return (
    <input className={`field min-w-0 flex-1 py-2 ${bold ? "font-bold" : ""}`} value={v} maxLength={max} aria-label="Nome"
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { const t = v.trim(); if (t && t !== value) onSave(t); else setV(value); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative shrink-0">
      <button type="button" className="grid size-9 place-items-center rounded-lg border border-line" onClick={() => setOpen(!open)} aria-label="Cor" aria-expanded={open}>
        <span className="size-4 rounded-full" style={{ background: value }} />
      </button>
      {open && (
        <span className="absolute left-0 top-11 z-10 grid w-40 grid-cols-5 gap-1.5 rounded-xl border border-line bg-raised p-2 shadow-2xl shadow-black/60">
          {SWATCHES.map((c) => (
            <button key={c} type="button" className={`size-6 rounded-full ${c === value ? "ring-2 ring-ink ring-offset-2 ring-offset-raised" : ""}`} style={{ background: c }}
              onClick={() => { setOpen(false); if (c !== value) onChange(c); }} aria-label={c} />
          ))}
        </span>
      )}
    </span>
  );
}

