"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { relTime } from "@/lib/dates";

type N = { id: string; kind: string; title: string; body: string | null; href: string | null; created_at: string; read_at: string | null };

// Só aceita caminhos internos do app (nunca um endereço externo gravado no aviso).
const safeHref = (h: string | null) => (h && h.startsWith("/") && !h.startsWith("//") ? h : "/demandas");

/** Sino de avisos da pessoa logada. O banco só devolve os avisos dela (RLS). */
export default function Bell({ userId }: { userId: string }) {
  const [list, setList] = useState<N[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = async () => {
    const { data } = await supabase.from("notifications").select("id,kind,title,body,href,created_at,read_at").order("created_at", { ascending: false }).limit(30);
    setList((data as N[]) || []);
  };
  useEffect(() => {
    if (!userId) return;
    load();
    const ch = supabase.channel(`notif-${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (m) => {
        const n = m.new as N;
        setList((x) => [n, ...x].slice(0, 30));
        try { if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) new Notification(n.title, { body: n.body || "", icon: "/icon.svg", tag: n.id }); } catch {}
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); };
  }, [open]);

  const unread = list.filter((n) => !n.read_at).length;
  const markAll = async () => {
    const ids = list.filter((n) => !n.read_at).map((n) => n.id);
    if (!ids.length) return;
    const now = new Date().toISOString();
    setList((x) => x.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    await supabase.from("notifications").update({ read_at: now }).in("id", ids);
  };
  const read = async (n: N) => {
    setOpen(false);
    if (n.read_at) return;
    const now = new Date().toISOString();
    setList((x) => x.map((y) => (y.id === n.id ? { ...y, read_at: now } : y)));
    await supabase.from("notifications").update({ read_at: now }).eq("id", n.id);
  };

  return (
    <div className="relative" ref={box}>
      <button className="relative grid size-9 place-items-center rounded-lg text-ink/80 hover:bg-paper hover:text-ink" onClick={() => setOpen(!open)}
        aria-label={unread ? `Avisos: ${unread} não lidos` : "Avisos"} aria-expanded={open}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" /></svg>
        {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold leading-4 text-[#120c06]">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-14 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="card overflow-hidden shadow-2xl shadow-black/60">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <span className="text-sm font-extrabold">Avisos</span>
              {unread > 0 && <button className="text-xs font-semibold text-accent hover:underline" onClick={markAll}>Marcar todos como lidos</button>}
            </div>
            <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
              {list.length === 0 && <li className="p-4 text-sm text-mute">Quando alguém te passar uma demanda ou comentar numa sua, aparece aqui.</li>}
              {list.map((n) => (
                <li key={n.id}>
                  <Link href={safeHref(n.href)} onClick={() => read(n)} className={`flex gap-3 px-4 py-3 hover:bg-paper ${n.read_at ? "opacity-60" : ""}`}>
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-accent"}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold leading-snug">{n.title}</span>
                      {n.body && <span className="block truncate text-xs text-mute">{n.body}</span>}
                      <span className="block text-[11px] text-mute">{relTime(n.created_at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
