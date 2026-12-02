"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fmtDate, relDays } from "@/lib/dates";

type EngPost = {
  id: string;
  type: string;
  product?: string;
  caption: string | null;
  image: string | null;
  permalink: string;
  timestamp: string;
  likes: number;
  comments: number;
  reach?: number;
  views?: number;
  saved?: number;
  shares?: number;
};

type Res = {
  configured: boolean;
  account?: { username: string; followers: number; mediaCount: number };
  posts?: EngPost[];
  hasInsights?: boolean;
  via?: "bm" | "cliente";
  error?: string;
};

const kindOf = (p: EngPost) => (p.product === "REELS" ? "Reels" : p.type === "CAROUSEL_ALBUM" ? "Carrossel" : p.type === "VIDEO" ? "Vídeo" : "Estático");
const fmt = (n: number) => n.toLocaleString("pt-BR");
const interactions = (p: EngPost) => p.likes + p.comments + (p.saved ?? 0) + (p.shares ?? 0);

export default function InstagramEngagement({ clientId }: { clientId: string }) {
  const [res, setRes] = useState<Res | null>(null);
  const [sort, setSort] = useState<"recent" | "top">("recent");

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) return;
      const r = await fetch(`/api/instagram/desempenho?client=${clientId}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      if (alive) setRes(j || { configured: true, error: "Não consegui carregar o resumo." });
    })();
    return () => { alive = false; };
  }, [clientId]);

  const stats = useMemo(() => {
    const ps = res?.posts || [];
    const n = ps.length;
    const likes = ps.reduce((s, p) => s + p.likes, 0);
    const comments = ps.reduce((s, p) => s + p.comments, 0);
    const saved = ps.reduce((s, p) => s + (p.saved ?? 0), 0);
    const shares = ps.reduce((s, p) => s + (p.shares ?? 0), 0);
    const reach = ps.reduce((s, p) => s + (p.reach ?? 0), 0);
    const totalInt = likes + comments + saved + shares;
    const followers = res?.account?.followers || 0;
    const avgInt = n ? Math.round(totalInt / n) : 0;
    const rate = followers && n ? ((totalInt / n / followers) * 100).toFixed(2).replace(".", ",") : null;

    const byKind = (["Reels", "Carrossel", "Estático"] as const).map((k) => {
      const items = ps.filter((p) => kindOf(p) === k);
      const avg = items.length ? Math.round(items.reduce((s, p) => s + interactions(p), 0) / items.length) : 0;
      return { k, count: items.length, avg };
    });

    return { n, likes, comments, saved, shares, reach, avgInt, rate, byKind };
  }, [res]);

  if (!res) return <div className="card mt-6 p-8 text-sm text-mute">Carregando engajamento do Instagram…</div>;
  if (!res.configured) {
    return (
      <div className="card mt-6 p-6 text-sm text-mute">
        Instagram ainda não configurado neste ambiente.
      </div>
    );
  }
  if (res.error) {
    return (
      <div className="card mt-6 p-6">
        <p className="font-bold">Não consegui ler os engajamentos</p>
        <p className="mt-2 text-sm text-warn">{res.error}</p>
      </div>
    );
  }

  const posts = [...(res.posts || [])].sort((a, b) =>
    sort === "top" ? interactions(b) - interactions(a) : b.timestamp.localeCompare(a.timestamp)
  );

  return (
    <div className="mt-6 space-y-6">
      {/* KPIs */}
      <div className="card grid grid-cols-2 overflow-hidden lg:grid-cols-5 [&>*]:border-line [&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0 [&>*:nth-child(-n+4)]:border-b lg:[&>*:nth-child(-n+4)]:border-b-0">
        <Box label="Seguidores" value={fmt(res.account?.followers ?? 0)} sub={`@${res.account?.username} · ${fmt(res.account?.mediaCount ?? 0)} posts`} />
        <Box label={`Curtidas (${stats.n} posts)`} value={fmt(stats.likes)} sub={stats.n ? `média ${fmt(Math.round(stats.likes / stats.n))} / post` : "—"} />
        <Box label={`Comentários (${stats.n} posts)`} value={fmt(stats.comments)} sub={stats.n ? `média ${fmt(Math.round(stats.comments / stats.n))} / post` : "—"} />
        <Box label="Média por post" value={fmt(stats.avgInt)} sub={stats.rate ? `${stats.rate}% dos seguidores` : "interações por post"} />
        <Box
          label={res.hasInsights ? "Alcance acumulado" : "Alcance e salvamentos"}
          value={res.hasInsights ? fmt(stats.reach) : "—"}
          sub={res.hasInsights ? `${fmt(stats.saved)} salvos · ${fmt(stats.shares)} envios` : "adicione instagram_manage_insights ao token"}
        />
      </div>

      {/* Por formato + lista */}
      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="card h-fit p-5">
          <h2 className="text-[17px] font-extrabold tracking-tight">Por formato</h2>
          <p className="mt-1 text-xs text-mute">Média de interações nos últimos {stats.n} posts.</p>
          <div className="mt-4 grid gap-3">
            {stats.byKind.map((x) => {
              const max = Math.max(1, ...stats.byKind.map((i) => i.avg));
              return (
                <div key={x.k} className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span className="font-semibold">{x.k} <span className="text-xs text-mute">({x.count})</span></span>
                    <span className="num font-bold">{x.count ? fmt(x.avg) : "—"}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${x.count ? (x.avg / max) * 100 : 0}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          {!res.hasInsights && (
            <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-mute">
              Curtidas, comentários e seguidores já vêm com <code className="text-ink">instagram_basic</code>. Para ver alcance, salvamentos e compartilhamentos, gere o token marcando também <code className="text-ink">instagram_manage_insights</code>.
            </p>
          )}
        </section>

        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[17px] font-extrabold tracking-tight">Últimos {posts.length} posts no Instagram</h2>
            <div className="flex gap-1">
              <button className={`btn min-h-8 px-3 text-xs ${sort === "recent" ? "border-accent text-accent" : ""}`} onClick={() => setSort("recent")}>Mais recentes</button>
              <button className={`btn min-h-8 px-3 text-xs ${sort === "top" ? "border-accent text-accent" : ""}`} onClick={() => setSort("top")}>Maior engajamento</button>
            </div>
          </div>

          {posts.length === 0 ? (
            <p className="card mt-3 p-6 text-sm text-mute">Nenhum post encontrado nesta conta.</p>
          ) : (
            <div className="mt-3 grid gap-2.5">
              {posts.map((p) => (
                <a key={p.id} href={p.permalink} target="_blank" rel="noopener" className="card flex items-center gap-4 p-3 transition-colors hover:border-mute/50 hover:bg-raised">
                  <span className="aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-lg bg-line">
                    {p.image && <img src={p.image} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="num flex flex-wrap items-center gap-2 text-xs text-mute">
                      <b className="text-ink">{kindOf(p)}</b>
                      <span>{fmtDate(p.timestamp)}</span>
                      <span>{relDays(p.timestamp)}</span>
                    </span>
                    <span className="mt-1 line-clamp-2 block text-sm text-ink/90">{p.caption || "(sem legenda)"}</span>
                  </span>
                  <span className="num flex shrink-0 flex-wrap justify-end gap-4 text-right text-xs">
                    <span><b className="block text-sm text-ink">{fmt(p.likes)}</b><span className="text-mute">curtidas</span></span>
                    <span><b className="block text-sm text-ink">{fmt(p.comments)}</b><span className="text-mute">coment.</span></span>
                    {res.hasInsights && p.reach != null && <span><b className="block text-sm text-ink">{fmt(p.reach)}</b><span className="text-mute">alcance</span></span>}
                    {res.hasInsights && p.saved != null && <span><b className="block text-sm text-ink">{fmt(p.saved)}</b><span className="text-mute">salvos</span></span>}
                  </span>
                </a>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Box({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="px-4 py-4">
      <p className="text-xs font-semibold text-mute">{label}</p>
      <p className="title-wide num mt-1 text-[28px]">{value}</p>
      <p className="mt-1 truncate text-xs text-mute">{sub}</p>
    </div>
  );
}
