"use client";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, type Kind, type Media } from "@/lib/supabase";
import { KIND_LABEL, coverOf, folderUrl, previewUrl, thumb, viewUrl } from "@/lib/drive";
import { WEEKDAYS, addDays, dayKey, ddmm, fmtTime, mondayOf, weekdayOf } from "@/lib/dates";

type P = { id: string; kind: Kind; number: number; title: string | null; caption: string | null; scheduled_at: string | null; video_id: string | null; cover_id: string | null; media: Media[]; folder_id: string | null; approval: "pendente" | "aprovado" | "ajuste"; approval_note: string | null };
type Data = {
  delivery: { title: string; status: string; reminders: string; approved_at: string | null; approved_by: string | null };
  client: { name: string; handle: string | null; color: string; avatar_url: string | null };
  agency: { name: string; logo_url: string | null; accent: string };
  posts: P[];
};

const label = (p: P) => (p.kind === "reels" ? "Assista" : "Veja");

export default function Presentation() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Data | null | undefined>(undefined);
  const [tab, setTab] = useState<"cronograma" | "feed">("cronograma");
  const [open, setOpen] = useState<P | null>(null);
  const [name, setName] = useState<string | null>(null); // null = ainda verificando
  const [team, setTeam] = useState(false);

  const load = async () => {
    const { data } = await supabase.rpc("get_public_delivery", { token });
    const d = (data as Data) ?? null;
    setData(d);
    setOpen((o) => (o && d ? d.posts.find((p) => p.id === o.id) || null : o));
  };
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  // identificação: equipe logada não é registrada; cliente informa o nome uma vez
  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      if (s.session) { setTeam(true); setName(""); return; }
      let n = "";
      try { n = localStorage.getItem("aprova-nome") || ""; } catch {}
      setName(n);
    })();
  }, []);
  useEffect(() => {
    if (!data || team || !name || data.delivery.status === "rascunho") return;
    supabase.rpc("log_view", { token, who: name });
  }, [data?.delivery.title, name, team]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveName = (n: string) => { try { localStorage.setItem("aprova-nome", n); } catch {} setName(n); };
  const canReview = data?.delivery.status !== "rascunho";
  const review = async (p: P, decision: "aprovado" | "ajuste" | "pendente", note?: string) => {
    const { error } = await supabase.rpc("review_post", { token, post: p.id, decision, note: note || null, who: name || null });
    if (!error) await load();
    return !error;
  };

  useEffect(() => { if (data) document.title = `${data.client.name} · ${data.delivery.title}`; }, [data]);

  if (data === undefined) return <div className="grid min-h-screen place-items-center bg-[#0b0b0b] text-white/60">Carregando…</div>;
  if (data === null)
    return (
      <div className="grid min-h-screen place-items-center bg-[#0b0b0b] p-6 text-center text-white">
        <div><p className="text-2xl font-bold">Link indisponível</p><p className="mt-2 text-white/60">Esta entrega não existe ou ainda não foi liberada.</p></div>
      </div>
    );

  const acc = data.agency.accent || "#ff3131";
  const [month, year] = splitTitle(data.delivery.title);

  return (
    <div className="min-h-screen bg-[#f4f3f1] pb-24 text-ink" style={{ ["--acc" as string]: acc }}>
      {/* Capa */}
      <header className="relative overflow-hidden bg-[#121212] text-white">
        <div className="absolute inset-0" style={{ background: `radial-gradient(70% 90% at 100% 100%, ${acc}cc 0%, transparent 70%)` }} />
        <div className="relative mx-auto flex min-h-[62vh] max-w-6xl flex-col justify-center px-5 py-16 sm:px-10">
          {data.delivery.status === "rascunho" && <span className="mb-6 w-fit rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">Rascunho: só a equipe vê</span>}
          <p className="text-[clamp(48px,10vw,120px)] font-extrabold leading-[0.95]" style={{ color: acc }}>CONTEÚDOS</p>
          <p className="text-[clamp(40px,9vw,112px)] font-normal uppercase leading-[1]">{data.client.name}</p>
          <p className="mt-5 text-[clamp(18px,2.4vw,32px)] uppercase">{month}{year && <> | {year}</>}</p>
          <div className="mt-14 flex items-center justify-between gap-4">
            <span className="text-sm text-white/70">{data.posts.length} conteúdos</span>
            {data.agency.logo_url
              ? <img src={data.agency.logo_url} alt={data.agency.name} className="h-12 w-auto sm:h-16" referrerPolicy="no-referrer" />
              : <span className="text-lg font-bold tracking-wide">{data.agency.name}</span>}
          </div>
        </div>
      </header>

      {/* Abas */}
      <nav className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl gap-1 px-3 py-2 sm:px-8">
          {(["cronograma", "feed"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-2 text-sm font-bold ${tab === t ? "bg-ink text-white" : "text-mute hover:text-ink"}`}>
              {t === "cronograma" ? "Cronograma" : "Prévia do feed"}
            </button>
          ))}
          {!team && name && <button className="ml-auto self-center text-xs text-mute hover:text-ink" onClick={() => saveName("")}>Olá, <b className="text-ink">{name}</b> · trocar</button>}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-3 py-8 sm:px-8 sm:py-12">
        {tab === "cronograma" ? <Schedule posts={data.posts} onOpen={setOpen} /> : <Feed data={data} onOpen={setOpen} />}
      </main>

      {/* Lembretes */}
      {data.delivery.reminders && (
        <section className="relative overflow-hidden bg-black text-white">
          <div className="absolute inset-0" style={{ background: `radial-gradient(60% 70% at 50% 110%, ${acc}99 0%, transparent 70%)` }} />
          <div className="relative mx-auto max-w-3xl px-6 py-20">
            <h2 className="text-[clamp(28px,4vw,48px)] font-extrabold">LEMBRETES GERAIS:</h2>
            <p className="mt-5 whitespace-pre-line text-[clamp(17px,2vw,24px)] leading-relaxed text-white/90">{data.delivery.reminders}</p>
            <p className="mt-16 text-sm font-semibold tracking-wide text-white/60">{data.agency.name}</p>
          </div>
        </section>
      )}

      {canReview && <ApprovalBar data={data} token={token} onDone={load} who={name || ""} />}
      {!team && name === "" && data.delivery.status !== "rascunho" && <NameGate client={data.client.name} acc={acc} onSave={saveName} />}
      {open && <Viewer p={open} posts={data.posts} onClose={() => setOpen(null)} onGo={setOpen} canReview={canReview} onReview={review} />}
    </div>
  );
}

function splitTitle(t: string) {
  const m = /^(.*?)[\s|/-]+(\d{4})$/.exec(t.trim());
  return m ? [m[1], m[2]] : [t, ""];
}

/* ---------- Cronograma: sequência por data, separada por semana ---------- */
function Schedule({ posts, onOpen }: { posts: P[]; onOpen: (p: P) => void }) {
  const dated = posts.filter((p) => p.scheduled_at).sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!));
  const loose = posts.filter((p) => !p.scheduled_at);
  const weeks = useMemo(() => {
    const map = new Map<string, P[]>();
    dated.forEach((p) => {
      const w = mondayOf(dayKey(p.scheduled_at!));
      if (!map.has(w)) map.set(w, []);
      map.get(w)!.push(p);
    });
    return [...map.entries()];
  }, [dated]);

  if (!dated.length && !loose.length) return <p className="text-mute">Nenhum conteúdo nesta entrega ainda.</p>;

  return (
    <div className="grid gap-10">
      {weeks.map(([w, ps], i) => (
        <section key={w}>
          <h3 className="flex flex-wrap items-baseline gap-x-3 border-b border-ink/80 pb-2 text-lg font-extrabold">
            SEMANA {i + 1}<span className="text-sm font-semibold text-mute">{ddmm(w)} a {ddmm(addDays(w, 6))}</span>
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ps.map((p) => {
              const k = dayKey(p.scheduled_at!);
              return (
                <button key={p.id} onClick={() => onOpen(p)} className="group flex items-center gap-3 rounded-xl border border-line bg-white p-3 text-left transition hover:border-ink sm:flex-col sm:items-stretch sm:p-0 sm:overflow-hidden">
                  <Thumb p={p} className="h-20 w-[60px] shrink-0 rounded-md sm:aspect-[3/4] sm:h-auto sm:w-full sm:rounded-none" w={600} />
                  <span className="min-w-0 flex-1 sm:p-3">
                    <span className="block text-xs font-bold uppercase text-mute">{WEEKDAYS[weekdayOf(k)]} {ddmm(k)} · {fmtTime(p.scheduled_at!)}</span>
                    <span className="mt-0.5 block text-[15px] leading-snug"><b>{KIND_LABEL[p.kind]}</b>{p.title ? ` - ${p.title}` : ""}</span>
                    <span className="mt-1 flex items-center gap-2"><span className="text-sm font-bold underline" style={{ color: "var(--acc)" }}>{label(p)}</span><Badge p={p} /></span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {loose.length > 0 && (
        <section>
          <h3 className="border-b border-ink/80 pb-2 text-lg font-extrabold">SEM DATA DEFINIDA</h3>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {loose.map((p) => (
              <button key={p.id} onClick={() => onOpen(p)} className="overflow-hidden rounded-xl border border-line bg-white text-left hover:border-ink">
                <Thumb p={p} className="aspect-[3/4] w-full" w={600} />
                <span className="block p-3 text-sm"><b>{KIND_LABEL[p.kind]}</b>{p.title ? ` - ${p.title}` : ""}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Thumb({ p, className = "", w = 400 }: { p: P; className?: string; w?: number }) {
  const id = coverOf(p);
  return (
    <span className={`block overflow-hidden bg-line ${className}`}>
      {id && <img src={thumb(id, w)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
    </span>
  );
}

/* ---------- Feed estilo Instagram ---------- */
const IcReel = () => (
  <svg viewBox="0 0 24 24" className="size-5 drop-shadow" fill="none" stroke="#fff" strokeWidth="2"><rect x="2.5" y="2.5" width="19" height="19" rx="5" /><path d="M2.5 8h19M9 2.5l3 5.5M15 2.5l3 5.5" /><path d="M10 11.5v6l5-3z" fill="#fff" stroke="none" /></svg>
);
const IcCar = () => (
  <svg viewBox="0 0 24 24" className="size-5 drop-shadow" fill="#fff"><path d="M8 2h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z" /><path d="M3 7v12a2 2 0 0 0 2 2h12" fill="none" stroke="#fff" strokeWidth="2" /></svg>
);

function Feed({ data, onOpen }: { data: Data; onOpen: (p: P) => void }) {
  // como no Instagram: o mais recente no topo; posts sem data vão para o fim
  const list = [...data.posts].sort((a, b) =>
    !a.scheduled_at ? 1 : !b.scheduled_at ? -1 : b.scheduled_at.localeCompare(a.scheduled_at));
  const h = (data.client.handle || data.client.name).replace(/^@/, "");
  return (
    <div className="mx-auto max-w-[640px] overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-line" style={{ fontFamily: "-apple-system,'Segoe UI',Roboto,Arial,sans-serif" }}>
      <div className="flex items-center gap-6 px-5 pb-3 pt-6">
        <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full text-3xl font-bold text-white ring-2 ring-line ring-offset-2" style={{ background: data.client.color }}>
          {data.client.avatar_url ? <img src={data.client.avatar_url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" /> : data.client.name.trim()[0]}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xl">{h}</p>
          <p className="mt-1 text-sm"><b>{data.posts.length}</b> publicações planejadas</p>
        </div>
      </div>
      <p className="px-5 pb-4 text-sm"><b>{data.client.name}</b><br />Toque num post para ver o conteúdo.</p>
      <div className="flex justify-center border-t border-[#dbdbdb] text-xs font-semibold tracking-widest"><span className="-mt-px border-t border-ink py-3">PUBLICAÇÕES</span></div>
      <div className="grid grid-cols-3 gap-0.5">
        {list.map((p) => (
          <button key={p.id} onClick={() => onOpen(p)} className="group relative aspect-[3/4] overflow-hidden bg-line text-left" aria-label={`${KIND_LABEL[p.kind]} ${p.title || ""}`}>
            {coverOf(p)
              ? <img src={thumb(coverOf(p)!, 500)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
              : <span className="grid size-full place-items-center p-2 text-center text-xs font-bold text-white" style={{ background: data.client.color }}>{KIND_LABEL[p.kind]}<br />{p.title}</span>}
            <span className="absolute right-2 top-2">{p.kind === "reels" ? <IcReel /> : p.kind === "carrossel" ? <IcCar /> : null}</span>
            {p.approval !== "pendente" && <span className="absolute left-2 top-2"><Badge p={p} /></span>}
            {p.scheduled_at && <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-5 text-[11px] font-semibold text-white opacity-0 transition group-hover:opacity-100">{WEEKDAYS[weekdayOf(dayKey(p.scheduled_at))].slice(0, 3)} {ddmm(dayKey(p.scheduled_at))} · {fmtTime(p.scheduled_at)}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Visualizador ---------- */
function Viewer({ p, posts, onClose, onGo, canReview, onReview }: { p: P; posts: P[]; onClose: () => void; onGo: (p: P) => void; canReview: boolean; onReview: (p: P, d: "aprovado" | "ajuste" | "pendente", note?: string) => Promise<boolean> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { setAsking(false); setNote(""); setErr(""); }, [p.id]);
  const act = async (d: "aprovado" | "ajuste" | "pendente") => {
    setBusy(true); setErr("");
    const ok = await onReview(p, d, note);
    setBusy(false);
    if (ok) { setAsking(false); setNote(""); } else setErr("Não foi possível enviar. Recarregue a página e tente de novo.");
  };
  const [i, setI] = useState(0);
  const idx = posts.findIndex((x) => x.id === p.id);
  useEffect(() => {
    setI(0); ref.current?.scrollTo({ left: 0 });
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [p, onClose]);
  const slides = p.kind === "carrossel" ? p.media : [];
  const goSlide = (n: number) => {
    const el = ref.current; if (!el) return;
    const j = Math.max(0, Math.min(slides.length - 1, n));
    el.scrollTo({ left: j * el.clientWidth, behavior: "smooth" });
  };
  const drive = p.video_id ? viewUrl(p.video_id) : p.folder_id ? folderUrl(p.folder_id) : p.media[0] ? viewUrl(p.media[0].id) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3" onClick={onClose} role="dialog" aria-modal="true">
      <div className="grid max-h-full w-full max-w-4xl overflow-hidden rounded-2xl bg-white md:grid-cols-[minmax(0,1fr)_320px]" onClick={(e) => e.stopPropagation()}>
        <div className="relative grid place-items-center bg-black">
          {p.kind === "reels" && p.video_id ? (
            <iframe src={previewUrl(p.video_id)} className="aspect-[9/16] h-[min(78vh,720px)] max-w-full" allow="autoplay; fullscreen" allowFullScreen title={p.title || "Reels"} />
          ) : p.kind === "carrossel" && slides.length ? (
            <>
              <div ref={ref} className="flex aspect-[4/5] w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
                {slides.map((s) => <img key={s.id} src={thumb(s.id, 1400)} alt={s.name} className="size-full shrink-0 snap-center object-contain" referrerPolicy="no-referrer" />)}
              </div>
              {slides.length > 1 && (
                <>
                  <button aria-label="Anterior" onClick={() => goSlide(i - 1)} className="absolute left-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-lg font-bold">‹</button>
                  <button aria-label="Próxima" onClick={() => goSlide(i + 1)} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-lg font-bold">›</button>
                  <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">{slides.map((_, j) => <span key={j} className={`size-1.5 rounded-full ${j === i ? "bg-white" : "bg-white/40"}`} />)}</span>
                </>
              )}
            </>
          ) : coverOf(p) ? (
            <img src={thumb(coverOf(p)!, 1400)} alt="" className="max-h-[78vh] w-full object-contain" referrerPolicy="no-referrer" />
          ) : (
            <p className="p-16 text-center text-white/70">{p.kind === "reels" ? "Vídeo ainda em produção." : "Arte ainda em produção."}</p>
          )}
        </div>
        <div className="flex max-h-[78vh] flex-col overflow-y-auto p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-mute">{KIND_LABEL[p.kind]}{p.scheduled_at ? ` · ${WEEKDAYS[weekdayOf(dayKey(p.scheduled_at))]} ${ddmm(dayKey(p.scheduled_at))} às ${fmtTime(p.scheduled_at)}` : ""}</p>
              {p.title && <h3 className="mt-1 text-lg font-bold leading-snug">{p.title}</h3>}
            </div>
            <button onClick={onClose} aria-label="Fechar" className="-mr-1 grid size-9 shrink-0 place-items-center rounded-full text-2xl hover:bg-paper">×</button>
          </div>
          {p.caption && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed">{p.caption}</p>}

          {/* Aprovação do cliente */}
          {canReview && (
            <div className="mt-5 rounded-xl border border-line p-3">
              {p.approval === "aprovado" ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-ok">✓ Você aprovou este post</span>
                  <button className="text-xs font-semibold text-mute underline" disabled={busy} onClick={() => act("pendente")}>Desfazer</button>
                </div>
              ) : p.approval === "ajuste" && !asking ? (
                <div>
                  <p className="text-sm font-bold text-warn">Ajuste pedido</p>
                  {p.approval_note && <p className="mt-1 whitespace-pre-line text-sm">“{p.approval_note}”</p>}
                  <div className="mt-2 flex gap-3 text-xs font-semibold">
                    <button className="underline" onClick={() => { setNote(p.approval_note || ""); setAsking(true); }}>Editar pedido</button>
                    <button className="underline" disabled={busy} onClick={() => act("aprovado")}>Aprovar assim mesmo</button>
                  </div>
                </div>
              ) : asking ? (
                <div>
                  <label className="text-sm font-bold" htmlFor="aj">O que precisa mudar?</label>
                  <textarea id="aj" autoFocus className="field mt-2 min-h-24 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: trocar a frase da capa, legenda mais curta…" />
                  <div className="mt-2 flex justify-end gap-2">
                    <button className="btn" onClick={() => setAsking(false)} disabled={busy}>Cancelar</button>
                    <button className="btn-pri" disabled={busy || !note.trim()} onClick={() => act("ajuste")}>Enviar pedido</button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-pri bg-ok hover:bg-ok/90" disabled={busy} onClick={() => act("aprovado")}>✓ Aprovar</button>
                  <button className="btn" disabled={busy} onClick={() => setAsking(true)}>Pedir ajuste</button>
                </div>
              )}
              {err && <p className="mt-2 text-sm font-semibold text-bad">{err}</p>}
            </div>
          )}
          <div className="mt-auto flex flex-wrap gap-2 pt-6">
            {drive && <a href={drive} target="_blank" rel="noopener" className="btn">Abrir no Drive</a>}
            <span className="ml-auto flex gap-1">
              <button className="btn px-3" aria-label="Post anterior" disabled={idx <= 0} onClick={() => onGo(posts[idx - 1])}>←</button>
              <button className="btn px-3" aria-label="Próximo post" disabled={idx >= posts.length - 1} onClick={() => onGo(posts[idx + 1])}>→</button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Badge({ p }: { p: P }) {
  if (p.approval === "aprovado") return <span className="rounded-full bg-ok px-2 py-0.5 text-[11px] font-bold text-white">✓ Aprovado</span>;
  if (p.approval === "ajuste") return <span className="rounded-full bg-warn px-2 py-0.5 text-[11px] font-bold text-white">Ajuste</span>;
  return null;
}

/* ---------- Barra de aprovação (fixa no rodapé) ---------- */
function ApprovalBar({ data, token, onDone, who: initialWho }: { data: Data; token: string; onDone: () => Promise<unknown>; who: string }) {
  const [ask, setAsk] = useState(false);
  const [who, setWho] = useState(initialWho);
  useEffect(() => { setWho(initialWho); }, [initialWho]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const total = data.posts.length;
  const ok = data.posts.filter((p) => p.approval === "aprovado").length;
  const adj = data.posts.filter((p) => p.approval === "ajuste").length;
  const pend = total - ok - adj;
  const done = data.delivery.status === "aprovado";
  const go = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("approve_delivery", { token, who: who.trim() || null });
    setBusy(false);
    if (!error) { setAsk(false); setErr(""); await onDone(); } else setErr("Não foi possível aprovar. Recarregue a página e tente de novo.");
  };
  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-8">
          <div className="min-w-0 flex-1 text-sm">
            {done ? (
              <p className="font-bold text-ok">✓ Planejamento aprovado{data.delivery.approved_by ? ` por ${data.delivery.approved_by}` : ""}{data.delivery.approved_at ? ` em ${new Date(data.delivery.approved_at).toLocaleDateString("pt-BR")}` : ""}</p>
            ) : (
              <>
                <p className="font-bold">{ok} de {total} aprovados{adj ? <span className="text-warn"> · {adj} com ajuste</span> : null}</p>
                <p className="text-xs text-mute">Toque em um post para aprovar ou pedir ajuste, ou aprove tudo de uma vez.</p>
              </>
            )}
          </div>
          {!done && pend > 0 && <button className="btn-pri bg-ok hover:bg-ok/90" onClick={() => setAsk(true)}>✓ Aprovar {adj ? "os demais" : "tudo"}</button>}
        </div>
      </div>
      {ask && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4" onClick={() => !busy && setAsk(false)} role="dialog" aria-modal="true">
          <div className="card w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">Aprovar planejamento</h2>
            <p className="mt-2 text-sm text-mute">{adj ? `Os ${pend} posts sem resposta serão aprovados. Os ${adj} com ajuste continuam aguardando a correção.` : `Os ${pend} posts serão aprovados e seguem para programação.`}</p>
            <label className="label mt-4" htmlFor="who">Seu nome (opcional)</label>
            <input id="who" className="field" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Ex.: Amanda" />
            {err && <p className="mt-3 text-sm font-semibold text-bad">{err}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn" onClick={() => setAsk(false)} disabled={busy}>Cancelar</button>
              <button className="btn-pri bg-ok hover:bg-ok/90" onClick={go} disabled={busy}>{busy ? "Aprovando…" : "Aprovar"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Identificação do cliente ---------- */
function NameGate({ client, acc, onSave }: { client: string; acc: string; onSave: (n: string) => void }) {
  const [v, setV] = useState("");
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="ng-t">
      <form className="w-full max-w-sm rounded-2xl bg-white p-6 text-ink" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v.trim().slice(0, 80)); }}>
        <p className="text-xs font-bold uppercase tracking-wide" style={{ color: acc }}>{client}</p>
        <h2 id="ng-t" className="mt-1 text-xl font-extrabold">Olá! Como podemos te chamar?</h2>
        <p className="mt-1 text-sm text-mute">Seu nome aparece para a equipe junto com as aprovações e pedidos de ajuste.</p>
        <input autoFocus className="field mt-4" placeholder="Seu nome" value={v} onChange={(e) => setV(e.target.value)} aria-label="Seu nome" maxLength={80} />
        <button className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg text-sm font-bold text-white disabled:opacity-50" style={{ background: acc }} disabled={!v.trim()}>Ver o planejamento</button>
      </form>
    </div>
  );
}
