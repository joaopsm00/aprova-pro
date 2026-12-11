"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Shell, { eventText } from "@/components/Shell";
import ConnectInstagram from "@/components/ConnectInstagram";
import Avatar from "@/components/Avatar";
import FirstPassCard from "@/components/FirstPassCard";
import { supabase, type Overview, type Post, type Delivery } from "@/lib/supabase";
import { WEEKDAYS, addDays, dayKey, daysFrom, ddmm, fmtDate, fmtTime, relDays, relTime, weekdayOf } from "@/lib/dates";
import { KIND_LABEL, coverOf, thumb } from "@/lib/drive";

type Row = Pick<Post, "id" | "client_id" | "delivery_id" | "kind" | "number" | "title" | "scheduled_at" | "cover_id" | "video_id" | "media" | "posted" | "approval" | "approval_note">;
type Del = Pick<Delivery, "id" | "client_id" | "status" | "title" | "sent_at">;
type Ev = { id: string; kind: string; name: string | null; detail: string | null; delivery_id: string; client_id: string; created_at: string };

// Saúde do cliente: até quando há posts planejados
function health(o: Overview) {
  const ahead = o.planned_until ? -(daysFrom(o.planned_until) ?? 0) : null;
  if (ahead == null || ahead < 0) return { tone: "bad", text: "Sem posts planejados" } as const;
  if (ahead <= 3) return { tone: "bad", text: `Conteúdo acaba em ${ahead} dia${ahead === 1 ? "" : "s"}` } as const;
  if (ahead <= 7) return { tone: "warn", text: `Planejado até ${fmtDate(o.planned_until)}` } as const;
  return { tone: "ok", text: `Planejado até ${fmtDate(o.planned_until)}` } as const;
}
const TONE = { bad: "bg-bad/10 text-bad", warn: "bg-warn/10 text-warn", ok: "bg-ok/10 text-ok" };
const RANK = { bad: 0, warn: 1, ok: 2 };

const todayKey = () => dayKey(new Date().toISOString());

function Dashboard() {
  const [rows, setRows] = useState<Overview[] | null>(null);
  const [posts, setPosts] = useState<Row[]>([]);
  const [dels, setDels] = useState<Del[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [ops, setOps] = useState<{ plans: number; doing: number; late: number; failed: number; published: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [showArch, setShowArch] = useState(false);

  const load = async () => {
    const from = new Date(Date.now() - 45 * 86400000).toISOString();
    const to = new Date(Date.now() + 21 * 86400000).toISOString();
    const [o, p, d, ev] = await Promise.all([
      supabase.from("client_overview").select("*"),
      supabase.from("posts").select("id,client_id,delivery_id,kind,number,title,scheduled_at,cover_id,video_id,media,posted,approval,approval_note")
        .gte("scheduled_at", from).lte("scheduled_at", to).order("scheduled_at"),
      supabase.from("deliveries").select("id,client_id,status,title,sent_at"),
      supabase.from("client_events").select("*").gte("created_at", new Date(Date.now() - 14 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(12),
    ]);
    setEvents((ev.data as Ev[]) || []);
    // operação: cronogramas com o cliente, demandas em andamento e atrasadas, publicações dos últimos 30 dias
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [pl, tk, cols, fl, pb] = await Promise.all([
      supabase.from("deliveries").select("id", { count: "exact", head: true }).eq("plan_status", "enviado"),
      supabase.from("tasks").select("column_id,due_at,due_has_time,completed_at").is("completed_at", null),
      supabase.from("task_columns").select("id,role"),
      supabase.from("posts").select("id", { count: "exact", head: true }).not("publish_error", "is", null).eq("posted", false),
      supabase.from("posts").select("id", { count: "exact", head: true }).gte("published_at", since),
    ]);
    const done = new Set(((cols.data as { id: string; role: string | null }[]) || []).filter((c) => c.role === "concluido").map((c) => c.id));
    const open = ((tk.data as { column_id: string; due_at: string | null; due_has_time: boolean }[]) || []).filter((t) => !done.has(t.column_id));
    const nowIso = new Date().toISOString(), todayK = todayKey();
    const late = open.filter((t) => t.due_at && (t.due_has_time ? t.due_at < nowIso : dayKey(t.due_at) < todayK)).length;
    setOps({ plans: pl.count || 0, doing: open.length, late, failed: fl.count || 0, published: pb.count || 0 });
    setRows((o.data as Overview[]) || []);
    setPosts((p.data as Row[]) || []);
    setDels((d.data as Del[]) || []);
  };
  useEffect(() => {
    load();
    // atualiza a lista quando chega um evento novo do cliente
    const ch = supabase.channel("dash-events").on("postgres_changes", { event: "INSERT", schema: "public", table: "client_events" }, (m) => setEvents((x) => [m.new as Ev, ...x].slice(0, 12))).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const delStatus = useMemo(() => Object.fromEntries(dels.map((d) => [d.id, d.status])), [dels]);
  const clientById = useMemo(() => Object.fromEntries((rows || []).map((r) => [r.id, r])), [rows]);
  const active = (rows || []).filter((r) => !r.archived);
  const activeIds = new Set(active.map((r) => r.id));

  // posts que valem: de entregas enviadas/aprovadas (ou marcados como postados)
  const live = posts.filter((p) => activeIds.has(p.client_id) && (delStatus[p.delivery_id] !== "rascunho" || p.posted));
  const today = todayKey();
  const in7 = addDays(today, 6);
  const week = live.filter((p) => { const k = dayKey(p.scheduled_at!); return k >= today && k <= in7; });

  const needing = active.filter((r) => health(r).tone === "bad").length;
  const drafts = dels.filter((d) => d.status === "rascunho" && activeIds.has(d.client_id)).length;
  const waiting = dels.filter((d) => d.status === "enviado" && activeIds.has(d.client_id)).length;

  const markPosted = async (pid: string) => {
    setPosts((ps) => ps.map((p) => (p.id === pid ? { ...p, posted: true } : p)));
    await supabase.from("posts").update({ posted: true }).eq("id", pid);
  };

  // O que pede ação agora
  type Alert = { key: string; tone: "bad" | "warn"; text: string; sub?: string; href: string; post?: Row };
  const alerts: Alert[] = [];
  const nowMs = Date.now();
  live.filter((p) => !p.posted && new Date(p.scheduled_at!).getTime() <= nowMs && nowMs - new Date(p.scheduled_at!).getTime() < 7 * 86400000)
    .forEach((p) => alerts.push({ key: "late" + p.id, tone: "bad", post: p, href: `/entregas/${p.delivery_id}`,
      text: `${clientById[p.client_id]?.name}: ${KIND_LABEL[p.kind]} ${p.number} era pra ${fmtDate(p.scheduled_at, true)}`, sub: "Ainda não marcado como postado" }));
  live.filter((p) => p.approval === "ajuste").forEach((p) => alerts.push({ key: "adj" + p.id, tone: "bad", href: `/entregas/${p.delivery_id}`,
    text: `${clientById[p.client_id]?.name} pediu ajuste: ${KIND_LABEL[p.kind]} ${p.number}`, sub: p.approval_note ? `“${p.approval_note.slice(0, 90)}”` : undefined }));
  week.forEach((p) => {
    const miss = p.kind === "reels" ? (!p.video_id ? "sem vídeo" : !p.cover_id ? "sem capa" : "") : !p.media?.length ? "sem arte" : "";
    if (miss) alerts.push({ key: "miss" + p.id, tone: "warn", href: `/entregas/${p.delivery_id}`,
      text: `${clientById[p.client_id]?.name}: ${KIND_LABEL[p.kind]} ${p.number} ${miss}`, sub: `Sai ${WEEKDAYS[weekdayOf(dayKey(p.scheduled_at!))].toLowerCase()} ${fmtDate(p.scheduled_at, true)}` });
  });
  dels.filter((d) => d.status === "enviado" && d.sent_at && activeIds.has(d.client_id) && nowMs - new Date(d.sent_at).getTime() > 48 * 3600000)
    .forEach((d) => alerts.push({ key: "appr" + d.id, tone: "warn", href: `/entregas/${d.id}`,
      text: `${clientById[d.client_id]?.name}: ${d.title} sem resposta`, sub: `Enviada ${relDays(d.sent_at)}. Pela regra das 48h, segue a programação` }));
  active.filter((r) => health(r).tone === "bad").forEach((r) => alerts.push({ key: "cli" + r.id, tone: "bad", href: `/clientes/${r.id}`,
    text: `${r.name}: ${health(r).text.toLowerCase()}`, sub: "Hora de montar a próxima entrega" }));

  const list = (rows || [])
    .filter((r) => r.archived === showArch)
    .filter((r) => !q || (r.name + " " + (r.handle || "")).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => RANK[health(a).tone] - RANK[health(b).tone] || (a.planned_until || "").localeCompare(b.planned_until || "") || a.name.localeCompare(b.name));

  const now = new Date();
  const hoje = `${WEEKDAYS[now.getDay()]}, ${now.toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="title-wide text-[clamp(36px,5vw,52px)]">Painel</h1>
          <p className="mt-2 text-[15px] text-mute first-letter:uppercase">{hoje}</p>
        </div>
        <button className="btn-pri min-h-11 px-5" onClick={() => setAdding(true)}>+ Novo cliente</button>
      </div>

      {rows && rows.length === 0 ? (
        <div className="card mt-8 p-10 text-center">
          <p className="text-lg font-semibold">Nenhum cliente ainda</p>
          <p className="text-mute">Adicione o primeiro para começar a montar entregas.</p>
          <button className="btn-pri mt-5" onClick={() => setAdding(true)}>+ Novo cliente</button>
        </div>
      ) : (
        <>
          {/* Números do momento */}
          {/* Leitura rápida, como as informações na tela da câmera */}
          <div className="card mt-8 grid grid-cols-2 overflow-hidden lg:grid-cols-4 [&>*]:border-line [&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0 [&>*:nth-child(-n+2)]:border-b lg:[&>*:nth-child(-n+2)]:border-b-0">
            <Kpi value={week.length} label="posts nos próximos 7 dias" />
            <Kpi value={needing} label={needing === 1 ? "cliente precisando de conteúdo" : "clientes precisando de conteúdo"} tone={needing ? "bad" : undefined} />
            <Kpi value={waiting} label={waiting === 1 ? "entrega aguardando aprovação" : "entregas aguardando aprovação"} tone={waiting ? "warn" : undefined} />
            <Kpi value={drafts} label={drafts === 1 ? "rascunho em andamento" : "rascunhos em andamento"} />
          </div>

          {ops && (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <MiniKpi href="/calendario" value={ops.plans} label="cronogramas com o cliente" tone={ops.plans ? "warn" : undefined} />
              <MiniKpi href="/demandas" value={ops.doing} label="demandas em andamento" />
              <MiniKpi href="/demandas" value={ops.late} label="demandas atrasadas" tone={ops.late ? "bad" : undefined} />
              <MiniKpi href="/calendario" value={ops.failed} label="falhas de publicação" tone={ops.failed ? "bad" : undefined} />
              <MiniKpi href="/calendario" value={ops.published} label="publicados em 30 dias" />
            </div>
          )}

          <div className="mt-4"><FirstPassCard clients={active} /></div>

          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
            {/* Clientes */}
            <section className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[17px] font-extrabold tracking-tight">Clientes <span className="font-semibold text-mute">{active.length}</span></h2>
                <input className="field w-52" placeholder="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cliente" />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {rows == null && [0, 1, 2, 3].map((i) => <div key={i} className="card h-48 animate-pulse" />)}
                {list.map((r) => (
                  <ClientCard key={r.id} o={r} posts={live.filter((p) => p.client_id === r.id)} today={today}
                    draft={dels.find((d) => d.client_id === r.id && d.status === "rascunho")} />
                ))}
              </div>
              {rows && list.length === 0 && <p className="mt-4 text-mute">{q ? "Nenhum cliente com esse nome." : "Nenhum cliente aqui."}</p>}
              {rows && rows.some((r) => r.archived) && (
                <button className="mt-4 text-sm font-semibold text-mute hover:text-ink" onClick={() => setShowArch(!showArch)}>
                  {showArch ? "← Voltar aos ativos" : "Ver arquivados"}
                </button>
              )}
            </section>

            {/* Atenção + agenda: no celular vem antes dos clientes */}
            <aside className="order-first min-w-0 lg:order-none">
              <h2 className="text-[17px] font-extrabold tracking-tight">Atenção agora {alerts.length > 0 && <span className="ml-1 rounded-full bg-bad px-2 py-0.5 text-xs text-white">{alerts.length}</span>}</h2>
              <div className="card mt-3 mb-8 divide-y divide-line">
                {rows == null ? <p className="p-4 text-sm text-mute">Carregando…</p>
                  : alerts.length === 0 ? <p className="p-4 text-sm text-ok font-semibold">Tudo em dia ✓</p>
                  : alerts.map((a) => (
                  <div key={a.key} className="flex items-start gap-3 p-3">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.tone === "bad" ? "bg-bad" : "bg-warn"}`} />
                    <Link href={a.href} className="min-w-0 flex-1 hover:underline">
                      <span className="block text-sm font-semibold leading-snug">{a.text}</span>
                      {a.sub && <span className="block text-xs text-mute">{a.sub}</span>}
                    </Link>
                    {a.post && <button className="shrink-0 rounded-md border border-line px-2 py-1 text-xs font-semibold hover:border-ink" onClick={() => markPosted(a.post!.id)}>Postado ✓</button>}
                  </div>
                ))}
              </div>
              <h2 className="text-[17px] font-extrabold tracking-tight">Atividade dos clientes</h2>
              <div className="card mt-3 mb-8 divide-y divide-line">
                {events.length === 0 ? <p className="p-4 text-sm text-mute">Quando um cliente abrir o link, aprovar ou pedir ajuste, aparece aqui.</p>
                  : events.map((e) => {
                    const t = eventText(e.kind, e.name, clientById[e.client_id]?.name || "", dels.find((d) => d.id === e.delivery_id)?.title || "", e.detail);
                    return (
                      <Link key={e.id} href={`/entregas/${e.delivery_id}`} className="flex items-start gap-3 p-3 hover:bg-paper">
                        <span className={`mt-1.5 size-2 shrink-0 rounded-full ${t.tone === "ok" ? "bg-ok" : t.tone === "adj" ? "bg-warn" : "bg-accent"}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug">{t.text}</span>
                          <span className="block truncate text-xs text-mute">{t.sub}</span>
                        </span>
                        <span className="shrink-0 text-xs text-mute">{relTime(e.created_at)}</span>
                      </Link>
                    );
                  })}
              </div>
              <h2 className="text-[17px] font-extrabold tracking-tight">Próximos 7 dias</h2>
              <div className="card mt-3 divide-y divide-line">
                {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((k, i) => {
                  const ps = week.filter((p) => dayKey(p.scheduled_at!) === k);
                  return (
                    <div key={k} className="p-3">
                      <p className={`flex items-baseline justify-between text-sm font-bold ${i === 0 ? "text-ink" : "text-mute"}`}>
                        <span className="flex items-center gap-2">{i === 0 && <span className="size-1.5 rounded-full bg-accent" />}{i === 0 ? "Hoje" : i === 1 ? "Amanhã" : WEEKDAYS[weekdayOf(k)]}</span>
                        <span className="num text-xs font-semibold text-mute">{ddmm(k)}</span>
                      </p>
                      {ps.length === 0 ? <p className="mt-1 text-sm text-mute/70">Nada agendado</p> : (
                        <ul className="mt-2 grid gap-2">
                          {ps.map((p) => {
                            const c = clientById[p.client_id];
                            const cv = coverOf(p);
                            return (
                              <li key={p.id}>
                                <Link href={`/entregas/${p.delivery_id}`} className="flex items-center gap-3 rounded-lg p-1 -m-1 hover:bg-paper">
                                  <span className="h-12 w-9 shrink-0 overflow-hidden rounded bg-line">{cv && <img src={thumb(cv, 120)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}</span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                                      <span className="size-2 shrink-0 rounded-full" style={{ background: c?.color }} />
                                      <span className="truncate">{c?.name}</span>
                                    </span>
                                    <span className="block truncate text-xs text-mute">{fmtTime(p.scheduled_at!)} · {KIND_LABEL[p.kind]}{p.title ? ` · ${p.title}` : ""}</span>
                                  </span>
                                  {p.posted && <span className="chip bg-ok/10 text-ok">Postado</span>}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        </>
      )}
      {adding && <NewClient onClose={() => setAdding(false)} onDone={load} />}
    </>
  );
}

function MiniKpi({ value, label, tone, href }: { value: number; label: string; tone?: "bad" | "warn"; href: string }) {
  const c = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ink";
  return (
    <Link href={href} className="card flex items-baseline gap-2 px-4 py-3 hover:border-mute">
      <span className={`num text-xl font-extrabold ${c}`}>{value}</span>
      <span className="text-xs leading-snug text-mute">{label}</span>
    </Link>
  );
}

function Kpi({ value, label, tone }: { value: number; label: string; tone?: "bad" | "warn" }) {
  const c = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ink";
  return (
    <div className="px-5 py-5">
      <p className={`title-wide num text-[40px] ${c}`}>{value}</p>
      <p className="mt-2 text-sm leading-snug text-mute">{label}</p>
    </div>
  );
}

function ClientCard({ o, posts, today, draft }: { o: Overview; posts: Row[]; today: string; draft?: Del }) {
  const h = health(o);
  const past = posts.filter((p) => dayKey(p.scheduled_at!) < today || (dayKey(p.scheduled_at!) === today && new Date(p.scheduled_at!).getTime() <= Date.now()));
  const last = past[past.length - 1];
  const lastCover = last ? coverOf(last) : null;
  const strip = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const byDay = new Set(posts.map((p) => dayKey(p.scheduled_at!)));
  return (
    <Link href={`/clientes/${o.id}`} className="card group flex flex-col p-5 transition-colors hover:border-mute/50 hover:bg-raised">
      <div className="flex items-center gap-3">
        <Avatar name={o.name} color={o.color} url={o.avatar_url} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{o.name}</span>
          <span className="block truncate text-sm text-mute">{o.handle ? `@${o.handle.replace(/^@/, "")}` : "sem @"}</span>
        </span>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <span className="h-14 w-[42px] shrink-0 overflow-hidden rounded bg-line">{lastCover && <img src={thumb(lastCover, 120)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}</span>
        <span className="min-w-0 text-sm">
          <span className="block text-xs font-semibold text-mute">Último post</span>
          {o.last_post_at ? <span className="block font-semibold">{fmtDate(o.last_post_at)} <span className="font-normal text-mute">· {relDays(o.last_post_at)}</span></span> : <span className="block text-mute">nenhum ainda</span>}
          <span className="block text-xs text-mute">Próximo: {o.next_post_at ? fmtDate(o.next_post_at, true) : "—"}</span>
        </span>
      </div>

      {/* faixa dos próximos 14 dias: cada traço é um dia, cheio = tem post */}
      <div className="mt-4" aria-label="Próximos 14 dias">
        <div className="grid grid-cols-14 gap-[3px]" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }}>
          {strip.map((k) => (
            <span key={k} title={`${ddmm(k)}${byDay.has(k) ? " · tem post" : ""}`}
              className={`h-2 rounded-full ${byDay.has(k) ? "" : "bg-line"}`} style={byDay.has(k) ? { background: o.color } : undefined} />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-mute"><span>hoje</span><span>14 dias</span></div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <span className={`chip ${TONE[h.tone]}`}>{h.text}</span>
        {draft && <span className="chip bg-ink/5 text-ink">Rascunho: {draft.title}</span>}
      </div>
    </Link>
  );
}

function NewClient({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [color, setColor] = useState("#ff3131");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [created, setCreated] = useState<{ id: string; handle: string } | null>(null);
  const [found, setFound] = useState<{ username: string; name: string | null; picture: string | null } | null>(null);
  const [nameTouched, setNameTouched] = useState(false);

  // Ao digitar o @, procura o perfil no BM. Se a conta já estiver conectada, traz nome e foto.
  useEffect(() => {
    const h = handle.trim().replace(/^@/, "");
    setFound(null);
    if (h.length < 2) return;
    const t = setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) return;
      const r = await fetch(`/api/instagram/perfil?handle=${encodeURIComponent(h)}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      if (j?.found) {
        setFound({ username: j.username, name: j.name, picture: j.picture });
        if (!nameTouched && j.name) setName(j.name);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [handle, nameTouched]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const h = handle.trim().replace(/^@/, "") || null;
    const { data, error } = await supabase.from("clients").insert({ name: name.trim(), handle: h, color }).select("id").single();
    setBusy(false);
    if (error || !data) { setErr("Não consegui salvar."); return; }
    // Conta já conectada: copia a foto do Instagram para o cliente.
    if (found) {
      const { data: s } = await supabase.auth.getSession();
      const jwt = s.session?.access_token;
      if (jwt) await fetch(`/api/instagram/perfil?handle=${encodeURIComponent(found.username)}&client=${data.id}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
    }
    onDone();
    // Com @, segue direto para conectar o Instagram; sem @, fecha.
    if (h) setCreated({ id: data.id, handle: h }); else onClose();
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      {created ? (
        <div className="card w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
          <p className="text-sm font-semibold text-ok">Cliente criado ✓</p>
          <div className="mt-2"><ConnectInstagram clientId={created.id} handle={created.handle} onClose={onClose} /></div>
        </div>
      ) : (
      <form className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2 className="text-xl font-bold">Novo cliente</h2>
        <label className="label mt-5" htmlFor="cn">Nome</label>
        <input id="cn" className="field" required autoFocus value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} placeholder="Conecta Agro" />
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <div><label className="label" htmlFor="ch">@ do Instagram</label><input id="ch" className="field" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="conectaagro" /></div>
          <div><label className="label" htmlFor="cc">Cor</label><input id="cc" type="color" className="h-[42px] w-14 rounded-lg border border-line bg-card p-1" value={color} onChange={(e) => setColor(e.target.value)} /></div>
        </div>
        {found ? (
          <div className="mt-3 flex items-center gap-3 rounded-lg bg-paper p-2">
            <Avatar name={found.name || found.username} color={color} url={found.picture} />
            <div className="min-w-0 text-sm"><p className="truncate font-semibold">{found.name || found.username}</p><p className="text-xs text-ok">@{found.username} · já conectado ✓</p></div>
          </div>
        ) : (
          <p className="mt-2 text-xs text-mute">Com o @, o próximo passo mostra como conectar o Instagram ao app. Se a conta já estiver conectada, nome e foto vêm sozinhos.</p>
        )}
        {err && <p className="mt-3 text-sm text-bad">{err}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn-pri" disabled={busy || !name.trim()}>{handle.trim() ? "Salvar e conectar" : "Salvar"}</button>
        </div>
      </form>
      )}
    </div>
  );
}

export default function Page() {
  return <Shell><Dashboard /></Shell>;
}
