"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { WEEKDAYS, ddmm, toIso, weekdayOf } from "@/lib/dates";
import { spDay } from "@/lib/tasks";
import { byDay, rangeLabel, weekly, type TeamSlot } from "@/lib/gravacao";

type Mem = { user_id: string; email: string; name: string | null };
type Cli = { id: string; name: string };
const memberName = (m?: Mem) => (m ? m.name?.trim() || m.email.split("@")[0] : "—");
const STATUS: Record<TeamSlot["status"], { label: string; cls: string }> = {
  livre: { label: "Livre", cls: "bg-ink/5 text-mute" },
  reservado: { label: "Reservado · confirmar", cls: "bg-warn/10 text-warn" },
  confirmado: { label: "Confirmado", cls: "bg-ok/10 text-ok" },
};

/** Agenda única de gravação: horários por filmmaker, que os clientes reservam pelo link. */
function Agenda() {
  const today = spDay(new Date().toISOString());
  const [slots, setSlots] = useState<TeamSlot[]>([]);
  const [members, setMembers] = useState<Mem[]>([]);
  const [clients, setClients] = useState<Cli[]>([]);
  const [fWho, setFWho] = useState("");
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  // formulário
  const [who, setWho] = useState("");
  const [day, setDay] = useState(today);
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("12:00");
  const [place, setPlace] = useState("");
  const [weeks, setWeeks] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const [s, m, c] = await Promise.all([
      supabase.from("recording_slots").select("*").gte("ends_at", new Date().toISOString()).order("starts_at").limit(500),
      supabase.from("members").select("user_id,email,name").order("created_at"),
      supabase.from("clients").select("id,name"),
    ]);
    setMissing(!!s.error);
    setSlots((s.data as TeamSlot[]) || []);
    setMembers((m.data as Mem[]) || []);
    setClients((c.data as Cli[]) || []);
    setLoading(false);
  };
  useEffect(() => {
    load();
    // reservas e cancelamentos dos clientes aparecem na hora
    let t: ReturnType<typeof setTimeout> | undefined;
    const ch = supabase.channel("recording-agenda")
      .on("postgres_changes", { event: "*", schema: "public", table: "recording_slots" }, () => { clearTimeout(t); t = setTimeout(load, 300); })
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, []);
  useEffect(() => { if (!who && members[0]) setWho(members[0].user_id); }, [members, who]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!who || !day || from >= to) { setMsg({ ok: false, text: "Confira filmmaker, dia e horário (o fim precisa ser depois do início)." }); return; }
    setBusy(true); setMsg(null);
    const days = weekly(day, weeks);
    const errs: string[] = [];
    for (const d of days) {
      const { error } = await supabase.from("recording_slots").insert({ filmmaker: who, starts_at: toIso(d, from), ends_at: toIso(d, to), place: place.trim() || null });
      if (error) errs.push(`${ddmm(d)}: ${error.message.includes("sobrepõe") ? "já tem horário nesse período" : "não deu para salvar"}`);
    }
    setBusy(false);
    const okN = days.length - errs.length;
    setMsg(errs.length ? { ok: false, text: `${okN ? `${okN} aberto${okN > 1 ? "s" : ""}. ` : ""}${errs.join(" · ")}` } : { ok: true, text: `${okN} horário${okN > 1 ? "s" : ""} aberto${okN > 1 ? "s" : ""} ✓` });
    load();
  };
  const patch = async (s: TeamSlot, p: Partial<TeamSlot>) => {
    const { error } = await supabase.from("recording_slots").update(p).eq("id", s.id);
    if (error) setMsg({ ok: false, text: "Não deu para atualizar. Tente de novo." });
    load();
  };
  const remove = async (s: TeamSlot) => {
    await supabase.from("recording_slots").delete().eq("id", s.id);
    load();
  };

  const shown = useMemo(() => slots.filter((s) => !fWho || s.filmmaker === fWho), [slots, fWho]);
  const days = byDay(shown);
  const pending = slots.filter((s) => s.status === "reservado").length;
  const mem = (id: string) => members.find((m) => m.user_id === id);
  const cli = (id: string | null) => clients.find((c) => c.id === id)?.name || "Cliente";

  if (missing) return <p className="card p-6 text-sm text-mute">A agenda de gravação ainda não está ativa no banco. Ela entra junto com as mudanças de banco pendentes.</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">Agenda de gravação</h1>
            <p className="mt-1 text-sm text-mute">Uma agenda para todos os clientes. Quem aprova o cronograma escolhe um horário livre, e ele some para os outros.</p>
          </div>
          <select className="field w-auto" value={fWho} onChange={(e) => setFWho(e.target.value)} aria-label="Filmmaker">
            <option value="">Todos os filmmakers</option>
            {members.map((m) => <option key={m.user_id} value={m.user_id}>{memberName(m)}</option>)}
          </select>
        </div>
        {pending > 0 && <p className="mt-4 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm"><b className="text-warn">{pending} reserva{pending > 1 ? "s" : ""} para confirmar.</b> Confirme ou libere o horário.</p>}
        {loading ? <p className="mt-6 text-sm text-mute">Carregando…</p> : !days.length ? (
          <p className="card mt-6 p-5 text-sm text-mute">Nenhum horário aberto. Abra horários ao lado para os clientes poderem escolher.</p>
        ) : (
          <div className="mt-6 grid gap-6">
            {days.map(([d, ss]) => (
              <section key={d}>
                <h2 className="border-b border-line pb-2 text-sm font-bold">{WEEKDAYS[weekdayOf(d)]}, {ddmm(d)}{d === today ? " · hoje" : ""}</h2>
                <ul className="mt-2 grid gap-2">
                  {ss.map((s) => (
                    <li key={s.id} className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
                      <span className="num w-28 shrink-0 font-bold">{rangeLabel(s)}</span>
                      <span className="min-w-0 flex-1 text-sm">
                        <b>{memberName(mem(s.filmmaker))}</b>{s.place ? <span className="text-mute"> · {s.place}</span> : null}
                        {s.delivery_id && (
                          <span className="block text-mute">
                            <Link className="font-semibold text-ink underline decoration-line underline-offset-2" href={`/entregas/${s.delivery_id}`}>{cli(s.client_id)}</Link>
                            {s.booked_by ? ` · ${s.booked_by}` : ""}{s.note ? ` · “${s.note}”` : ""}
                          </span>
                        )}
                      </span>
                      <span className={`chip ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                      <span className="flex gap-2">
                        {s.status === "reservado" && <button className="btn-pri" onClick={() => patch(s, { status: "confirmado" })}>Confirmar</button>}
                        {s.status !== "livre" && <button className="btn" onClick={() => { if (window.confirm("Liberar este horário? O cliente perde a reserva e o horário volta a ficar livre.")) patch(s, { delivery_id: null }); }}>Liberar</button>}
                        {s.status === "livre" && <button className="btn" onClick={() => remove(s)}>Excluir</button>}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
      <aside>
        <form onSubmit={add} className="card sticky top-20 p-5">
          <h2 className="font-bold">Abrir horários</h2>
          <label className="label mt-3" htmlFor="gw">Filmmaker</label>
          <select id="gw" className="field" value={who} onChange={(e) => setWho(e.target.value)}>
            {members.map((m) => <option key={m.user_id} value={m.user_id}>{memberName(m)}</option>)}
          </select>
          <label className="label mt-3" htmlFor="gd">Dia</label>
          <input id="gd" type="date" className="field" min={today} value={day} onChange={(e) => setDay(e.target.value)} />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="text-sm font-semibold">Das<input type="time" className="field mt-1 font-normal" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="text-sm font-semibold">Até<input type="time" className="field mt-1 font-normal" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <label className="label mt-3" htmlFor="gp">Local (opcional)</label>
          <input id="gp" className="field" placeholder="Estúdio, no cliente…" value={place} onChange={(e) => setPlace(e.target.value)} />
          <label className="label mt-3" htmlFor="gr">Repetir</label>
          <select id="gr" className="field" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            <option value={1}>Só neste dia</option>
            {[2, 3, 4, 6, 8].map((n) => <option key={n} value={n}>Toda semana, por {n} semanas</option>)}
          </select>
          <button className="btn-pri mt-4 w-full" disabled={busy || !members.length}>{busy ? "Salvando…" : "Abrir horário"}</button>
          {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-ok" : "text-bad"}`} role="status">{msg.text}</p>}
          <p className="mt-3 text-xs text-mute">O mesmo filmmaker não pode ter dois horários que se sobrepõem. O cliente vê só dia, hora e local.</p>
        </form>
      </aside>
    </div>
  );
}

export default function Page() {
  return <Shell><Agenda /></Shell>;
}
