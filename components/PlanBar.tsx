"use client";
import { useState } from "react";
import { supabase, type Delivery, type Post } from "@/lib/supabase";
import { KIND_LABEL } from "@/lib/drive";
import { fmtDate } from "@/lib/dates";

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
  const [confirm, setConfirm] = useState<string | null>(null);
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
  const go = (pid: string) => document.getElementById(`post-${pid}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  const resend = async (p: Post) => {
    setErr(""); setConfirm(null);
    const { error } = await supabase.from("posts").update({ plan_approval: "pendente" }).eq("id", p.id);
    if (error) setErr("Não deu para reenviar. Tente de novo."); else await onPosts();
  };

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

      {adj.length > 0 && (
        <ul className="mt-4 grid gap-2">
          {adj.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-warn/30 bg-warn/5 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{KIND_LABEL[p.kind]} {p.number}{p.title ? ` · ${p.title}` : ""}</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">“{p.plan_note}”</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button className="btn" onClick={() => go(p.id)}>Ver o post</button>
                {confirm === p.id
                  ? <>
                      <button className="btn" onClick={() => setConfirm(null)}>Cancelar</button>
                      <button className="btn-pri" onClick={() => resend(p)}>Sim, reenviar</button>
                    </>
                  : <button className="btn" onClick={() => setConfirm(p.id)}>Corrigi · reenviar</button>}
              </div>
              {confirm === p.id && <p className="w-full text-xs text-mute">Já corrigiu? O item volta para o cliente aprovar. O pedido continua guardado no histórico abaixo.</p>}
            </li>
          ))}
          <li className="text-xs text-mute">Corrija o tema, a legenda ou o roteiro no post (o pedido também aparece no próprio post) e depois toque em reenviar.</li>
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
    </section>
  );
}
