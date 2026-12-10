"use client";
import { useEffect, useState } from "react";
import { DateInput, TimeInput } from "@/components/DateInput";
import { supabase, type Delivery, type Post } from "@/lib/supabase";
import { KIND_LABEL } from "@/lib/drive";
import { WEEKDAYS, ddmm, dayKey, fmtDate, localParts, toIso, weekdayOf } from "@/lib/dates";
import { rangeLabel, type TeamSlot } from "@/lib/gravacao";
import Link from "next/link";

/** Etapa do cronograma dentro da entrega: enviar para o cliente aprovar antes de produzir. */
type PlanEvent = { id: string; kind: string; name: string | null; detail: string | null; created_at: string };

export default function PlanBar({ d, posts, link, onDelivery, onPosts, events = [] }: {
  d: Delivery; posts: Post[]; link: string; events?: PlanEvent[];
  onDelivery: (patch: Partial<Delivery>) => Promise<void> | void;
  onPosts: () => Promise<void> | void;
}) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [fixing, setFixing] = useState<string | null>(null);
  // o aviso de ajuste dentro de cada post também abre a janela de correção
  useEffect(() => {
    const on = (e: Event) => setFixing((e as CustomEvent<string>).detail);
    window.addEventListener("plan-fix", on);
    return () => window.removeEventListener("plan-fix", on);
  }, []);
  // horário de gravação que o cliente reservou (agenda única)
  const [rec, setRec] = useState<TeamSlot | null | undefined>(undefined);
  const loadRec = async () => {
    const { data, error } = await supabase.from("recording_slots").select("*").eq("delivery_id", d.id).order("starts_at").limit(1);
    setRec(error ? undefined : ((data?.[0] as TeamSlot) ?? null));
  };
  useEffect(() => {
    if (d.plan_status !== "aprovado") return;
    loadRec();
    const ch = supabase.channel(`rec-${d.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "recording_slots" }, () => loadRec())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [d.id, d.plan_status]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmRec = async () => { if (!rec) return; await supabase.from("recording_slots").update({ status: "confirmado" }).eq("id", rec.id); loadRec(); };
  const fixPost = posts.find((p) => p.id === fixing && p.plan_approval === "ajuste");
  const [showAsks, setShowAsks] = useState(false);
  const st = d.plan_status || "dispensado";
  if (st === "dispensado") return null;

  const ok = posts.filter((p) => p.plan_approval === "aprovado").length;
  const adj = posts.filter((p) => p.plan_approval === "ajuste");
  const pend = posts.length - ok - adj.length;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch {} };

  const send = async () => {
    setBusy(true); setErr("");
    await onDelivery({ plan_status: "enviado", plan_sent_at: new Date().toISOString() });
    await copy();
    setBusy(false);
  };
  const skip = async () => { setBusy(true); await onDelivery({ plan_status: "dispensado" }); await onPosts(); setBusy(false); };
  const asks = events.filter((e) => e.kind === "plan_adjust");

  return (
    <section className={`card mt-6 p-5 ${st === "aprovado" ? "" : "border-accent/40"}`} aria-label="Cronograma">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-accent">Antes da produção</p>
          <h2 className="text-lg font-bold">Aprovação do cronograma</h2>
          <p className="mt-0.5 text-sm text-mute">
            {st === "rascunho" && "Importe o cronograma (temas, datas, legendas e roteiros) e envie para o cliente aprovar. Os cards de produção aparecem no quadro quando ele aprovar."}
            {st === "enviado" && <>Enviado {d.plan_sent_at ? `em ${fmtDate(d.plan_sent_at, true)}` : ""}. O cliente vê só o texto, sem arquivos.</>}
            {st === "aprovado" && <>Aprovado{d.plan_approved_by ? ` por ${d.plan_approved_by}` : ""}{d.plan_approved_at ? ` em ${fmtDate(d.plan_approved_at, true)}` : ""}. A produção já está no quadro.</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {st === "rascunho" && <>
            <button className="btn" onClick={skip} disabled={busy}>Pular esta etapa</button>
            <button className="btn-pri" onClick={send} disabled={busy || !posts.length} title={!posts.length ? "Importe o cronograma primeiro" : undefined}>
              {copied ? "Link copiado ✓" : "Enviar cronograma e copiar link"}
            </button>
          </>}
          {st !== "rascunho" && <button className="btn" onClick={copy}>{copied ? "Link copiado ✓" : "Copiar link do cliente"}</button>}
        </div>
      </div>

      {st !== "rascunho" && posts.length > 0 && (
        <>
          <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-paper" aria-hidden="true">
            <span className="bg-ok" style={{ width: `${(ok / posts.length) * 100}%` }} />
            <span className="bg-warn" style={{ width: `${(adj.length / posts.length) * 100}%` }} />
          </div>
          <p className="num mt-2 text-sm"><b className="text-ok">{ok} aprovados</b> · <b className={adj.length ? "text-warn" : "text-mute"}>{adj.length} com ajuste</b> · <span className="text-mute">{pend} pendentes</span></p>
        </>
      )}

      {st === "aprovado" && rec !== undefined && posts.some((p) => p.kind === "reels") && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-line p-3 text-sm">
          {rec ? (
            <p className="min-w-0 flex-1">
              <b>Gravação:</b> {WEEKDAYS[weekdayOf(dayKey(rec.starts_at))]} {ddmm(dayKey(rec.starts_at))}, {rangeLabel(rec)}{rec.place ? ` · ${rec.place}` : ""}
              <span className={`chip ml-2 ${rec.status === "confirmado" ? "bg-ok/10 text-ok" : "bg-warn/10 text-warn"}`}>{rec.status === "confirmado" ? "Confirmada" : "Reservada pelo cliente"}</span>
            </p>
          ) : <p className="min-w-0 flex-1 text-mute">O cliente ainda não escolheu o horário da gravação.</p>}
          {rec?.status === "reservado" && <button className="btn-pri" onClick={confirmRec}>Confirmar</button>}
          <Link className="btn" href="/gravacoes">Agenda de gravação</Link>
        </div>
      )}

      {adj.length > 0 && (
        <ul className="mt-4 grid gap-2">
          {adj.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-warn/30 bg-warn/5 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{KIND_LABEL[p.kind]} {p.number}{p.title ? ` · ${p.title}` : ""}</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">“{p.plan_note}”</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button className="btn-pri" onClick={() => setFixing(p.id)}>Corrigir</button>
              </div>
            </li>
          ))}
          <li className="text-xs text-mute">“Corrigir” abre o post com o pedido do cliente ao lado. Ao salvar, o item volta para o cliente aprovar.</li>
        </ul>
      )}
      {asks.length > 0 && (
        <div className="mt-3">
          <button className="text-xs font-semibold text-mute hover:text-ink" onClick={() => setShowAsks(!showAsks)}>
            {showAsks ? "Fechar pedidos de ajuste" : `Ver todos os pedidos de ajuste do cliente (${asks.length})`}
          </button>
          {showAsks && (
            <ul className="mt-2 grid gap-1.5">
              {asks.map((e) => (
                <li key={e.id} className="rounded-lg bg-paper px-3 py-2 text-sm">
                  <span className="whitespace-pre-wrap break-words">{e.detail}</span>
                  <span className="ml-2 text-xs text-mute">{e.name ? `${e.name} · ` : ""}{fmtDate(e.created_at, true)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}
      {fixPost && (() => {
        const i = adj.findIndex((x) => x.id === fixPost.id);
        const next = adj[i + 1] || (i > 0 ? adj[0] : undefined);
        return <PlanFix key={fixPost.id} p={fixPost} pos={i + 1} total={adj.length} hasNext={!!next} onClose={() => setFixing(null)}
          onSaved={async (resent) => { setFixing(resent && next ? next.id : null); await onPosts(); }} />;
      })()}
    </section>
  );
}

/** Janela de correção: o pedido do cliente em cima e os campos do post para alterar e reenviar. */
function PlanFix({ p, pos, total, hasNext, onClose, onSaved }: { p: Post; pos: number; total: number; hasNext: boolean; onClose: () => void; onSaved: (resent: boolean) => Promise<void> }) {
  const start = localParts(p.scheduled_at);
  const [title, setTitle] = useState(p.title || "");
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [caption, setCaption] = useState(p.caption || "");
  const [script, setScript] = useState(p.script || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const save = async (resend: boolean) => {
    setBusy(true); setErr("");
    const patch: Partial<Post> = { title: title.trim() || null, caption, script: script.trim() ? script : null, scheduled_at: date ? toIso(date, time) : null };
    if (resend) patch.plan_approval = "pendente";
    const { error } = await supabase.from("posts").update(patch).eq("id", p.id);
    setBusy(false);
    if (error) { setErr("Não deu para salvar. Tente de novo."); return; }
    await onSaved(resend);
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Corrigir post do cronograma">
      <div className="card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            {total > 1 && <p className="text-xs font-semibold text-mute">Correção {pos} de {total}</p>}
            <h2 className="text-lg font-bold">Corrigir {KIND_LABEL[p.kind]} {p.number}</h2>
          </div>
          <button className="text-sm font-semibold text-mute hover:text-ink" onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        <div className="mt-3 rounded-xl border border-warn/40 bg-warn/10 p-4">
          <p className="text-xs font-bold uppercase tracking-[0.08em] text-warn">O cliente pediu</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-base font-semibold">“{p.plan_note}”</p>
          {p.plan_at && <p className="mt-1 text-xs text-mute">{fmtDate(p.plan_at, true)}</p>}
        </div>
        <div className="mt-4 grid gap-3">
          <label className="grid gap-1 text-sm font-semibold">Tema
            <input className="field font-normal" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tema do post" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1 text-sm font-semibold">Data
              <DateInput className="font-normal" aria-label="Data" value={date} onChange={setDate} />
            </div>
            <div className="grid gap-1 text-sm font-semibold">Horário
              <TimeInput className="font-normal" aria-label="Horário" value={time} disabled={!date} onChange={setTime} />
            </div>
          </div>
          <label className="grid gap-1 text-sm font-semibold">Legenda
            <textarea className="field min-h-[140px] font-normal" value={caption} onChange={(e) => setCaption(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Roteiro
            <textarea className="field min-h-[120px] font-normal" value={script} onChange={(e) => setScript(e.target.value)} placeholder="Opcional" />
          </label>
        </div>
        {err && <p className="mt-3 text-sm text-bad" role="alert">{err}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button className="btn" onClick={() => save(false)} disabled={busy}>Só salvar</button>
          <button className="btn-pri" onClick={() => save(true)} disabled={busy}>{busy ? "Salvando…" : hasNext ? "Salvar, reenviar e ir para a próxima" : "Salvar e reenviar ao cliente"}</button>
        </div>
        <p className="mt-2 text-right text-xs text-mute">Ao reenviar, o item volta para o cliente aprovar. O pedido fica guardado no histórico.</p>
      </div>
    </div>
  );
}
