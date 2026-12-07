"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { relTime } from "@/lib/dates";

type N = { id: string; kind: string; title: string; body: string | null; href: string | null; created_at: string; read_at: string | null };
const safeHref = (h: string | null) => (h && h.startsWith("/") && !h.startsWith("//") ? h : "/");
const TONE: Record<string, string> = { client_adjust: "bg-warn", plan_adjust: "bg-warn", late: "bg-bad", due_soon: "bg-accent", due_1h: "bg-accent", assign: "bg-ink", comment: "bg-mute" };

/** Avisos: tudo o que chegou para mim (atribuições, comentários, prazos, respostas do cliente). */
function Avisos() {
  const [list, setList] = useState<N[] | null>(null);
  const [only, setOnly] = useState(false);
  useEffect(() => {
    supabase.from("notifications").select("id,kind,title,body,href,created_at,read_at").order("created_at", { ascending: false }).limit(100)
      .then(({ data }) => setList((data as N[]) || []));
  }, []);
  if (!list) return <div className="h-72 animate-pulse rounded-2xl bg-card" />;
  const unread = list.filter((n) => !n.read_at);
  const shown = only ? unread : list;
  const markAll = async () => {
    const now = new Date().toISOString();
    setList(list.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    if (unread.length) await supabase.from("notifications").update({ read_at: now }).in("id", unread.map((n) => n.id));
  };
  const read = (n: N) => { if (!n.read_at) supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id); };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="title-wide text-[clamp(30px,5vw,44px)]">Avisos</h1>
          <p className="mt-1 text-[15px] text-mute">{unread.length ? `${unread.length} não lido${unread.length > 1 ? "s" : ""}` : "Tudo lido."}</p>
        </div>
        <div className="flex gap-2">
          <button className={`h-10 rounded-full border px-4 text-sm font-semibold ${only ? "border-accent bg-accent/15 text-accent" : "border-line text-mute"}`} onClick={() => setOnly(!only)} aria-pressed={only}>Não lidos</button>
          {unread.length > 0 && <button className="btn h-10" onClick={markAll}>Marcar tudo como lido</button>}
        </div>
      </div>
      {shown.length === 0 ? <p className="mt-8 text-sm text-mute">Quando alguém te passar uma demanda, comentar, ou o cliente responder, aparece aqui.</p> : (
        <div className="card mt-6 divide-y divide-line overflow-hidden">
          {shown.map((n) => (
            <Link key={n.id} href={safeHref(n.href)} onClick={() => read(n)} className={`flex items-start gap-3 px-4 py-3 hover:bg-paper ${n.read_at ? "opacity-60" : ""}`}>
              <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${TONE[n.kind] || "bg-accent"}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold leading-snug">{n.title}</span>
                {n.body && <span className="block truncate text-xs text-mute">{n.body}</span>}
              </span>
              <span className="shrink-0 text-xs text-mute">{relTime(n.created_at)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return <Shell><Avisos /></Shell>;
}
