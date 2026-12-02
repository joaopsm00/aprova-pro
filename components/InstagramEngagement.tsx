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
  const [days, setDays] = useState<7 | 30 | 90>(30);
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
    const gainText = res.followerGain != null
      ? `${fmtSigned(res.followerGain)} nos últimos ${res.followerWindowDays || Math.min(days, 29)} dias`
      : `total atual · ${fmt(res.account.mediaCount)} posts`;

    const rows = posts.map((p) => {
      const cap = (p.caption || "(sem legenda)").replace(/\s+/g, " ").slice(0, 95);
      return `<tr>
        <td class="num">${esc(fmtDate(p.timestamp, true))}</td>
        <td><b>${esc(kindOf(p))}</b></td>
        <td class="cap">${esc(cap)}${(p.caption || "").length > 95 ? "…" : ""}</td>
        <td class="num r">${fmt(p.likes)}</td>
        <td class="num r">${fmt(p.comments)}</td>
        ${res.hasInsights ? `<td class="num r">${p.reach != null ? fmt(p.reach) : "—"}</td><td class="num r">${p.views != null ? fmt(p.views) : "—"}</td><td class="num r">${p.saved != null ? fmt(p.saved) : "—"}</td><td class="num r">${p.shares != null ? fmt(p.shares) : "—"}</td>` : ""}
      </tr>`;
    }).join("");

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Relatório de Desempenho · ${esc(clientName)} (${days}d)</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..900&display=swap" rel="stylesheet" />
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body { margin: 0; padding: 0; background: #0f0d0c; color: #f2ede6; font-family: Archivo, system-ui, sans-serif; }
  .wrap { max-width: 960px; margin: 0 auto; padding: 28px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 15px; }
  .brand img { height: 32px; width: auto; }
  .meta { font-size: 12px; color: #9b948b; text-align: right; }
  .btn-print { background: #ff7a00; color: #120c06; border: 0; border-radius: 10px; padding: 9px 16px; font-weight: 700; font-size: 13px; cursor: pointer; }
  .hero { position: relative; padding: 24px 28px; background: #161412; border: 1px solid #2b2723; border-radius: 16px; overflow: hidden; }
  .hero::before, .hero::after { content: ""; position: absolute; inset: 10px; pointer-events: none;
    background: linear-gradient(#ff7a00 0 0) top left/22px 2px, linear-gradient(#ff7a00 0 0) top left/2px 22px,
                linear-gradient(#ff7a00 0 0) top right/22px 2px, linear-gradient(#ff7a00 0 0) top right/2px 22px; background-repeat: no-repeat; }
  .hero::after { background: linear-gradient(#ff7a00 0 0) bottom left/22px 2px, linear-gradient(#ff7a00 0 0) bottom left/2px 22px,
                linear-gradient(#ff7a00 0 0) bottom right/22px 2px, linear-gradient(#ff7a00 0 0) bottom right/2px 22px; background-repeat: no-repeat; }
  .eyebrow { color: #ff7a00; font-size: 12px; font-weight: 700; margin: 0; }
  h1 { margin: 6px 0 0; font-size: 34px; font-weight: 800; font-stretch: 118%; letter-spacing: -0.025em; line-height: 1.05; }
  .sub { margin: 8px 0 0; font-size: 14px; color: #9b948b; }
  .kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin-top: 18px; background: #161412; border: 1px solid #2b2723; border-radius: 14px; overflow: hidden; }
  .kpi { padding: 14px 16px; border-right: 1px solid #2b2723; }
  .kpi:last-child { border-right: 0; }
  .kpi .lbl { font-size: 11px; font-weight: 600; color: #9b948b; margin: 0; }
  .kpi .val { font-size: 24px; font-weight: 800; font-stretch: 115%; margin: 4px 0 0; font-variant-numeric: tabular-nums; }
  .kpi .s { font-size: 11px; color: #9b948b; margin: 4px 0 0; }
  .card { margin-top: 18px; background: #161412; border: 1px solid #2b2723; border-radius: 14px; padding: 18px 20px; }
  h2 { margin: 0 0 12px; font-size: 15px; font-weight: 800; }
  .bars { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
  .bar-top { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px; }
  .track { height: 7px; border-radius: 999px; background: #2b2723; overflow: hidden; }
  .fill { height: 100%; background: #ff7a00; border-radius: 999px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; color: #9b948b; font-weight: 600; padding: 8px 8px; border-bottom: 1px solid #2b2723; }
  td { padding: 9px 8px; border-bottom: 1px solid #2b2723; vertical-align: top; }
  tr:last-child td { border-bottom: 0; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .r { text-align: right; }
  .cap { color: #d6cfc7; max-width: 340px; }
  .foot { margin-top: 18px; font-size: 11px; color: #9b948b; display: flex; justify-content: space-between; }
  @media print { .no-print { display: none !important; } .wrap { padding: 0; } }
</style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div class="brand">
        ${agency?.logo_url ? `<img src="${esc(agency.logo_url)}" alt="${esc(agency.name || "AprovaPost")}" />` : `<span>${esc(agency?.name || "AprovaPost")}</span>`}
      </div>
      <div class="meta">
        <div>Relatório de desempenho · últimos ${days} dias</div>
        <div>Gerado em ${esc(today)}</div>
      </div>
      <button class="btn-print no-print" onclick="window.print()">Salvar PDF</button>
    </div>

    <div class="hero">
      <p class="eyebrow">Resumo do Instagram</p>
      <h1>${esc(clientName)}</h1>
      <p class="sub">@${esc(res.account.username)} · ${stats.n} ${stats.n === 1 ? "publicação" : "publicações"} nos últimos ${days} dias</p>
    </div>

    <div class="kpis">
      <div class="kpi"><p class="lbl">Seguidores</p><p class="val">${fmt(res.account.followers)}</p><p class="s">${esc(gainText)}</p></div>
      <div class="kpi"><p class="lbl">Curtidas</p><p class="val">${fmt(stats.likes)}</p><p class="s">média ${stats.n ? fmt(Math.round(stats.likes / stats.n)) : "—"} / post</p></div>
      <div class="kpi"><p class="lbl">Comentários</p><p class="val">${fmt(stats.comments)}</p><p class="s">média ${stats.n ? fmt(Math.round(stats.comments / stats.n)) : "—"} / post</p></div>
      <div class="kpi"><p class="lbl">Média por post</p><p class="val">${fmt(stats.avgInt)}</p><p class="s">${stats.rate ? `${stats.rate}% dos seguidores` : "interações / post"}</p></div>
      <div class="kpi"><p class="lbl">${res.hasInsights ? "Alcance acumulado" : "Posts no período"}</p><p class="val">${res.hasInsights ? fmt(stats.reach) : fmt(stats.n)}</p><p class="s">${res.hasInsights ? `${fmt(stats.saved)} salvos · ${fmt(stats.shares)} envios` : "curtidas + comentários"}</p></div>
    </div>

    <div class="card">
      <h2>Desempenho médio por formato</h2>
      <div class="bars">
        ${stats.byKind.map((x) => `
          <div>
            <div class="bar-top"><span><b>${esc(x.k)}</b> (${x.count})</span><span class="num"><b>${x.count ? fmt(x.avg) : "—"}</b> int./post</span></div>
            <div class="track"><div class="fill" style="width:${x.count ? (x.avg / maxKind) * 100 : 0}%"></div></div>
          </div>
        `).join("")}
      </div>
    </div>

    <div class="card">
      <h2>Publicações no período (${posts.length})</h2>
      ${posts.length ? `
        <table>
          <thead><tr><th>Data</th><th>Formato</th><th>Conteúdo</th><th class="r">Curtidas</th><th class="r">Coment.</th>${res.hasInsights ? '<th class="r">Alcance</th><th class="r">Views</th><th class="r">Salvos</th><th class="r">Envios</th>' : ""}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      ` : `<p style="color:#9b948b;font-size:13px;margin:0">Nenhuma publicação encontrada nos últimos ${days} dias.</p>`}
    </div>

    <div class="foot">
      <span>${esc(agency?.name || "AprovaPost")}</span>
      <span>Dados oficiais via Meta Graph API</span>
    </div>
  </div>
  <script>window.addEventListener("load", () => setTimeout(() => window.print(), 350));</script>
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

  const gainLabel = res?.followerGain != null
    ? `${fmtSigned(res.followerGain)} nos últimos ${res.followerWindowDays || Math.min(days, 29)} dias`
    : `@${res?.account?.username} · ${fmt(res?.account?.mediaCount ?? 0)} posts`;

  return (
    <div className="mt-6 space-y-6">
      {/* Barra de período + exportar PDF */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {([7, 30, 90] as const).map((d) => (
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

      {/* KPIs */}
      <div className="card grid grid-cols-2 overflow-hidden lg:grid-cols-5 [&>*]:border-line [&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0 [&>*:nth-child(-n+4)]:border-b lg:[&>*:nth-child(-n+4)]:border-b-0">
        <Box label="Seguidores" value={fmt(res?.account?.followers ?? 0)} sub={gainLabel} />
        <Box label={`Curtidas (${days}d)`} value={fmt(stats.likes)} sub={stats.n ? `média ${fmt(Math.round(stats.likes / stats.n))} / post` : "sem posts no período"} />
        <Box label={`Comentários (${days}d)`} value={fmt(stats.comments)} sub={stats.n ? `média ${fmt(Math.round(stats.comments / stats.n))} / post` : "sem posts no período"} />
        <Box label="Média por post" value={fmt(stats.avgInt)} sub={stats.rate ? `${stats.rate}% dos seguidores` : "interações por post"} />
        <Box
          label={res?.hasInsights ? "Alcance no período" : "Alcance e novos seguidores"}
          value={res?.hasInsights ? fmt(stats.reach) : "—"}
          sub={res?.hasInsights ? `${fmt(stats.saved)} salvos · ${fmt(stats.shares)} envios` : "precisa de instagram_manage_insights"}
        />
      </div>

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
                    <span><b className="block text-sm text-ink">{fmt(p.comments)}</b><span className="text-mute">coment.</span></span>
                    {res?.hasInsights && p.reach != null && <span><b className="block text-sm text-ink">{fmt(p.reach)}</b><span className="text-mute">alcance</span></span>}
                    {res?.hasInsights && p.views != null && <span><b className="block text-sm text-ink">{fmt(p.views)}</b><span className="text-mute">views</span></span>}
                    {res?.hasInsights && p.saved != null && <span><b className="block text-sm text-ink">{fmt(p.saved)}</b><span className="text-mute">salvos</span></span>}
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
