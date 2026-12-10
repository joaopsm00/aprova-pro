"use client";
import { useEffect, useRef, useState } from "react";

/* Calendário e horário próprios, no visual do app (o seletor nativo do navegador não aceita estilo). */

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];
const pad = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
export const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const br = (v: string) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "");

const Chevron = ({ dir }: { dir: "l" | "r" }) => (
  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d={dir === "l" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} /></svg>
);
export const CalIcon = ({ className = "size-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
);
export const ClockIcon = ({ className = "size-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);

/** Mês em grade. value e min em yyyy-mm-dd. */
export function Calendar({ value, min, onPick }: { value: string; min?: string; onPick: (v: string) => void }) {
  const base = value || todayKey();
  const [ym, setYm] = useState({ y: +base.slice(0, 4), m: +base.slice(5, 7) - 1 });
  const today = todayKey();
  const first = new Date(ym.y, ym.m, 1).getDay();
  const days = new Date(ym.y, ym.m + 1, 0).getDate();
  const prevDays = new Date(ym.y, ym.m, 0).getDate();
  const cells: { k: string; d: number; out: boolean }[] = [];
  for (let i = first - 1; i >= 0; i--) { const pm = ym.m === 0 ? 11 : ym.m - 1, py = ym.m === 0 ? ym.y - 1 : ym.y; cells.push({ k: key(py, pm, prevDays - i), d: prevDays - i, out: true }); }
  for (let d = 1; d <= days; d++) cells.push({ k: key(ym.y, ym.m, d), d, out: false });
  while (cells.length % 7 || cells.length < 42) { const n = cells.length - first - days + 1, nm = ym.m === 11 ? 0 : ym.m + 1, ny = ym.m === 11 ? ym.y + 1 : ym.y; cells.push({ k: key(ny, nm, n), d: n, out: true }); }
  const step = (n: number) => setYm(({ y, m }) => { const x = m + n; return { y: y + Math.floor(x / 12), m: ((x % 12) + 12) % 12 }; });
  return (
    <div className="select-none">
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="text-sm font-extrabold capitalize">{MONTHS[ym.m]} <span className="num text-mute">{ym.y}</span></span>
        <span className="flex gap-0.5">
          <button type="button" className="grid size-7 place-items-center rounded-md text-mute hover:bg-paper hover:text-ink" onClick={() => step(-1)} aria-label="Mês anterior"><Chevron dir="l" /></button>
          <button type="button" className="grid size-7 place-items-center rounded-md text-mute hover:bg-paper hover:text-ink" onClick={() => step(1)} aria-label="Próximo mês"><Chevron dir="r" /></button>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-bold uppercase text-mute">{WEEK.map((w, i) => <span key={i} className="py-1">{w}</span>)}</div>
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((c) => {
          const sel = c.k === value, isToday = c.k === today, off = !!min && c.k < min;
          return (
            <button key={c.k} type="button" disabled={off} onClick={() => onPick(c.k)} aria-label={br(c.k)} aria-pressed={sel}
              className={`num relative grid h-8 place-items-center rounded-lg text-[13px] transition disabled:cursor-not-allowed disabled:opacity-25
                ${sel ? "bg-gradient-to-br from-accent to-accent2 font-extrabold text-[#1a0d00]" : `hover:bg-paper ${c.out ? "text-mute/50" : "text-ink"}`}
                ${isToday && !sel ? "font-extrabold text-accent ring-1 ring-inset ring-accent/50" : ""}`}>
              {c.d}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Horas e minutos em duas colunas roláveis. value em HH:MM. */
export function TimeGrid({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const [h, m] = (value || "09:00").split(":");
  const mins = Array.from({ length: 12 }, (_, i) => pad(i * 5));
  if (!mins.includes(m)) mins.push(m), mins.sort();
  const hRef = useRef<HTMLDivElement>(null), mRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const r of [hRef, mRef]) r.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.scrollIntoView({ block: "center" });
  }, []);
  const col = "grid max-h-52 content-start gap-0.5 overflow-y-auto overscroll-contain pr-1";
  const item = (on: boolean) => `num rounded-lg py-1.5 text-center text-sm transition ${on ? "bg-gradient-to-br from-accent to-accent2 font-extrabold text-[#1a0d00]" : "hover:bg-paper"}`;
  return (
    <div>
      <div className="mb-1.5 grid grid-cols-2 gap-2 px-1 text-[10px] font-bold uppercase text-mute"><span>Hora</span><span>Minuto</span></div>
      <div className="grid grid-cols-2 gap-2">
        <div ref={hRef} className={col}>{Array.from({ length: 24 }, (_, i) => pad(i)).map((x) => <button key={x} type="button" aria-pressed={x === h} className={item(x === h)} onClick={() => onPick(`${x}:${m}`)}>{x}</button>)}</div>
        <div ref={mRef} className={col}>{mins.map((x) => <button key={x} type="button" aria-pressed={x === m} className={item(x === m)} onClick={() => onPick(`${h}:${x}`)}>{x}</button>)}</div>
      </div>
    </div>
  );
}

/** Popover preso a um botão, com fundo que fecha ao tocar fora. */
function usePop() {
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const open = (e: React.MouseEvent, w: number, h: number) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const up = r.bottom + h + 8 > window.innerHeight && r.top > h + 8;
    setAt({ x: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), y: up ? r.top - h - 6 : r.bottom + 6, up });
  };
  return { at, open, close: () => setAt(null) };
}
function Pop({ at, w, close, children }: { at: { x: number; y: number }; w: number; close: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [close]);
  return (
    <>
      <div className="fixed inset-0 z-[80]" onClick={(e) => { e.stopPropagation(); close(); }} />
      <div className="fixed z-[81] rounded-xl border border-line bg-card p-2.5 shadow-2xl shadow-black/70" style={{ left: at.x, top: Math.max(8, at.y), width: w }} onClick={(e) => e.stopPropagation()}>{children}</div>
    </>
  );
}

const fieldBtn = "field flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50";

/** Troca de input type="date": mostra dd/mm/aaaa e abre o calendário do app. */
export function DateInput({ value, onChange, min, id, className = "", disabled, clearable = true, "aria-label": aria, placeholder = "Escolher data" }: {
  value: string; onChange: (v: string) => void; min?: string; id?: string; className?: string; disabled?: boolean; clearable?: boolean; "aria-label"?: string; placeholder?: string;
}) {
  const p = usePop();
  return (
    <>
      <button type="button" id={id} disabled={disabled} aria-label={aria} className={`${fieldBtn} ${className}`} onClick={(e) => (p.at ? p.close() : p.open(e, 272, 340))}>
        <span className={`num truncate ${value ? "" : "text-mute"}`}>{value ? br(value) : placeholder}</span>
        <CalIcon className="size-4 shrink-0 text-accent" />
      </button>
      {p.at && (
        <Pop at={p.at} w={272} close={p.close}>
          <Calendar value={value} min={min} onPick={(v) => { onChange(v); p.close(); }} />
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-sm font-semibold">
            {clearable && value ? <button type="button" className="rounded-md px-2 py-1 text-bad hover:bg-bad/10" onClick={() => { onChange(""); p.close(); }}>Limpar</button> : <span />}
            <button type="button" className="rounded-md px-2 py-1 text-accent hover:bg-accent/10" disabled={!!min && todayKey() < min} onClick={() => { onChange(todayKey()); p.close(); }}>Hoje</button>
          </div>
        </Pop>
      )}
    </>
  );
}

/** Troca de input type="time": mostra HH:MM e abre horas/minutos do app. */
export function TimeInput({ value, onChange, className = "", disabled, "aria-label": aria, placeholder = "--:--" }: {
  value: string; onChange: (v: string) => void; className?: string; disabled?: boolean; "aria-label"?: string; placeholder?: string;
}) {
  const p = usePop();
  return (
    <>
      <button type="button" disabled={disabled} aria-label={aria} className={`${fieldBtn} ${className}`} onClick={(e) => (p.at ? p.close() : p.open(e, 200, 280))}>
        <span className={`num ${value ? "" : "text-mute"}`}>{value || placeholder}</span>
        <ClockIcon className="size-4 shrink-0 text-accent" />
      </button>
      {p.at && (
        <Pop at={p.at} w={200} close={p.close}>
          <TimeGrid value={value} onPick={onChange} />
          <div className="mt-2 flex justify-end border-t border-line pt-2"><button type="button" className="rounded-md px-2 py-1 text-sm font-semibold text-accent hover:bg-accent/10" onClick={p.close}>Pronto</button></div>
        </Pop>
      )}
    </>
  );
}
