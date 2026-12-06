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
  days?: number;
  followerGain?: number | null;
  followerWindowDays?: number;
  hasInsights?: boolean;
  via?: "bm" | "cliente";
  error?: string;
};

const kindOf = (p: EngPost) => (p.product === "REELS" ? "Reels" : p.type === "CAROUSEL_ALBUM" ? "Carrossel" : p.type === "VIDEO" ? "Vídeo" : "Estático");
const fmt = (n: number) => n.toLocaleString("pt-BR");
const fmtSigned = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n));
const interactions = (p: EngPost) => p.likes + p.comments + (p.saved ?? 0) + (p.shares ?? 0);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export default function InstagramEngagement({ clientId, clientName }: { clientId: string; clientName: string }) {
  const [days, setDays] = useState<7 | 30>(30);
  const [res, setRes] = useState<Res | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<"recent" | "top">("recent");
  const [agency, setAgency] = useState<{ name: string; logo_url: string | null } | null>(null);

  useEffect(() => {
    supabase.from("agency").select("name,logo_url").single().then(({ data }) => {
      if (data) setAgency(data as { name: string; logo_url: string | null });
    });
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      const { data } = await supabase.auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) return;
      const r = await fetch(`/api/instagram/desempenho?client=${clientId}&days=${days}`, {
        headers: { Authorization: `Bearer ${jwt}` },
      }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      if (alive) {
        setRes(j || { configured: true, error: "Não consegui carregar o resumo." });
        setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [clientId, days]);

  const stats = useMemo(() => {
    const ps = res?.posts || [];
    const n = ps.length;
    const likes = ps.reduce((s, p) => s + p.likes, 0);
    const comments = ps.reduce((s, p) => s + p.comments, 0);
    const saved = ps.reduce((s, p) => s + (p.saved ?? 0), 0);
    const shares = ps.reduce((s, p) => s + (p.shares ?? 0), 0);
    const reach = ps.reduce((s, p) => s + (p.reach ?? 0), 0);
    const views = ps.reduce((s, p) => s + (p.views ?? 0), 0);
    const totalInt = likes + comments + saved + shares;
    const followers = res?.account?.followers || 0;
    const avgInt = n ? Math.round(totalInt / n) : 0;
    const rate = followers && n ? ((totalInt / n / followers) * 100).toFixed(2).replace(".", ",") : null;

    const byKind = (["Reels", "Carrossel", "Estático"] as const).map((k) => {
      const items = ps.filter((p) => kindOf(p) === k);
      const avg = items.length ? Math.round(items.reduce((s, p) => s + interactions(p), 0) / items.length) : 0;
      return { k, count: items.length, avg };
    });

    return { n, likes, comments, saved, shares, reach, views, totalInt, avgInt, rate, byKind };
  }, [res]);

  const posts = useMemo(() => {
    const ps = [...(res?.posts || [])];
    return ps.sort((a, b) => (sort === "top" ? interactions(b) - interactions(a) : b.timestamp.localeCompare(a.timestamp)));
  }, [res, sort]);

  const exportPdf = () => {
    if (!res?.account) return;
    const win = window.open("", "_blank");
    if (!win) return;
    const today = new Date().toLocaleDateString("pt-BR");
    const maxKind = Math.max(1, ...stats.byKind.map((x) => x.avg));

    const postCards = posts.map((p) => {
      const cap = (p.caption || "(sem legenda)").replace(/\s+/g, " ").slice(0, 88);
      const metrics = [
        ["Curtidas", fmt(p.likes)],
        ["Comentários", fmt(p.comments)],
        ...(res.hasInsights ? [
          ["Alcance", p.reach != null ? fmt(p.reach) : "—"],
          ["Visualizações", p.views != null ? fmt(p.views) : "—"],
          ["Salvamentos", p.saved != null ? fmt(p.saved) : "—"],
          ["Compartilh.", p.shares != null ? fmt(p.shares) : "—"],
        ] : []),
      ];
      return `<article class="post">
        <div class="post-top">
          ${p.image ? `<img class="thumb" src="${esc(p.image)}" alt="" referrerpolicy="no-referrer" />` : `<div class="thumb"></div>`}
          <div class="post-info">
            <div class="post-meta"><span class="badge">${esc(kindOf(p))}</span><span class="num">${esc(fmtDate(p.timestamp, true))}</span></div>
            <p class="cap">${esc(cap)}${(p.caption || "").length > 88 ? "…" : ""}</p>
          </div>
        </div>
        <div class="pgrid">${metrics.map(([l, v]) => `<div><span class="pl">${l}</span><b class="pv num">${v}</b></div>`).join("")}</div>
      </article>`;
    }).join("");

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Relatório · ${esc(clientName)} (${days}d)</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..900&display=swap" rel="stylesheet" />
<style>
  @page { size: 108mm 192mm; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body { margin: 0; padding: 0; background: #0f0d0c; color: #f2ede6; font-family: Archivo, system-ui, sans-serif; }
  body { display: flex; justify-content: center; min-height: 100vh; }
  .wrap { width: 100%; max-width: 408px; padding: 24px 20px 28px; background: #0f0d0c; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
  .brand { font-weight: 800; font-size: 14px; letter-spacing: -0.01em; }
  .brand img { height: 26px; width: auto; display: block; }
  .meta { font-size: 11px; color: #9b948b; text-align: right; line-height: 1.35; }
  .btn-print { width: 100%; margin-bottom: 16px; background: #ff7a00; color: #120c06; border: 0; border-radius: 12px; padding: 11px 16px; font-weight: 800; font-size: 13px; cursor: pointer; }
  .hero { position: relative; padding: 22px 20px; background: #161412; border: 1px solid #2b2723; border-radius: 18px; overflow: hidden; }
  .hero::before, .hero::after { content: ""; position: absolute; inset: 10px; pointer-events: none;
    background: linear-gradient(#ff7a00 0 0) top left/20px 2px, linear-gradient(#ff7a00 0 0) top left/2px 20px,
                linear-gradient(#ff7a00 0 0) top right/20px 2px, linear-gradient(#ff7a00 0 0) top right/2px 20px; background-repeat: no-repeat; }
  .hero::after { background: linear-gradient(#ff7a00 0 0) bottom left/20px 2px, linear-gradient(#ff7a00 0 0) bottom left/2px 20px,
                linear-gradient(#ff7a00 0 0) bottom right/20px 2px, linear-gradient(#ff7a00 0 0) bottom right/2px 20px; background-repeat: no-repeat; }
  .eyebrow { color: #ff7a00; font-size: 11px; font-weight: 700; margin: 0; }
  h1 { margin: 6px 0 0; font-size: 28px; font-weight: 800; font-stretch: 118%; letter-spacing: -0.025em; line-height: 1.05; }
  .sub { margin: 8px 0 0; font-size: 13px; color: #9b948b; }
  .kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 14px; }
  .kpi { background: #161412; border: 1px solid #2b2723; border-radius: 14px; padding: 14px; }
  .kpi.wide { grid-column: span 2; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .kpi .lbl { font-size: 11px; font-weight: 600; color: #9b948b; margin: 0; }
  .kpi .val { font-size: 26px; font-weight: 800; font-stretch: 115%; margin: 4px 0 0; font-variant-numeric: tabular-nums; line-height: 1.05; }
  .kpi .s { font-size: 11px; color: #9b948b; margin: 5px 0 0; }
  .pill { border-radius: 999px; background: rgba(76,212,154,.14); color: #4cd49a; padding: 5px 10px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .card { margin-top: 14px; background: #161412; border: 1px solid #2b2723; border-radius: 16px; padding: 16px; break-inside: avoid; }
  h2 { margin: 0 0 12px; font-size: 14px; font-weight: 800; letter-spacing: -0.01em; }
  .bars { display: grid; gap: 11px; }
  .bar-top { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 5px; }
  .track { height: 7px; border-radius: 999px; background: #2b2723; overflow: hidden; }
  .fill { height: 100%; background: #ff7a00; border-radius: 999px; }
  .sec-title { margin: 18px 0 10px; font-size: 14px; font-weight: 800; }
  .posts { display: grid; gap: 10px; }
  .post { background: #161412; border: 1px solid #2b2723; border-radius: 16px; padding: 14px; break-inside: avoid; }
  .post-top { display: flex; gap: 12px; align-items: flex-start; }
  .thumb { width: 52px; height: 65px; border-radius: 8px; object-fit: cover; background: #201d1a; flex-shrink: 0; }
  .post-info { min-width: 0; flex: 1; }
  .post-meta { display: flex; align-items: center; gap: 8px; font-size: 11px; color: #9b948b; }
  .badge { background: rgba(255,122,0,.15); color: #ff7a00; padding: 2px 8px; border-radius: 999px; font-weight: 700; }
  .cap { margin: 6px 0 0; font-size: 12px; line-height: 1.4; color: #d6cfc7; }
  .pgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #2b2723; }
  .pl { display: block; font-size: 10px; color: #9b948b; font-weight: 600; }
  .pv { display: block; font-size: 16px; font-weight: 800; margin-top: 2px; }
  .num { font-variant-numeric: tabular-nums; }
  .foot { margin-top: 20px; padding-top: 14px; border-top: 1px solid #2b2723; font-size: 10px; color: #9b948b; display: flex; justify-content: space-between; gap: 8px; }
  @media print { .no-print { display: none !important; } body { display: block; } .wrap { max-width: none; } }
</style>
</head>
<body>
  <div class="wrap">
    <button class="btn-print no-print" onclick="window.print()">Salvar relatório em PDF</button>
    <div class="top">
      <div class="brand">
        ${agency?.logo_url ? `<img src="${esc(agency.logo_url)}" alt="${esc(agency.name || "AprovaPost")}" />` : `<span>${esc(agency?.name || "AprovaPost")}</span>`}
      </div>
      <div class="meta">
        <div>Últimos ${days} dias</div>
        <div class="num">${esc(today)}</div>
      </div>
    </div>

    <div class="hero">
      <p class="eyebrow">Resumo do Instagram</p>
      <h1>${esc(clientName)}</h1>
      <p class="sub">@${esc(res.account.username)} · ${stats.n} ${stats.n === 1 ? "publicação" : "publicações"} · resultados orgânicos (sem anúncios)</p>
    </div>

    <div class="kpis">
      <div class="kpi wide">
        <div>
          <p class="lbl">Novos seguidores nos últimos ${days} dias</p>
          <p class="val" style="${res.followerGain != null && res.followerGain > 0 ? "color:#4cd49a" : ""}">${res.followerGain != null ? esc(fmtSigned(res.followerGain)) : "—"}</p>
          <p class="s">Novas pessoas que passaram a seguir o perfil (total atual: ${fmt(res.account.followers)})</p>
        </div>
      </div>
      <div class="kpi"><p class="lbl">Curtidas (${days} dias)</p><p class="val">${fmt(stats.likes)}</p><p class="s">${stats.n ? `Média de ${fmt(Math.round(stats.likes / stats.n))} curtidas por post` : "Sem posts no período"}</p></div>
      <div class="kpi"><p class="lbl">Comentários (${days} dias)</p><p class="val">${fmt(stats.comments)}</p><p class="s">${stats.n ? `Média de ${fmt(Math.round(stats.comments / stats.n))} comentários por post` : "Sem posts no período"}</p></div>
      <div class="kpi wide" style="display:block">
        <p class="lbl">Média de interações por post (${days} dias)</p>
        <p class="val">${fmt(stats.avgInt)}</p>
        <p class="s">Soma média de curtidas, comentários, salvamentos e compartilhamentos em cada post${stats.rate ? ` (equivale a ${stats.rate}% do total de seguidores)` : ""}.</p>
      </div>
      ${res.hasInsights ? `
      <div class="kpi wide" style="display:block">
        <p class="lbl">Pessoas alcançadas (${days} dias)</p>
        <p class="val">${fmt(stats.reach)}</p>
        <p class="s">Contas únicas que viram seus posts no período · ${fmt(stats.saved)} salvamentos · ${fmt(stats.shares)} compartilhamentos</p>
      </div>` : `
      <div class="kpi wide" style="display:block">
        <p class="lbl">Publicações no período (${days} dias)</p>
        <p class="val">${fmt(stats.n)}</p>
        <p class="s">Total de conteúdos publicados nos últimos ${days} dias</p>
      </div>`}
    </div>

    <div class="card">
      <h2>Desempenho por tipo de conteúdo</h2>
      <p class="s" style="margin:-6px 0 12px;font-size:11px;color:#9b948b">Média de interações (curtidas + comentários + salvamentos + compartilhamentos) por post.</p>
      <div class="bars">
        ${stats.byKind.map((x) => `
          <div>
            <div class="bar-top"><span><b>${esc(x.k)}</b> (${x.count} ${x.count === 1 ? "post" : "posts"})</span><span class="num">${x.count ? `<b>${fmt(x.avg)}</b> interações/post` : "Sem posts"}</span></div>
            <div class="track"><div class="fill" style="width:${x.count ? (x.avg / maxKind) * 100 : 0}%"></div></div>
          </div>
        `).join("")}
      </div>
    </div>

    <h2 class="sec-title">Resultados por publicação (${posts.length})</h2>
    <div class="posts">
      ${posts.length ? postCards : `<div class="card"><p class="sub" style="margin:0">Nenhuma publicação encontrada nos últimos ${days} dias.</p></div>`}
    </div>

    <div class="card" style="font-size:11px;line-height:1.5;color:#9b948b">
      <h2 style="margin-bottom:8px">Como ler este relatório</h2>
      <p style="margin:0 0 4px"><b style="color:#f2ede6">Alcance:</b> quantas pessoas diferentes viram a publicação pelo menos uma vez.</p>
      <p style="margin:0 0 4px"><b style="color:#f2ede6">Visualizações:</b> quantas vezes o conteúdo apareceu ou foi reproduzido no total (inclui repetições).</p>
      <p style="margin:0"><b style="color:#f2ede6">Interações:</b> soma de curtidas, comentários, salvamentos e compartilhamentos.</p>
    </div>

    <div class="foot">
      <span>${esc(agency?.name || "AprovaPost")}</span>
      <span>Meta Graph API</span>
    </div>
  </div>
  <script>window.addEventListener("load", () => setTimeout(() => window.print(), 450));</script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  if (loading && !res) return <div className="card mt-6 p-8 text-sm text-mute">Carregando engajamento do Instagram…</div>;
  if (res && !res.configured) {
    return (
      <div className="card mt-6 p-6 text-sm text-mute">
        Instagram ainda não configurado neste ambiente.
      </div>
    );
  }
  if (res?.error) {
    return (
      <div className="card mt-6 p-6">
        <p className="font-bold">Não consegui ler os engajamentos</p>
        <p className="mt-2 text-sm text-warn">{res.error}</p>
      </div>
    );
  }

  const followersTotal = fmt(res?.account?.followers ?? 0);
  const followerValue = res?.followerGain != null ? fmtSigned(res.followerGain) : "—";
  const followerSub = res?.followerGain != null
    ? `${followersTotal} seguidores no total`
    : `${followersTotal} no total · requer 100+ seg. e insights`;

  return (
    <div className="mt-6 space-y-6">
      {/* Barra de período + exportar PDF */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {([7, 30] as const).map((d) => (
            <button key={d} className={`btn min-h-9 px-3 text-xs ${days === d ? "border-accent text-accent" : ""}`} onClick={() => setDays(d)}>
              Últimos {d} dias
            </button>
          ))}
          {loading && <span className="ml-2 text-xs text-mute">Atualizando…</span>}
        </div>
        <button className="btn-pri min-h-9 px-4 text-xs" onClick={exportPdf} disabled={!res?.account || loading}>
          Exportar relatório (PDF)
        </button>
      </div>

      {/* KPIs do período */}
      <div className="card grid grid-cols-2 overflow-hidden lg:grid-cols-5 [&>*]:border-line [&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0 [&>*:nth-child(-n+4)]:border-b lg:[&>*:nth-child(-n+4)]:border-b-0">
        <Box
          label={`Novos seguidores (${days}d)`}
          value={followerValue}
          sub={followerSub}
          tone={res?.followerGain != null && res.followerGain > 0 ? "ok" : res?.followerGain != null && res.followerGain < 0 ? "bad" : undefined}
        />
        <Box label={`Curtidas (${days}d)`} value={fmt(stats.likes)} sub={stats.n ? `média ${fmt(Math.round(stats.likes / stats.n))} por post` : "sem posts no período"} />
        <Box label={`Comentários (${days}d)`} value={fmt(stats.comments)} sub={stats.n ? `média ${fmt(Math.round(stats.comments / stats.n))} por post` : "sem posts no período"} />
        <Box label={`Interações / post (${days}d)`} value={fmt(stats.avgInt)} sub={stats.rate ? `taxa de engajamento: ${stats.rate}% dos seguidores` : "curtidas, coment., salvos e envios"} />
        <Box
          label={`Alcance (${days}d)`}
          value={res?.hasInsights ? fmt(stats.reach) : "—"}
          sub={res?.hasInsights ? `${fmt(stats.saved)} salvamentos · ${fmt(stats.shares)} compartilhamentos` : "precisa de instagram_manage_insights"}
        />
      </div>
      <p className="-mt-3 text-xs text-mute">Resultados orgânicos. Em post turbinado, a parte paga (anúncio) não vem pela API do Instagram: o painel do Instagram mostra os números somados.</p>

      {/* Por formato + lista */}
      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="card h-fit p-5">
          <h2 className="text-[17px] font-extrabold tracking-tight">Por formato</h2>
          <p className="mt-1 text-xs text-mute">Média de interações em {stats.n} {stats.n === 1 ? "post" : "posts"} ({days} dias).</p>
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
          {!res?.hasInsights && (
            <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-mute">
              Curtidas, comentários e seguidores já vêm com <code className="text-ink">instagram_basic</code>. Para saldo diário de seguidores, alcance e salvamentos, gere o token marcando também <code className="text-ink">instagram_manage_insights</code>.
            </p>
          )}
        </section>

        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[17px] font-extrabold tracking-tight">Posts nos últimos {days} dias ({posts.length})</h2>
            <div className="flex gap-1">
              <button className={`btn min-h-8 px-3 text-xs ${sort === "recent" ? "border-accent text-accent" : ""}`} onClick={() => setSort("recent")}>Mais recentes</button>
              <button className={`btn min-h-8 px-3 text-xs ${sort === "top" ? "border-accent text-accent" : ""}`} onClick={() => setSort("top")}>Maior engajamento</button>
            </div>
          </div>

          {posts.length === 0 ? (
            <p className="card mt-3 p-6 text-sm text-mute">Nenhum post publicado nos últimos {days} dias.</p>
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
                    <span><b className="block text-sm text-ink">{fmt(p.comments)}</b><span className="text-mute">comentários</span></span>
                    {res?.hasInsights && p.reach != null && <span><b className="block text-sm text-ink">{fmt(p.reach)}</b><span className="text-mute">alcance</span></span>}
                    {res?.hasInsights && p.views != null && <span><b className="block text-sm text-ink">{fmt(p.views)}</b><span className="text-mute">visualizações</span></span>}
                    {res?.hasInsights && p.saved != null && <span><b className="block text-sm text-ink">{fmt(p.saved)}</b><span className="text-mute">salvamentos</span></span>}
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

function Box({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "ok" | "bad" }) {
  const c = tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : "text-ink";
  return (
    <div className="px-4 py-4">
      <p className="text-xs font-semibold text-mute">{label}</p>
      <p className={`title-wide num mt-1 text-[28px] ${c}`}>{value}</p>
      <p className="mt-1 truncate text-xs text-mute">{sub}</p>
    </div>
  );
}
