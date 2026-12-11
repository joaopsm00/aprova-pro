"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, type Kind } from "@/lib/supabase";
import { KIND_LABEL } from "@/lib/drive";
import { fmtDate } from "@/lib/dates";

type Hit = { key: string; group: string; title: string; sub: string; href: string };

// Escapa os curingas do ilike para a busca ser literal.
// Vírgulas e parênteses quebram o filtro "or" do banco: viram espaço.
const like = (q: string) => `%${q.replace(/[,()]/g, " ").replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Busca global (Ctrl/⌘ K): clientes, entregas, posts (título, legenda, roteiro) e demandas. O banco só devolve o que a pessoa pode ver. */
export default function SearchBox() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => { if (open) requestAnimationFrame(() => input.current?.focus()); else { setQ(""); setHits([]); } }, [open]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    let live = true;
    const t = setTimeout(async () => {
      setBusy(true);
      const l = like(term);
      const [c, d, p, k] = await Promise.all([
        supabase.from("clients").select("id,name,handle").or(`name.ilike.${l},handle.ilike.${l}`).limit(5),
        supabase.from("deliveries").select("id,title,client:clients(name)").ilike("title", l).limit(5),
        supabase.from("posts").select("id,delivery_id,kind,number,title,scheduled_at,client:clients(name)").or(`title.ilike.${l},caption.ilike.${l},script.ilike.${l}`).limit(8),
        supabase.from("tasks").select("id,title,due_at,client:clients(name)").ilike("title", l).limit(8),
      ]);
      if (!live) return;
      const name = (x: unknown) => ((x as { client?: { name?: string } | null }).client?.name) || "";
      const out: Hit[] = [
        ...((c.data as { id: string; name: string; handle: string | null }[]) || []).map((x) => ({ key: "c" + x.id, group: "Clientes", title: x.name, sub: x.handle ? `@${x.handle}` : "", href: `/clientes/${x.id}` })),
        ...((d.data as { id: string; title: string }[]) || []).map((x) => ({ key: "d" + x.id, group: "Entregas", title: x.title, sub: name(x), href: `/entregas/${x.id}` })),
        ...((p.data as { id: string; delivery_id: string; kind: Kind; number: number; title: string | null; scheduled_at: string | null }[]) || []).map((x) => ({
          key: "p" + x.id, group: "Posts", title: `${KIND_LABEL[x.kind]} ${x.number}${x.title ? ` · ${x.title}` : ""}`, sub: [name(x), x.scheduled_at ? fmtDate(x.scheduled_at) : ""].filter(Boolean).join(" · "), href: `/entregas/${x.delivery_id}#post-${x.id}` })),
        ...((k.data as { id: string; title: string; due_at: string | null }[]) || []).map((x) => ({ key: "t" + x.id, group: "Demandas", title: x.title, sub: [name(x), x.due_at ? `prazo ${fmtDate(x.due_at)}` : ""].filter(Boolean).join(" · "), href: `/demandas?d=${x.id}` })),
      ];
      setHits(out); setHi(0); setBusy(false);
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const go = (h: Hit) => { setOpen(false); router.push(h.href); };
  let lastGroup = "";

  return (
    <>
      <button onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-sm text-mute hover:border-mute hover:text-ink" aria-label="Buscar">
        <span aria-hidden="true">⌕</span><span className="hidden md:inline">Buscar</span><kbd className="hidden rounded border border-line px-1 text-[10px] md:inline">Ctrl K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 p-4 pt-[12vh]" onClick={() => setOpen(false)}>
          <div className="card mx-auto max-w-xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Busca">
            <input ref={input} className="w-full border-b border-line bg-transparent px-4 py-3.5 text-[16px] outline-none" placeholder="Buscar clientes, entregas, posts, demandas…"
              value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
                if (e.key === "Enter" && hits[hi]) go(hits[hi]);
              }} />
            <div className="max-h-[60vh] overflow-y-auto p-1">
              {q.trim().length < 2 && <p className="p-4 text-sm text-mute">Digite pelo menos 2 letras. Procura em nomes de clientes, entregas, títulos, legendas, roteiros e demandas.</p>}
              {q.trim().length >= 2 && !busy && hits.length === 0 && <p className="p-4 text-sm text-mute">Nada encontrado.</p>}
              {hits.map((h, i) => {
                const head = h.group !== lastGroup ? (lastGroup = h.group) : null;
                return (
                  <div key={h.key}>
                    {head && <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.08em] text-mute">{head}</p>}
                    <Link href={h.href} onClick={() => setOpen(false)} onMouseEnter={() => setHi(i)}
                      className={`block rounded-md px-3 py-2 ${i === hi ? "bg-paper" : ""}`}>
                      <span className="block truncate text-sm font-semibold">{h.title}</span>
                      {h.sub && <span className="block truncate text-xs text-mute">{h.sub}</span>}
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
