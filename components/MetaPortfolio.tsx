"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Status = {
  source: "portfolio" | "vercel" | null;
  connectedAt: string | null;
  expiresAt: string | null;
  accounts: { username: string }[];
  error: string | null;
  loginReady: boolean;
  isOwner: boolean;
};

const authHeader = async () => {
  const { data } = await supabase.auth.getSession();
  return { authorization: `Bearer ${data.session?.access_token || ""}` };
};

/** Portfólio Meta (BM) da agência: publica e lê os Instagrams que estão nele. */
export default function MetaPortfolio() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/meta/agencia", { headers: await authHeader() });
    setSt(r.ok ? await r.json() : null);
  }, []);

  useEffect(() => {
    load();
    // volta do login da Meta: /equipe?meta_ok=3 ou ?meta_erro=...
    const q = new URLSearchParams(window.location.search);
    if (q.has("meta_ok")) setMsg({ ok: true, text: `Portfólio conectado. ${q.get("meta_ok")} Instagram(s) compartilhado(s).` });
    if (q.has("meta_erro")) setMsg({ ok: false, text: q.get("meta_erro") || "Erro ao conectar." });
    if (q.has("meta_ok") || q.has("meta_erro")) window.history.replaceState(null, "", "/equipe");
  }, [load]);

  const connect = async () => {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/meta/agencia", { method: "POST", headers: await authHeader() });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.url) { window.location.href = j.url; return; }
    setMsg({ ok: false, text: j.error || "Não consegui abrir o login da Meta." });
    setBusy(false);
  };
  const disconnect = async () => {
    if (!window.confirm("Desconectar o portfólio Meta? Posts agendados de clientes sem link próprio deixam de ser publicados.")) return;
    setBusy(true);
    await fetch("/api/meta/agencia", { method: "DELETE", headers: await authHeader() });
    setBusy(false); load();
  };

  return (
    <section className="card p-6">
      <h2 className="text-2xl font-extrabold tracking-tight">Portfólio Meta</h2>
      <p className="text-sm text-mute">O portfólio (BM) da agência publica e lê os Instagrams que estão nele. Clientes que conectam a própria conta pelo link não dependem dele.</p>
      {!st ? <p className="mt-4 text-sm text-mute">Carregando…</p> : (
        <>
          <p className="mt-4 text-sm">
            {st.source === "portfolio" && <>✓ Conectado{st.connectedAt ? ` em ${new Date(st.connectedAt).toLocaleDateString("pt-BR")}` : ""}{st.expiresAt ? ` · vale até ${new Date(st.expiresAt).toLocaleDateString("pt-BR")}` : ""}.</>}
            {st.source === "vercel" && <>✓ Usando o BM 01 configurado no servidor.</>}
            {!st.source && <span className="text-warn">Nenhum portfólio conectado.</span>}
          </p>
          {st.error && <p className="mt-2 text-sm text-bad">{st.error}</p>}
          {!!st.accounts.length && (
            <p className="mt-2 text-sm text-mute">Enxerga {st.accounts.length} Instagram(s): {st.accounts.map((a) => "@" + a.username).join(", ")}</p>
          )}
          {st.isOwner ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-pri" onClick={connect} disabled={busy || !st.loginReady}>{st.source === "portfolio" ? "Reconectar portfólio" : "Conectar portfólio Meta"}</button>
              {st.source === "portfolio" && <button className="btn" onClick={disconnect} disabled={busy}>Desconectar</button>}
            </div>
          ) : <p className="mt-4 text-sm text-mute">Só o dono da agência conecta ou troca o portfólio.</p>}
          {st.isOwner && !st.loginReady && <p className="mt-2 text-xs text-mute">O login da Meta ainda não está configurado no servidor.</p>}
          {st.isOwner && <p className="mt-2 text-xs text-mute">Até a Meta aprovar o app, só funciona para quem tem função no app da Meta.</p>}
        </>
      )}
      {msg && <p className={`mt-3 text-sm font-semibold ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</p>}
    </section>
  );
}
