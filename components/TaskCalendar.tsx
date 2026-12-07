"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MONTHS, WEEKDAYS, addDays, fmtTime, mondayOf } from "@/lib/dates";
import { KIND_LABEL } from "@/lib/drive";
import { isLate, spDay, type Board, type Task } from "@/lib/tasks";
import type { Kind } from "@/lib/supabase";

export type CalPost = { id: string; client_id: string; delivery_id: string; kind: Kind; number: number; title: string | null; scheduled_at: string };

type Item =
  | { type: "task"; t: Task; at: string; time: string | null }
  | { type: "post"; p: CalPost; at: string; time: string };

/** Calendário do mês: prazos das demandas e posts agendados. Arrastar uma demanda para outro dia muda o prazo. */
export default function TaskCalendar({ b, tasks, posts, onOpen, handle, dragOver }: {
  b: Board; tasks: Task[]; posts: CalPost[]; onOpen: (id: string) => void;
  handle: (t: Task) => (e: React.PointerEvent) => void; dragOver: string | null;
}) {
  const today = spDay(new Date().toISOString());
  const [month, setMonth] = useState(today.slice(0, 7)); // yyyy-mm
  const [sel, setSel] = useState(today);
  const [showPosts, setShowPosts] = useState(true);
  const doneCols = useMemo(() => new Set(b.columns.filter((c) => c.role === "concluido").map((c) => c.id)), [b.columns]);

  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>();
    const push = (k: string, it: Item) => m.set(k, [...(m.get(k) || []), it]);
    for (const t of tasks) if (t.due_at) push(spDay(t.due_at), { type: "task", t, at: t.due_at, time: t.due_has_time ? fmtTime(t.due_at) : null });
    if (showPosts) for (const p of posts) push(spDay(p.scheduled_at), { type: "post", p, at: p.scheduled_at, time: fmtTime(p.scheduled_at) });
    for (const v of m.values()) v.sort((x, y) => (x.time || "99").localeCompare(y.time || "99") || x.type.localeCompare(y.type));
    return m;
  }, [tasks, posts, showPosts]);

  const [y, mo] = month.split("-").map(Number);
  const first = `${month}-01`;
  const gridStart = mondayOf(first);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const weeks = days[35].slice(0, 7) === month ? 6 : 5;
  const shift = (n: number) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const client = (id: string | null) => b.clients.find((c) => c.id === id);
  const noDate = tasks.filter((t) => !t.due_at && !doneCols.has(t.column_id)).length;
  const selItems = byDay.get(sel) || [];

  const Chip = ({ it, big = false }: { it: Item; big?: boolean }) => {
    if (it.type === "post") {
      const c = client(it.p.client_id);
      return (
        <Link href={`/entregas/${it.p.delivery_id}`} className={`flex items-center gap-1.5 rounded-md border border-dashed border-line px-1.5 text-mute hover:border-mute ${big ? "py-2 text-sm" : "py-0.5 text-[11px]"}`}
          title={`Post: ${c?.name} · ${KIND_LABEL[it.p.kind]} ${it.p.number}`}>
          <span className="size-1.5 shrink-0 rounded-full" style={{ background: c?.color }} />
          <span className="num shrink-0">{it.time}</span>
          <span className="truncate">{big ? `${c?.name} · ` : ""}{KIND_LABEL[it.p.kind]} {it.p.number}</span>
        </Link>
      );
    }
    const t = it.t;
    const c = client(t.client_id);
    const done = doneCols.has(t.column_id);
    const late = !done && isLate(t);
    return (
      <button onClick={() => onOpen(t.id)} onPointerDown={handle(t)}
        className={`flex w-full touch-none items-center gap-1.5 rounded-md px-1.5 text-left font-semibold ${big ? "py-2 text-sm" : "py-0.5 text-[11px]"} ${late ? "bg-bad/15 text-bad" : done ? "bg-paper text-mute line-through" : "bg-raised text-ink hover:bg-paper"}`}
        title={t.title}>
        <span className="size-1.5 shrink-0 rounded-full" style={{ background: c?.color || "var(--color-mute)" }} />
        {it.time && <span className="num shrink-0 font-normal">{it.time}</span>}
        <span className="truncate">{t.title}</span>
      </button>
    );
  };

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="title-wide mr-2 text-2xl">{MONTHS[mo - 1]} <span className="text-mute">{y}</span></h2>
        <button className="btn size-9 px-0" onClick={() => shift(-1)} aria-label="Mês anterior">‹</button>
        <button className="btn size-9 px-0" onClick={() => shift(1)} aria-label="Próximo mês">›</button>
        <button className="btn h-9" onClick={() => { setMonth(today.slice(0, 7)); setSel(today); }}>Hoje</button>
        <label className="ml-auto flex items-center gap-1.5 text-sm font-semibold text-mute">
          <input type="checkbox" className="accent-[var(--color-accent)]" checked={showPosts} onChange={(e) => setShowPosts(e.target.checked)} /> Mostrar posts
        </label>
      </div>
      {noDate > 0 && <p className="mt-2 text-sm text-mute">{noDate} demanda{noDate > 1 ? "s" : ""} aberta{noDate > 1 ? "s" : ""} sem prazo não aparece{noDate > 1 ? "m" : ""} aqui.</p>}

      <div className="card mt-4 overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line text-center text-xs font-bold text-mute">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="py-2"><span className="sm:hidden">{WEEKDAYS[d][0]}</span><span className="hidden sm:inline">{WEEKDAYS[d].slice(0, 3)}</span></div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.slice(0, weeks * 7).map((d) => {
            const items = byDay.get(d) || [];
            const out = d.slice(0, 7) !== month;
            const over = dragOver === `day:${d}`;
            const hasLate = items.some((i) => i.type === "task" && !doneCols.has(i.t.column_id) && isLate(i.t));
            return (
              <div key={d} data-drop={`day:${d}`} onClick={() => setSel(d)}
                className={`min-h-16 min-w-0 overflow-hidden border-b border-r border-line p-1 text-left sm:min-h-28 [&:nth-child(7n)]:border-r-0 ${out ? "bg-paper/40" : ""} ${over ? "bg-accent/15 outline outline-2 -outline-offset-2 outline-accent" : ""} ${sel === d ? "sm:bg-raised" : ""}`}>
                <span className={`num grid size-6 place-items-center rounded-full text-xs font-bold ${d === today ? "bg-accent text-[#120c06]" : sel === d ? "bg-ink text-[#120c06] sm:bg-transparent sm:text-ink" : out ? "text-mute/50" : "text-mute"}`}>
                  {Number(d.slice(8))}
                </span>
                {/* celular: só pontos; computador: os itens */}
                <span className="mt-1 flex flex-wrap gap-0.5 sm:hidden">
                  {items.slice(0, 4).map((it, i) => <span key={i} className={`size-1.5 rounded-full ${it.type === "post" ? "border border-mute" : hasLate && it.type === "task" && isLate(it.t) ? "bg-bad" : "bg-ink"}`} />)}
                </span>
                <span className="mt-1 hidden min-w-0 gap-0.5 sm:grid">
                  {items.slice(0, 3).map((it) => <Chip key={it.type + (it.type === "task" ? it.t.id : it.p.id)} it={it} />)}
                  {items.length > 3 && <span className="px-1.5 text-[11px] font-semibold text-mute">+{items.length - 3}</span>}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Dia selecionado: no celular é onde se vê e arrasta */}
      <section className="mt-4" aria-live="polite">
        <h3 className="text-sm font-extrabold">{sel === today ? "Hoje" : WEEKDAYS[new Date(sel + "T12:00:00Z").getUTCDay()]}, {sel.slice(8)}/{sel.slice(5, 7)}</h3>
        <div className="mt-2 grid gap-1.5">
          {selItems.length === 0 ? <p className="text-sm text-mute">Nada neste dia.</p>
            : selItems.map((it) => <Chip key={it.type + (it.type === "task" ? it.t.id : it.p.id)} it={it} big />)}
        </div>
        <p className="mt-3 text-xs text-mute">Arraste uma demanda para outro dia para mudar o prazo. Posts (tracejados) mudam de data na entrega.</p>
      </section>
    </div>
  );
}
