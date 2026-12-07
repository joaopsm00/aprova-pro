"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { StageHeader } from "@/components/StageList";
import { supabase, type Client, type Post } from "@/lib/supabase";
import { KIND_LABEL, coverOf, thumb } from "@/lib/drive";
import { WEEKDAYS, addDays, dayKey, ddmm, fmtTime, weekdayOf } from "@/lib/dates";

type P = Pick<Post, "id" | "client_id" | "delivery_id" | "kind" | "number" | "title" | "scheduled_at" | "cover_id" | "video_id" | "media" | "posted" | "published_at" | "publish_error" | "auto_publish">;

/** Publicação · todos os clientes: a agenda dos próximos 14 dias. */
function Agenda() {
  const [posts, setPosts] = useState<P[] | null>(null);
  const [clients, setClients] = useState<Map<string, Client>>(new Map());
  useEffect(() => {
    (async () => {
      const from = new Date(Date.now() - 86400000).toISOString();
      const to = new Date(Date.now() + 14 * 86400000).toISOString();
      const [{ data: ps }, { data: cs }] = await Promise.all([
        supabase.from("posts").select("id,client_id,delivery_id,kind,number,title,scheduled_at,cover_id,video_id,media,posted,published_at,publish_error,auto_publish")
          .gte("scheduled_at", from).lte("scheduled_at", to).order("scheduled_at"),
        supabase.from("clients").select("*").eq("archived", false),
      ]);
      const cm = new Map(((cs as Client[]) || []).map((c) => [c.id, c]));
      setClients(cm);
      setPosts(((ps as P[]) || []).filter((p) => cm.has(p.client_id)));
    })();
  }, []);
  if (!posts) return <div className="h-64 animate-pulse rounded-2xl bg-card" />;

  const today = dayKey(new Date().toISOString());
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const missing = (p: P) => (p.kind === "reels" ? (!p.video_id ? "sem vídeo" : !p.cover_id ? "sem capa" : "") : !p.media?.length ? "sem arte" : "");
  const problems = posts.filter((p) => dayKey(p.scheduled_at!) >= today && !p.published_at && (missing(p) || p.publish_error)).length;

  return (
    <>
      <StageHeader kicker="Publicação · todos os clientes" title="Agenda"
        sub={<>{posts.filter((p) => dayKey(p.scheduled_at!) >= today).length} posts nos próximos 14 dias{problems ? <> · <b className="text-warn">{problems} com pendência</b></> : null}</>} />
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
        {days.map((k, i) => {
          const ps = posts.filter((p) => dayKey(p.scheduled_at!) === k);
          if (!ps.length && i > 1) return null;
          return (
            <section key={k}>
              <h2 className="flex items-baseline justify-between border-b border-line pb-2 text-sm font-extrabold">
                <span>{i === 0 ? "Hoje" : i === 1 ? "Amanhã" : WEEKDAYS[weekdayOf(k)]}</span>
                <span className="num text-xs font-semibold text-mute">{ddmm(k)}</span>
              </h2>
              {ps.length === 0 ? <p className="mt-2 text-sm text-mute">Nada agendado.</p> : (
                <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2">
                  {ps.map((p) => {
                    const c = clients.get(p.client_id);
                    const cv = coverOf(p);
                    const miss = missing(p);
                    return (
                      <li key={p.id}>
                        <Link href={`/entregas/${p.delivery_id}?etapa=publicacao`} className="card flex items-center gap-3 p-2.5 hover:border-mute/50">
                          <span className="h-14 w-11 shrink-0 overflow-hidden rounded-md bg-paper">{cv && <img src={thumb(cv, 160)} alt="" loading="lazy" className="size-full object-cover" referrerPolicy="no-referrer" />}</span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-sm font-bold"><span className="size-2 shrink-0 rounded-full" style={{ background: c?.color }} /><span className="truncate">{c?.name}</span></span>
                            <span className="block truncate text-sm text-mute">{fmtTime(p.scheduled_at!)} · {KIND_LABEL[p.kind]} {p.number}{p.title ? ` · ${p.title}` : ""}</span>
                          </span>
                          {p.published_at ? <span className="chip shrink-0 bg-ok/10 text-ok">Publicado</span>
                            : p.publish_error ? <span className="chip shrink-0 bg-bad/10 text-bad">Erro</span>
                            : miss ? <span className="chip shrink-0 bg-warn/10 text-warn">{miss}</span>
                            : p.auto_publish ? <span className="chip shrink-0 bg-accent/10 text-accent">Agendado</span> : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

export default function Page() {
  return <Shell><Agenda /></Shell>;
}
