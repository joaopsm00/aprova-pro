"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { relTime } from "@/lib/dates";

type Row = { batch: string; kind: "client" | "delivery" | "post" | "task"; label: string | null; detail: string | null; deleted_by: string | null; deleted_at: string };
type Mem = { user_id: string; email: string; name: string | null };
const KIND: Record<Row["kind"], { label: string; d: string }> = {
  client: { label: "Cliente", d: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" },
  delivery: { label: "Entrega", d: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4" },
  post: { label: "Post", d: "M4 4h16v16H4zM4 15l4-4 5 5 3-3 4 4" },
  task: { label: "Demanda", d: "m9 11 3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" },
};
const DAY = 86400000;

function Lixeira() {
  const [rows, setRows] = useState<Row[]>([]);
  const [count, setCount] = useState<Record<string, number>>({});
  const [members, setMembers] = useState<Mem[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = async () => {
    await supabase.rpc("trash_cleanup");
    const [r, all, m] = await Promise.all([
      supabase.from("trash").select("batch,kind,label,detail,deleted_by,deleted_at").eq("root", true).order("deleted_at", { ascending: false }),
      supabase.from("trash").select("batch").eq("root", false),
      supabase.from("members").select("user_id,email,name"),
    ]);
    if (r.error) { setMissing(true); setLoading(false); return; }
    setRows((r.data as Row[]) || []);
    const c: Record<string, number> = {};
    for (const x of (all.data as { batch: string }[]) || []) c[x.batch] = (c[x.batch] || 0) + 1;
    setCount(c);
    setMembers((m.data as Mem[]) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const who = (uid: string | null) => { const m = members.find((x) => x.user_id === uid); return m ? m.name?.trim() || m.email.split("@")[0] : "alguém"; };
  const restore = async (r: Row) => {
    setBusy(r.batch); setMsg(null);
    const { error } = await supabase.rpc("trash_restore", { p_batch: r.batch });
    setBusy("");
    if (error) setMsg({ ok: false, text: error.message.includes("restaure_pai_antes") ? "Este item está dentro de algo que também está na lixeira. Restaure aquilo primeiro." : "Não deu para restaurar. Tente de novo." });
    else { setMsg({ ok: true, text: `${KIND[r.kind].label} “${r.label}” voltou para o lugar.` }); load(); }
  };
  const purge = async (r: Row) => {
    setBusy(r.batch); setMsg(null); setConfirm(null);
    const { error } = await supabase.rpc("trash_purge", { p_batch: r.batch });
    setBusy("");
    if (error) setMsg({ ok: false, text: "Só quem apagou ou um gestor pode apagar de vez." });
    else { setMsg({ ok: true, text: `“${r.label}” foi apagado de vez.` }); load(); }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-3xl font-extrabold">Lixeira</h1>
      <p className="mt-1 text-sm text-mute">Clientes, entregas, posts e demandas apagados ficam aqui por 30 dias. Restaurar devolve tudo o que estava junto: posts, demandas, comentários e checklist.</p>
      {msg && <p className={`mt-4 rounded-xl px-4 py-3 text-sm font-semibold ${msg.ok ? "bg-ok/10 text-ok" : "bg-bad/10 text-bad"}`} role="status">{msg.text}</p>}
      {loading ? <p className="mt-8 text-mute">Carregando…</p>
        : missing ? <p className="card mt-6 p-5 text-sm text-mute">A lixeira ainda não foi ligada no banco.</p>
        : rows.length === 0 ? (
          <div className="card mt-6 grid place-items-center gap-2 p-10 text-center">
            <svg viewBox="0 0 24 24" className="size-10 text-mute/50" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>
            <p className="font-semibold">A lixeira está vazia</p>
            <p className="text-sm text-mute">O que for apagado aparece aqui.</p>
          </div>
        ) : (
          <ul className="mt-6 overflow-hidden rounded-xl border border-line">
            {rows.map((r) => {
              const left = Math.max(0, 30 - Math.floor((Date.now() - new Date(r.deleted_at).getTime()) / DAY));
              const n = count[r.batch] || 0;
              return (
                <li key={r.batch} className="flex flex-wrap items-center gap-3 border-b border-line bg-card px-4 py-3 last:border-0 sm:flex-nowrap">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-mute">
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={KIND[r.kind].d} /></svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.label || "Sem nome"}</span>
                    <span className="block truncate text-xs text-mute">
                      {KIND[r.kind].label}{r.detail ? ` · ${r.detail}` : ""}{n ? ` · com mais ${n} ${n === 1 ? "item" : "itens"}` : ""} · {who(r.deleted_by)} apagou {relTime(r.deleted_at)} · <span className={left <= 3 ? "text-warn" : ""}>some em {left} {left === 1 ? "dia" : "dias"}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    {confirm === r.batch ? <>
                      <button className="btn" onClick={() => setConfirm(null)}>Cancelar</button>
                      <button className="btn border-bad text-bad hover:bg-bad/10" disabled={busy === r.batch} onClick={() => purge(r)}>Apagar para sempre</button>
                    </> : <>
                      <button className="btn text-mute hover:border-bad hover:text-bad" onClick={() => setConfirm(r.batch)}>Apagar de vez</button>
                      <button className="btn-pri" disabled={busy === r.batch} onClick={() => restore(r)}>{busy === r.batch ? "…" : "Restaurar"}</button>
                    </>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}

export default function Page() { return <Shell><Lixeira /></Shell>; }
