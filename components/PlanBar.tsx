"use client";
import { useState } from "react";
import { supabase, type Delivery, type Post } from "@/lib/supabase";
import { KIND_LABEL } from "@/lib/drive";
import { fmtDate } from "@/lib/dates";

/** Etapa do cronograma dentro da entrega: enviar para o cliente aprovar antes de produzir. */
export default function PlanBar({ d, posts, link, onDelivery, onPosts }: {
  d: Delivery; posts: Post[]; link: string;
  onDelivery: (patch: Partial<Delivery>) => Promise<void> | void;
  onPosts: () => Promise<void> | void;
}) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [msgCopied, setMsgCopied] = useState(false);
  const st = d.plan_status || "dispensado";
  if (st === "dispensado") return null;

  const ok = posts.filter((p) => p.plan_approval === "aprovado").length;
  const missing = posts.filter((p) => !(p.script?.trim() || p.slides?.some((x) => x.trim()))).length;
  const adj = posts.filter((p) => p.plan_approval === "ajuste");
  const pend = posts.length - ok - adj.length;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch {} };

  const send = async () => {
    setBusy(true); setErr("");
    await onDelivery({ plan_status: "enviado", plan_sent_at: new Date().toISOString() });
    setMsg(message("novo"));
    setBusy(false);
  };
  // mensagem pronta para a gestora mandar no WhatsApp do cliente
  const message = (kind: "novo" | "ajuste" | "lembrete") => ({
    novo: `Oi! O roteiro de ${d.title} está pronto para sua aprovação 🙂\n\nÉ só abrir o link, ler cada conteúdo e tocar em Aprovar ou Pedir ajuste:\n${link}`,
    ajuste: `Oi! Ajustamos o roteiro de ${d.title} como você pediu. Dá uma olhada de novo nos itens corrigidos:\n${link}`,
    lembrete: `Oi! Passando para lembrar do roteiro de ${d.title}: ainda tem ${pend} conteúdo${pend === 1 ? "" : "s"} esperando sua aprovação.\n${link}`,
  })[kind];
  const copyMsg = async () => { try { await navigator.clipboard.writeText(msg); setMsgCopied(true); setTimeout(() => setMsgCopied(false), 2500); } catch {} };
  const skip = async () => { setBusy(true); await onDelivery({ plan_status: "dispensado" }); await onPosts(); setBusy(false); };
  const resend = async (p: Post) => {
    setErr("");
    const { error } = await supabase.from("posts").update({ plan_approval: "pendente" }).eq("id", p.id);
    if (error) { setErr("Não deu para reenviar. Tente de novo."); return; }
    await onPosts();
    if (adj.length === 1) setMsg(message("ajuste"));
  };

  return (
    <section className={`card mt-6 p-5 ${st === "aprovado" ? "" : "border-accent/40"}`} aria-label="Cronograma">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-accent">Antes da produção</p>
          <h2 className="text-lg font-bold">Aprovação do roteiro</h2>
          <p className="mt-0.5 text-sm text-mute">
            {st === "rascunho" && "Monte o roteiro (ou cole o documento do mês) e envie para o cliente aprovar. Cada item que ele aprovar já vai para a Produção, sem esperar os outros."}
            {st === "enviado" && <>Enviado {d.plan_sent_at ? `em ${fmtDate(d.plan_sent_at, true)}` : ""}. O cliente vê só o texto, sem arquivos. Cada item aprovado já vai para a Produção.</>}
            {st === "aprovado" && <>Aprovado{d.plan_approved_by ? ` por ${d.plan_approved_by}` : ""}{d.plan_approved_at ? ` em ${fmtDate(d.plan_approved_at, true)}` : ""}. As tarefas já estão na Produção.</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {st === "rascunho" && <>
            <button className="btn" onClick={skip} disabled={busy}>Pular esta etapa</button>
            <button className="btn-pri" onClick={send} disabled={busy || !posts.length || missing > 0} title={!posts.length ? "Monte ou importe o roteiro primeiro" : missing ? "Escreva o roteiro de todos os itens antes de enviar" : undefined}>
              {missing ? `Faltam ${missing} roteiro${missing === 1 ? "" : "s"}` : "Enviar roteiro ao cliente"}
            </button>
          </>}
          {st !== "rascunho" && <button className="btn" onClick={copy}>{copied ? "Link copiado ✓" : "Copiar link do cliente"}</button>}
          {st === "enviado" && pend > 0 && !adj.length && <button className="btn" onClick={() => setMsg(message("lembrete"))}>Lembrar o cliente</button>}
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

      {msg && (
        <div className="mt-4 rounded-xl border border-accent/40 bg-accent/5 p-4" role="status">
          <p className="text-sm font-bold">Mensagem pronta para o cliente</p>
          <textarea aria-label="Mensagem para o cliente" className="field mt-2 min-h-28 text-sm" value={msg} onChange={(e) => setMsg(e.target.value)} />
          <div className="mt-2 flex flex-wrap gap-2">
            <a className="btn-pri" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener">Abrir no WhatsApp</a>
            <button className="btn" onClick={copyMsg}>{msgCopied ? "Mensagem copiada ✓" : "Copiar mensagem"}</button>
            <button className="btn" onClick={() => setMsg("")}>Fechar</button>
          </div>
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
              <button className="btn shrink-0" onClick={() => resend(p)}>Corrigi · reenviar</button>
            </li>
          ))}
          <li className="text-xs text-mute">Corrija o roteiro, o tema ou a legenda nos posts abaixo e toque em reenviar. O item volta para o cliente aprovar.</li>
        </ul>
      )}
      {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}
    </section>
  );
}
