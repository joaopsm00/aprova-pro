"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { clientPath } from "@/lib/clientPath";
import { firstPassStats, type ApprovedPost, type FirstPass } from "@/lib/tasks";

type C = { id: string; name: string; color: string; slug?: string | null };
const pct = (r: number) => `${Math.round(r * 100)}%`;
const tone = (r: number) => (r >= 0.8 ? "text-ok" : r >= 0.6 ? "text-warn" : "text-bad");
const bar = (r: number) => (r >= 0.8 ? "bg-ok" : r >= 0.6 ? "bg-warn" : "bg-bad");

/** Taxa de aprovação de primeira: posts aprovados pelo cliente sem nenhum pedido de ajuste (últimos 30 dias). */
export default function FirstPassCard({ clients }: { clients: C[] }) {
  const [s, setS] = useState<FirstPass | null>(null);
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("posts").select("client_id,approval_at,adjust_count")
        .eq("approval", "aprovado").gte("approval_at", new Date(Date.now() - 60 * 86400000).toISOString());
      setS(firstPassStats((data as ApprovedPost[]) || []));
    })();
  }, []);

  if (!s) return <div className="card h-36 animate-pulse" />;
  const name = (id: string) => clients.find((c) => c.id === id);
  const diff = s.rate != null && s.prevRate != null ? Math.round((s.rate - s.prevRate) * 100) : null;

  return (
    <section className="card p-5" aria-label="Aprovação de primeira">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div>
          <h2 className="text-[15px] font-extrabold tracking-tight">Aprovação de primeira</h2>
          <p className="text-xs text-mute">Posts que o cliente aprovou sem pedir ajuste · últimos 30 dias</p>
          {s.rate == null ? (
            <p className="mt-4 text-sm text-mute">Ainda não há posts aprovados nesse período. O número aparece quando os clientes começarem a aprovar pelo link.</p>
          ) : (
            <div className="mt-3 flex items-end gap-4">
              <p className={`title-wide num text-[52px] leading-none ${tone(s.rate)}`}>{pct(s.rate)}</p>
              <div className="pb-1 text-sm leading-snug">
                <p className="num text-mute"><b className="text-ink">{s.first}</b> de {s.total} posts</p>
                {diff != null && (
                  <p className={`num font-semibold ${diff > 0 ? "text-ok" : diff < 0 ? "text-bad" : "text-mute"}`}>
                    {diff > 0 ? "▲" : diff < 0 ? "▼" : "="} {Math.abs(diff)} pts <span className="font-normal text-mute">vs. 30 dias antes</span>
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
        {s.byClient.length > 0 && (
          <ul className="grid min-w-0 flex-1 gap-2 sm:max-w-md" aria-label="Por cliente, do menor para o maior">
            {s.byClient.slice(0, 5).map((c) => {
              const cl = name(c.client_id);
              return (
                <li key={c.client_id}>
                  <Link href={clientPath(cl || { id: c.client_id })} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 hover:opacity-80">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: cl?.color }} />
                      <span className="truncate">{cl?.name || "Cliente"}</span>
                    </span>
                    <span className="num text-xs text-mute"><b className={tone(c.rate)}>{pct(c.rate)}</b> · {c.first}/{c.total}</span>
                    <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-paper">
                      <span className={`block h-full rounded-full ${bar(c.rate)}`} style={{ width: pct(c.rate) }} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
