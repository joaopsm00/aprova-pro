"use client";
import { toTrash } from "@/lib/templates";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import Shell from "@/components/Shell";
import DeleteButton from "@/components/Confirm";
import InstagramCard from "@/components/InstagramCard";
import InstagramEngagement from "@/components/InstagramEngagement";
import ConnectInstagram, { checkConnection } from "@/components/ConnectInstagram";
import Avatar from "@/components/Avatar";
import ProfileSimulator from "@/components/ProfileSimulator";
import type { ProfileSim } from "@/lib/simulador";
import { supabase, type Client, type Delivery, type Post } from "@/lib/supabase";
import { MONTHS, addDays, dayKey, fmtDate, fmtTime, mondayOf, nextMonthTitle, relDays } from "@/lib/dates";
import { KIND_LABEL, coverOf, thumb } from "@/lib/drive";

const STATUS: Record<Delivery["status"], { t: string; c: string }> = {
  rascunho: { t: "Rascunho", c: "bg-ink/5 text-ink" },
  enviado: { t: "Aguardando aprovação", c: "bg-warn/10 text-warn" },
  aprovado: { t: "Aprovado", c: "bg-ok/10 text-ok" },
};

const adjusted = (p: Post) => p.approval === "ajuste";
const missing = (p: Post) => (p.kind === "reels" ? (!p.video_id ? "sem vídeo" : !p.cover_id ? "sem capa" : "") : !p.media?.length ? "sem arte" : "");

function ClientPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [c, setC] = useState<Client | null>(null);
  const [dels, setDels] = useState<Delivery[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const [menu, setMenu] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [igConnected, setIgConnected] = useState<boolean | null>(null);
  const [notes, setNotes] = useState("");
  const [notesSaved, setNotesSaved] = useState(true);
  const [month, setMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [copied, setCopied] = useState("");
  const [tab, setTab] = useState<"geral" | "simulador" | "engajamento">("geral");

  const refreshConnection = async () => {
    const r = await checkConnection(id);
    setIgConnected(r.status === "connected");
  };

  useEffect(() => {
    (async () => {
      const [a, b, p, conn] = await Promise.all([
        supabase.from("clients").select("*").eq("id", id).single(),
        supabase.from("deliveries").select("*").eq("client_id", id).order("created_at", { ascending: false }),
        supabase.from("posts").select("*").eq("client_id", id).order("scheduled_at", { ascending: true, nullsFirst: false }).limit(1000),
        checkConnection(id),
      ]);
      setC(a.data as Client); setNotes((a.data as Client)?.notes || "");
      setDels((b.data as Delivery[]) || []); setPosts((p.data as Post[]) || []);
      setIgConnected(conn.status === "connected");
    })();
  }, [id]);

  const novo = async () => {
    setBusy(true);
    const last = dels[0];
    const { data, error } = await supabase.from("deliveries")
      .insert({ client_id: id, title: nextMonthTitle(), reminders: last?.reminders ?? null })
      .select("id").single();
    setBusy(false);
    if (!error && data) router.push(`/entregas/${data.id}`);
  };
  const saveNotes = async () => {
    await supabase.from("clients").update({ notes: notes || null }).eq("id", id);
    setNotesSaved(true);
  };
  // Simulador de Perfil: cabeçalho e ordem visual ficam no cliente; nunca mexe em datas dos posts.
  const saveSim = async (sim: ProfileSim) => {
    const { data, error } = await supabase.from("clients").update({ profile_sim: sim }).eq("id", id).select("*").single();
    if (error) return /profile_sim/.test(error.message) ? "Falta aplicar a atualização do banco do Simulador de Perfil." : "Não deu para salvar. Tente de novo.";
    setC(data as Client);
    return null;
  };
  const markPosted = async (pid: string, v: boolean) => {
    setPosts((ps) => ps.map((p) => (p.id === pid ? { ...p, posted: v } : p)));
    await supabase.from("posts").update({ posted: v }).eq("id", pid);
  };
  const copyLink = async (d: Delivery) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/p/${d.public_token}`); setCopied(d.id); setTimeout(() => setCopied(""), 2000); } catch {}
  };

  const statusOf = useMemo(() => Object.fromEntries(dels.map((d) => [d.id, d.status])), [dels]);
  const live = posts.filter((p) => p.scheduled_at && (statusOf[p.delivery_id] !== "rascunho" || p.posted));
  const now = Date.now();
  const past = live.filter((p) => new Date(p.scheduled_at!).getTime() <= now);
  const future = live.filter((p) => new Date(p.scheduled_at!).getTime() > now);
  const last = past[past.length - 1];
  const next = future[0];

  // números dos últimos 30 dias
  const d30 = past.filter((p) => now - new Date(p.scheduled_at!).getTime() <= 30 * 86400000);
  const mix = (["reels", "carrossel", "estatico"] as const).map((k) => ({ k, n: d30.filter((p) => p.kind === k).length }));
  const postedRate = past.length ? Math.round((past.filter((p) => p.posted).length / past.length) * 100) : null;
  const gaps = (() => { // maior intervalo sem post nos últimos 30 dias
    const ts = d30.map((p) => new Date(p.scheduled_at!).getTime()).sort();
    let g = 0; for (let i = 1; i < ts.length; i++) g = Math.max(g, (ts[i] - ts[i - 1]) / 86400000);
    return Math.round(g);
  })();

  // pendências: posts sem arquivo ou sem data em entregas não arquivadas
  const pend = posts.filter((p) => (missing(p) || !p.scheduled_at || adjusted(p)) && (!p.scheduled_at || new Date(p.scheduled_at).getTime() > now - 86400000));
  const late = past.filter((p) => !p.posted && now - new Date(p.scheduled_at!).getTime() < 7 * 86400000);

  if (!c) return <p className="text-mute">Carregando…</p>;
  const handle = c.handle?.replace(/^@/, "");

  return (
    <>
      <Link href="/" className="text-sm font-semibold text-mute hover:text-ink">← Painel</Link>

      {/* Cabeçalho */}
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <Avatar name={c.name} color={c.color} url={c.avatar_url} className="size-16 text-2xl" />
        <div className="min-w-0 flex-1">
          <h1 className="title-wide text-[clamp(30px,4.4vw,44px)]">{c.name}</h1>
          <p className="flex flex-wrap gap-x-3 text-sm text-mute">
            {handle ? <a className="font-semibold text-ink hover:underline" href={`https://instagram.com/${handle}`} target="_blank" rel="noopener">@{handle} ↗</a> : <span>sem @</span>}
            <span>{dels.length} entrega{dels.length === 1 ? "" : "s"}</span>
            <button className="font-semibold text-ink hover:underline" onClick={() => setEdit(true)}>Editar cliente</button>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={`btn ${igConnected ? "border-ok/40 text-ok hover:border-ok" : ""}`}
            onClick={() => setConnecting(true)}
          >
            {igConnected ? "✓ Instagram conectado" : "Conectar Instagram"}
          </button>
          <button className="btn-pri" onClick={novo} disabled={busy}>+ Nova entrega</button>
          <div className="relative">
            <button type="button" className="btn px-3" aria-label="Mais opções" aria-expanded={menu} onClick={() => setMenu(!menu)}>•••</button>
            {menu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
                <div className="card absolute right-0 z-30 mt-1 grid w-48 p-1 shadow-lg">
                  <button type="button" className="rounded-md px-3 py-2 text-left text-sm font-semibold hover:bg-paper" onClick={() => { setMenu(false); setEdit(true); }}>
                    Editar cliente
                  </button>
                  <DeleteButton
                    label="Apagar cliente"
                    className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-semibold text-bad hover:bg-bad/10"
                    title={`Apagar ${c.name}?`}
                    detail="O cliente vai para a lixeira com as entregas, posts e demandas dele, e os links enviados param de abrir. Dá para restaurar por 30 dias. O Drive não é tocado."
                    onConfirm={async () => { await toTrash("client", c.id); router.replace("/"); }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Abas */}
      <div className="mt-6 flex h-11 gap-6 overflow-x-auto whitespace-nowrap border-b border-line [scrollbar-width:none]">
        {([["geral", "Visão geral"], ["simulador", "Simulador de Perfil"], ["engajamento", "Engajamento"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
            className={`relative flex h-full items-center text-sm font-semibold transition-colors ${tab === k ? "text-ink" : "text-mute hover:text-ink"}`}>
            {l}
            {tab === k && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-accent" />}
          </button>
        ))}
      </div>

      {tab === "engajamento" ? (
        <InstagramEngagement clientId={c.id} clientName={c.name} />
      ) : tab === "simulador" ? (
        <ProfileSimulator client={c} posts={posts} deliveries={dels} onSave={saveSim} />
      ) : (
        <>
          {/* Números */}
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Último post" value={last ? fmtDate(last.scheduled_at) : "—"} sub={last ? `${relDays(last.scheduled_at)} · ${KIND_LABEL[last.kind]}` : "nada publicado ainda"} />
        <Stat label="Próximo post" value={next ? fmtDate(next.scheduled_at) : "—"} sub={next ? `${fmtTime(next.scheduled_at!)} · ${KIND_LABEL[next.kind]}` : "nada agendado"} tone={next ? undefined : "bad"} />
        <Stat label="Planejado até" value={future.length ? fmtDate(future[future.length - 1].scheduled_at) : "—"} sub={`${future.length} post${future.length === 1 ? "" : "s"} pela frente`} />
        <Stat label="Últimos 30 dias" value={String(d30.length)} sub={gaps > 4 ? `maior intervalo: ${gaps} dias` : "posts publicados"} tone={gaps > 6 ? "warn" : undefined} />
        <Stat label="Marcados como postados" value={postedRate == null ? "—" : `${postedRate}%`} sub={late.length ? `${late.length} atrasado${late.length > 1 ? "s" : ""} sem marcar` : "dos posts que já passaram"} tone={late.length ? "bad" : undefined} />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {/* Calendário */}
          <section className="card p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{MONTHS[month.m]} {month.y}</h2>
              <div className="flex gap-1">
                <button className="btn px-3" aria-label="Mês anterior" onClick={() => setMonth(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }))}>←</button>
                <button className="btn" onClick={() => { const d = new Date(); setMonth({ y: d.getFullYear(), m: d.getMonth() }); }}>Hoje</button>
                <button className="btn px-3" aria-label="Próximo mês" onClick={() => setMonth(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }))}>→</button>
              </div>
            </div>
            <MonthGrid y={month.y} m={month.m} posts={posts.filter((p) => p.scheduled_at)} statusOf={statusOf} />
            <p className="mt-2 text-xs text-mute">Contorno tracejado = rascunho (cliente ainda não viu). ✓ = postado.</p>
          </section>

          {/* Entregas */}
          <section className="mt-8">
            <h2 className="text-lg font-bold">Entregas</h2>
            {dels.length === 0 && <p className="mt-2 text-mute">Nenhuma entrega ainda. Clique em Nova entrega e cole os links das pastas do Drive.</p>}
            <div className="mt-3 grid gap-2">
              {dels.map((d) => {
                const ps = posts.filter((p) => p.delivery_id === d.id);
                const dated = ps.filter((p) => p.scheduled_at);
                const done = ps.filter((p) => p.posted).length;
                const miss = ps.filter((p) => missing(p)).length;
                const range = dated.length ? `${fmtDate(dated[0].scheduled_at)} a ${fmtDate(dated[dated.length - 1].scheduled_at)}` : "sem datas";
                return (
                  <div key={d.id} className="card p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <Link href={`/entregas/${d.id}`} className="min-w-0 flex-1 hover:underline">
                        <span className="block font-bold">{d.title}</span>
                        <span className="block text-sm text-mute">{ps.length} posts · {range}{d.sent_at ? ` · enviada ${fmtDate(d.sent_at)}` : ""}</span>
                      </Link>
                      <span className={`chip ${STATUS[d.status].c}`}>{STATUS[d.status].t}</span>
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" title={`${done} de ${ps.length} postados`}>
                        <div className="h-full rounded-full bg-ok" style={{ width: `${ps.length ? (done / ps.length) * 100 : 0}%` }} />
                      </div>
                      <span className="text-xs font-semibold text-mute">{done}/{ps.length} postados</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
                      <Link className="text-ink hover:underline" href={`/entregas/${d.id}`}>Abrir</Link>
                      <a className="text-ink hover:underline" href={`/p/${d.public_token}`} target="_blank" rel="noopener">Ver como o cliente ↗</a>
                      {d.status !== "rascunho" && <button className="text-ink hover:underline" onClick={() => copyLink(d)}>{copied === d.id ? "Link copiado ✓" : "Copiar link"}</button>}
                      {miss > 0 && <span className="text-warn">{miss} sem arquivo</span>}
                      {ps.length - dated.length > 0 && <span className="text-warn">{ps.length - dated.length} sem data</span>}
                      <DeleteButton className="ml-auto inline-flex items-center gap-1 text-bad hover:underline" title={`Apagar a entrega ${d.title}?`}
                        detail="A entrega vai para a lixeira com os posts e demandas dela, e o link do cliente para de abrir. Dá para restaurar por 30 dias."
                        onConfirm={async () => { await toTrash("delivery", d.id); setDels((x) => x.filter((y) => y.id !== d.id)); setPosts((x) => x.filter((p) => p.delivery_id !== d.id)); }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Coluna lateral */}
        <aside className="grid content-start gap-6">
          <section className="card p-4">
            <h2 className="font-bold">Pendências {pend.length + late.length > 0 && <span className="ml-1 rounded-full bg-bad px-2 py-0.5 text-xs text-white">{pend.length + late.length}</span>}</h2>
            {pend.length + late.length === 0 ? <p className="mt-2 text-sm font-semibold text-ok">Nada pendente ✓</p> : (
              <ul className="mt-2 grid gap-2">
                {late.map((p) => (
                  <li key={"l" + p.id} className="flex items-center gap-2 text-sm">
                    <span className="size-2 shrink-0 rounded-full bg-bad" />
                    <Link href={`/entregas/${p.delivery_id}`} className="min-w-0 flex-1 truncate hover:underline">{KIND_LABEL[p.kind]} {p.number} · {fmtDate(p.scheduled_at, true)}</Link>
                    <button className="shrink-0 rounded-md border border-line px-2 py-0.5 text-xs font-semibold hover:border-ink" onClick={() => markPosted(p.id, true)}>Postado ✓</button>
                  </li>
                ))}
                {pend.map((p) => (
                  <li key={"p" + p.id} className="flex items-center gap-2 text-sm">
                    <span className="size-2 shrink-0 rounded-full bg-warn" />
                    <Link href={`/entregas/${p.delivery_id}`} className="min-w-0 flex-1 truncate hover:underline">
                      {KIND_LABEL[p.kind]} {p.number}{p.title ? ` · ${p.title}` : ""}
                    </Link>
                    <span className="shrink-0 text-xs text-warn">{[adjusted(p) ? "ajuste pedido" : "", missing(p), !p.scheduled_at ? "sem data" : ""].filter(Boolean).join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <InstagramCard clientId={c.id} handle={c.handle} />

          <section className="card p-4">
            <h2 className="font-bold">Formatos · últimos 30 dias</h2>
            <div className="mt-3 grid gap-2">
              {mix.map(({ k, n }) => (
                <div key={k} className="grid grid-cols-[84px_minmax(0,1fr)_24px] items-center gap-2 text-sm">
                  <span className="text-mute">{KIND_LABEL[k]}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full" style={{ width: `${d30.length ? (n / d30.length) * 100 : 0}%`, background: c.color }} /></span>
                  <span className="text-right font-semibold">{n}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card p-4">
            <h2 className="font-bold">Últimos posts</h2>
            {past.length === 0 ? <p className="mt-2 text-sm text-mute">Aparece aqui o que já saiu, a partir das entregas enviadas.</p> : (
              <div className="mt-3 grid grid-cols-3 gap-1">
                {[...past].reverse().slice(0, 9).map((p) => {
                  const cv = coverOf(p);
                  return (
                    <Link key={p.id} href={`/entregas/${p.delivery_id}`} title={`${KIND_LABEL[p.kind]} ${p.title || ""} · ${fmtDate(p.scheduled_at, true)}`} className="relative aspect-[3/4] overflow-hidden rounded bg-line">
                      {cv && <img src={thumb(cv, 240)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-4 text-[10px] font-semibold text-white">{fmtDate(p.scheduled_at)}{p.posted ? " ✓" : ""}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="card p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">Observações internas</h2>
              {!notesSaved && <button className="text-xs font-semibold text-ink underline" onClick={saveNotes}>Salvar</button>}
            </div>
            <textarea aria-label="Observações internas" className="field mt-2 min-h-28 text-sm" placeholder="Tom de voz, quem aprova, horários preferidos, o que evitar…"
              value={notes} onChange={(e) => { setNotes(e.target.value); setNotesSaved(false); }} onBlur={saveNotes} />
            <p className="mt-1 text-xs text-mute">{notesSaved ? "Salvo" : "Alterações não salvas"} · só a equipe vê</p>
          </section>
        </aside>
      </div>
        </>
      )}
      {edit && <EditClient c={c} onClose={() => setEdit(false)} onSaved={(n) => { setC(n); setNotes(n.notes || ""); refreshConnection(); }} onDeleted={() => router.replace("/")} />}
      {connecting && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4" onClick={() => { setConnecting(false); refreshConnection(); }}>
          <div className="card w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
            <ConnectInstagram clientId={c.id} handle={c.handle || ""} onClose={() => { setConnecting(false); refreshConnection(); }} />
          </div>
        </div>
      )}
    </>
  );
}

function MonthGrid({ y, m, posts, statusOf }: { y: number; m: number; posts: Post[]; statusOf: Record<string, string> }) {
  const first = `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const start = mondayOf(first);
  const byDay: Record<string, Post[]> = {};
  posts.forEach((p) => { (byDay[dayKey(p.scheduled_at!)] ||= []).push(p); });
  const today = dayKey(new Date().toISOString());
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = cells[35].slice(0, 7) === first.slice(0, 7) ? 6 : cells[28].slice(0, 7) === first.slice(0, 7) ? 5 : 4;
  return (
    <div className="mt-3 overflow-x-auto">
      <div className="grid min-w-[560px] grid-cols-7 gap-1">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((w) => <div key={w} className="px-1 text-xs font-semibold text-mute">{w}</div>)}
        {cells.slice(0, weeks * 7).map((k) => {
          const out = k.slice(5, 7) !== first.slice(5, 7);
          const ps = byDay[k] || [];
          return (
            <div key={k} className={`min-h-[92px] rounded-md p-1 ${out ? "bg-paper/50" : "bg-paper"} ${k === today ? "ring-2 ring-ink" : ""}`}>
              <div className={`text-[11px] font-semibold ${out ? "text-mute/50" : "text-mute"}`}>{Number(k.slice(8))}</div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {ps.map((p) => {
                  const cv = coverOf(p);
                  const draft = statusOf[p.delivery_id] === "rascunho";
                  return (
                    <Link key={p.id} href={`/entregas/${p.delivery_id}`} title={`${KIND_LABEL[p.kind]} ${p.number}${p.title ? ` · ${p.title}` : ""} · ${fmtTime(p.scheduled_at!)}`}
                      className={`relative block h-[52px] w-[39px] overflow-hidden rounded bg-line ${draft ? "outline-2 outline-dashed outline-mute" : ""}`}>
                      {cv && <img src={thumb(cv, 120)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
                      <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[9px] font-bold leading-[13px] text-white">{fmtTime(p.scheduled_at!)}{p.posted ? " ✓" : ""}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "bad" | "warn" }) {
  const c = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ink";
  return (
    <div className="card p-4">
      <p className="text-[13px] font-semibold text-mute">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold tracking-tight ${c}`}>{value}</p>
      <p className="text-xs text-mute">{sub}</p>
    </div>
  );
}

function EditClient({ c, onClose, onSaved, onDeleted }: { c: Client; onClose: () => void; onSaved: (c: Client) => void; onDeleted: () => void }) {
  const [f, setF] = useState(c);
  const [confirm, setConfirm] = useState(false);
  const [team, setTeam] = useState<{ user_id: string; email: string; name: string | null }[]>([]);
  useEffect(() => { supabase.from("members").select("user_id,email,name").then(({ data }) => setTeam((data as typeof team) || [])); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data } = await supabase.from("clients").update({ name: f.name, handle: f.handle?.replace(/^@/, "") || null, color: f.color, archived: f.archived, plan_approval: f.plan_approval !== false, max_rounds: f.max_rounds || null }).eq("id", c.id).select("*").single();
    const t = await supabase.from("clients").update({ filmmaker_id: f.filmmaker_id || null, editor_id: f.editor_id || null, designer_id: f.designer_id || null }).eq("id", c.id).select("*").single();
    if (t.data) onSaved(t.data as Client); else if (data) onSaved(data as Client);
    onClose();
  };
  const del = async () => { await toTrash("client", c.id); onDeleted(); };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <form className="card max-h-[90dvh] w-full max-w-md overflow-y-auto p-6" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2 className="text-xl font-bold">Editar cliente</h2>
        <label className="label mt-5" htmlFor="en">Nome</label>
        <input id="en" className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <div><label className="label" htmlFor="eh">@ do Instagram</label><input id="eh" className="field" value={f.handle || ""} onChange={(e) => setF({ ...f, handle: e.target.value })} /></div>
          <div><label className="label" htmlFor="ec">Cor</label><input id="ec" type="color" className="h-[42px] w-14 rounded-lg border border-line bg-card p-1" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></div>
        </div>
        <fieldset className="mt-5">
          <legend className="label">Equipe do cliente</legend>
          <p className="-mt-1 mb-2 text-xs text-mute">As tarefas novas já nascem com eles: gravação com o videomaker, edição dos reels com o editor, artes com o designer.</p>
          <div className="grid gap-2">
            {([["filmmaker_id", "Videomaker"], ["editor_id", "Editor"], ["designer_id", "Designer"]] as const).map(([k, l]) => (
              <label key={k} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2 text-sm font-semibold">{l}
                <select className="field font-normal" value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value || null })}>
                  <option value="">Ninguém fixo</option>
                  {team.map((m) => <option key={m.user_id} value={m.user_id}>{m.name?.trim() || m.email.split("@")[0]}</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={f.plan_approval !== false} onChange={(e) => setF({ ...f, plan_approval: e.target.checked })} />
          <span>Cliente aprova o cronograma antes da produção<span className="block text-xs text-mute">Vale para as próximas entregas.</span></span></label>
        <label className="label mt-4" htmlFor="emr">Limite de rodadas de ajuste</label>
        <input id="emr" type="number" min={1} max={20} inputMode="numeric" className="field w-28" placeholder="Padrão" value={f.max_rounds ?? ""}
          onChange={(e) => setF({ ...f, max_rounds: e.target.value ? Math.min(20, Math.max(1, Number(e.target.value))) : null })} />
        <p className="mt-1 text-xs text-mute">Vazio usa o padrão da agência. Passar do limite só avisa, o pedido do cliente continua valendo.</p>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Arquivar (some do painel)</label>
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          {!confirm
            ? <button type="button" className="mr-auto text-sm font-semibold text-bad" onClick={() => setConfirm(true)}>Excluir cliente</button>
            : <button type="button" className="mr-auto text-sm font-semibold text-bad underline" onClick={del}>Confirmar: vai para a lixeira com as entregas</button>}
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn-pri">Salvar</button>
        </div>
      </form>
    </div>
  );
}

export default function Page() {
  return <Shell><ClientPage /></Shell>;
}
