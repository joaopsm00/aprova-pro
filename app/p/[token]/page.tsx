"use client";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Mark } from "@/components/Logo";
import ReelPlayer from "@/components/ReelPlayer";
import CloseButton from "@/components/CloseButton";
import ProfileSimulator from "@/components/ProfileSimulator";
import { supabase, type Client, type Delivery, type Kind, type Media, type Post } from "@/lib/supabase";
import type { ProfileSim } from "@/lib/simulador";
import { KIND_LABEL, coverOf, folderUrl, thumb, viewUrl } from "@/lib/drive";
import { WEEKDAYS, addDays, dayKey, ddmm, fmtTime, mondayOf, weekdayOf } from "@/lib/dates";
import { byDay, rangeLabel, waLink, type Slot } from "@/lib/gravacao";

type P = { id: string; kind: Kind; number: number; title: string | null; caption: string | null; scheduled_at: string | null; video_id: string | null; cover_id: string | null; media: Media[]; folder_id: string | null; approval: "pendente" | "aprovado" | "ajuste"; approval_note: string | null; plan_approval: "pendente" | "aprovado" | "ajuste"; plan_note: string | null; script?: string | null };
type Data = {
  delivery: { title: string; status: string; reminders: string; approved_at: string | null; approved_by: string | null; plan_status: string; plan_approved_at: string | null; plan_approved_by: string | null };
  client: { name: string; handle: string | null; color: string; avatar_url: string | null };
  agency: { name: string; logo_url: string | null; accent: string };
  posts: P[];
};

type SimData = {
  client: { name: string; handle: string | null; color: string; avatar_url: string | null; profile_sim: ProfileSim };
  deliveries: { id: string; title: string; status: Delivery["status"] }[];
  posts: (Omit<Post, "client_id" | "pins" | "ig_media_id" | "publishing_at" | "publish_error" | "ig_publish_state">)[];
};

const label = (p: P) => (p.kind === "reels" ? "Assista" : "Veja");

export default function Presentation() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Data | null | undefined>(undefined);
  const [tab, setTab] = useState<"cronograma" | "perfil">("cronograma");
  const [sim, setSim] = useState<SimData | null | undefined>(undefined);
  const [open, setOpen] = useState<P | null>(null);
  const [name, setName] = useState<string | null>(null);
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
    if (!data || team || !name || (data.delivery.status === "rascunho" && !(data.delivery.plan_status === "enviado" || data.delivery.plan_status === "aprovado"))) return;
    supabase.rpc("log_view", { token, who: name });
  }, [data?.delivery.title, name, team]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveName = (n: string) => { try { localStorage.setItem("aprova-nome", n); } catch {} setName(n); };
  const planMode = data?.delivery.status === "rascunho" && (data?.delivery.plan_status === "enviado" || data?.delivery.plan_status === "aprovado");
  const canReview = data?.delivery.status !== "rascunho";
  const review = async (p: P, decision: "aprovado" | "ajuste" | "pendente", note?: string) => {
    const { error } = await supabase.rpc("review_post", { token, post: p.id, decision, note: note || null, who: name || null });
    if (!error) {
      await load();
      // o simulador mostra o status novo sem recarregar a página
      if (sim) supabase.rpc("get_public_profile_sim", { token }).then(({ data }) => { if (data) setSim(data as SimData); });
    }
    return !error;
  };

  // Simulador de Perfil: carrega só quando o cliente abre a aba (somente leitura, posts já enviados do mesmo cliente)
  useEffect(() => {
    if (tab !== "perfil" || sim !== undefined) return;
    supabase.rpc("get_public_profile_sim", { token }).then(({ data, error }) => setSim(error ? null : ((data as SimData) ?? null)));
  }, [tab, sim, token]);
  useEffect(() => { if (data) document.title = `${data.client.name} · ${data.delivery.title}`; }, [data]);

  if (data === undefined) {
    return (
      <div className="app-dark grid min-h-screen place-items-center" aria-busy="true">
        <span className="sr-only">Carregando…</span>
        <span className="animate-pulse motion-reduce:animate-none"><Mark className="size-12" /></span>
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="app-dark grid min-h-screen place-items-center p-6 text-center">
        <div>
          <p className="title-wide text-[32px]">Link indisponível</p>
          <p className="mt-3 text-mute">Esta entrega não existe ou ainda não foi liberada.</p>
        </div>
      </div>
    );
  }

  const [month, year] = splitTitle(data.delivery.title);
  const handle = data.client.handle?.replace(/^@/, "");

  return (
    <div className="app-dark min-h-screen pb-28">
      {/* Capa no padrão de visor da câmera */}
      <header className="relative overflow-hidden border-b border-line">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(65% 80% at 85% 20%, rgba(255,122,0,.16), transparent 70%)" }} />
        <div className="relative mx-auto max-w-6xl px-5 pb-12 pt-8 sm:px-8 sm:pb-16 sm:pt-10">
          <div className="flex items-center justify-between gap-4">
            {data.agency.logo_url
              ? <img src={data.agency.logo_url} alt={data.agency.name} className="h-9 w-auto sm:h-11" referrerPolicy="no-referrer" />
              : <span className="text-sm font-bold tracking-wide text-ink">{data.agency.name}</span>}
            <span className="num text-xs font-semibold text-mute">{data.posts.length} {data.posts.length === 1 ? "conteúdo" : "conteúdos"}</span>
          </div>

          <div className="viewfinder viewfinder-in mt-10 px-6 py-8 sm:mt-14 sm:px-10 sm:py-12" style={{ ["--vf-size" as string]: "28px", ["--vf-width" as string]: "3px" }}>
            {data.delivery.status === "rascunho" && !planMode && <span className="chip mb-4 bg-warn/15 text-warn">Rascunho · só a equipe vê</span>}
            <p className="text-sm font-semibold text-accent">{planMode ? "Cronograma para aprovação" : "Planejamento de conteúdo"}</p>
            <h1 className="title-wide mt-2 text-[clamp(36px,7vw,76px)]">{data.client.name}</h1>
            <p className="mt-4 flex flex-wrap items-center gap-x-3 text-[clamp(16px,2vw,22px)] text-mute">
              <span>{month}{year && <span className="num"> · {year}</span>}</span>
              {handle && <span className="text-sm text-mute/80">@{handle}</span>}
            </p>
          </div>
        </div>
      </header>

      {planMode ? (
        <main className="mx-auto max-w-3xl px-4 py-8 sm:px-8 sm:py-12">
          <PlanReview data={data} token={token} who={name || ""} readOnly={team} onDone={load} />
        </main>
      ) : (<>
      {/* Abas */}
      <nav className="sticky top-0 z-30 border-b border-line bg-[#0f0d0c]/85 backdrop-blur-md">
        <div className="mx-auto flex h-13 max-w-6xl items-center gap-6 overflow-x-auto px-5 [scrollbar-width:none] sm:px-8">
          {(["cronograma", "perfil"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
              className={`relative flex h-full shrink-0 items-center whitespace-nowrap text-sm font-semibold transition-colors ${tab === t ? "text-ink" : "text-mute hover:text-ink"}`}>
              {t === "cronograma" ? "Cronograma" : "Simulador de Perfil"}
              {tab === t && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-accent" />}
            </button>
          ))}
          {!team && name && <button className="ml-auto shrink-0 whitespace-nowrap text-xs text-mute hover:text-ink" onClick={() => saveName("")}>Olá, <b className="text-ink">{name}</b> · trocar</button>}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
        {tab === "cronograma" ? <Schedule posts={data.posts} onOpen={setOpen} />
          : sim === undefined ? <p className="text-mute" aria-busy="true">Carregando o simulador…</p>
          : sim === null || !sim.posts.length ? <Feed data={data} onOpen={setOpen} />
          : <ProfileSimulator readOnly
              onOpenPost={(id) => { const x = data.posts.find((q) => q.id === id); if (x) setOpen(x); return !!x; }}
              client={{ id: "", name: sim.client.name, handle: sim.client.handle, color: sim.client.color, avatar_url: sim.client.avatar_url, notes: null, archived: false, profile_sim: sim.client.profile_sim } as Client}
              posts={sim.posts.map((p) => ({ ...p, client_id: "" }) as Post)}
              deliveries={sim.deliveries.map((d) => ({ ...d, client_id: "" }) as Delivery)} />}
      </main>

      </>)}
      {/* Lembretes */}
      {data.delivery.reminders && (
        <section className="mx-auto max-w-6xl px-4 pb-8 sm:px-8">
          <div className="card relative overflow-hidden p-6 sm:p-10">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0"
              style={{ background: "radial-gradient(60% 80% at 100% 100%, rgba(255,122,0,.10), transparent 70%)" }} />
            <div className="relative max-w-3xl">
              <p className="text-xs font-semibold text-accent">Importante</p>
              <h2 className="title-wide mt-1 text-[clamp(24px,3.2vw,36px)]">Lembretes gerais</h2>
              <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-ink/90 sm:text-lg">{data.delivery.reminders}</p>
              <p className="mt-8 text-xs font-semibold text-mute">{data.agency.name}</p>
            </div>
          </div>
        </section>
      )}

      {canReview && !planMode && <ApprovalBar data={data} token={token} onDone={load} who={name || ""} />}
      {!team && name === "" && (data.delivery.status !== "rascunho" || planMode) && <NameGate client={data.client.name} agency={data.agency} onSave={saveName} />}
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
          <h3 className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2.5 text-[17px] font-extrabold tracking-tight">
            <span className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-accent" />Semana {i + 1}</span>
            <span className="num text-xs font-semibold text-mute">{ddmm(w)} a {ddmm(addDays(w, 6))}</span>
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ps.map((p) => {
              const k = dayKey(p.scheduled_at!);
              return (
                <button key={p.id} onClick={() => onOpen(p)} className="card group flex items-center gap-3 p-3 text-left transition-colors hover:border-mute/50 hover:bg-raised sm:flex-col sm:items-stretch sm:overflow-hidden sm:p-0">
                  <Thumb p={p} className="h-20 w-[60px] shrink-0 rounded-lg sm:aspect-[3/4] sm:h-auto sm:w-full sm:rounded-none" w={600} />
                  <span className="min-w-0 flex-1 sm:p-3.5">
                    <span className="num block text-xs font-semibold text-mute">{WEEKDAYS[weekdayOf(k)]} {ddmm(k)} · {fmtTime(p.scheduled_at!)}</span>
                    <span className="mt-1 block text-[15px] leading-snug"><b className="font-bold">{KIND_LABEL[p.kind]}</b>{p.title ? ` · ${p.title}` : ""}</span>
                    <span className="mt-2 flex items-center gap-2">
                      <span className="text-xs font-bold text-accent group-hover:underline">{label(p)} →</span>
                      <Badge p={p} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {loose.length > 0 && (
        <section>
          <h3 className="border-b border-line pb-2.5 text-[17px] font-extrabold tracking-tight">Sem data definida</h3>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {loose.map((p) => (
              <button key={p.id} onClick={() => onOpen(p)} className="card group overflow-hidden text-left transition-colors hover:border-mute/50 hover:bg-raised">
                <Thumb p={p} className="aspect-[3/4] w-full" w={600} />
                <span className="block p-3 text-sm">
                  <b>{KIND_LABEL[p.kind]}</b>{p.title ? ` · ${p.title}` : ""}
                  <span className="mt-1.5 flex items-center gap-2"><span className="text-xs font-bold text-accent">{label(p)} →</span><Badge p={p} /></span>
                </span>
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
    <span className={`block overflow-hidden bg-paper ${className}`}>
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
  const list = [...data.posts].sort((a, b) =>
    !a.scheduled_at ? 1 : !b.scheduled_at ? -1 : b.scheduled_at.localeCompare(a.scheduled_at));
  const h = (data.client.handle || data.client.name).replace(/^@/, "");
  return (
    <div className="card mx-auto max-w-[640px] overflow-hidden">
      <div className="flex items-center gap-6 px-5 pb-3 pt-6">
        <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full text-3xl font-bold text-white ring-2 ring-line ring-offset-2 ring-offset-card" style={{ background: data.client.color }}>
          {data.client.avatar_url ? <img src={data.client.avatar_url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" /> : data.client.name.trim()[0]}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xl font-bold">{h}</p>
          <p className="mt-1 text-sm text-mute"><b className="num text-ink">{data.posts.length}</b> publicações planejadas</p>
        </div>
      </div>
      <p className="px-5 pb-4 text-sm text-mute"><b className="text-ink">{data.client.name}</b><br />Toque num post para ver o conteúdo.</p>
      <div className="flex justify-center border-t border-line text-xs font-semibold tracking-widest text-mute"><span className="-mt-px border-t-2 border-accent py-3 text-ink">PUBLICAÇÕES</span></div>
      <div className="grid grid-cols-3 gap-0.5 bg-line">
        {list.map((p) => (
          <button key={p.id} onClick={() => onOpen(p)} className="group relative aspect-[3/4] overflow-hidden bg-paper text-left" aria-label={`${KIND_LABEL[p.kind]} ${p.title || ""}`}>
            {coverOf(p)
              ? <img src={thumb(coverOf(p)!, 500)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
              : <span className="grid size-full place-items-center p-2 text-center text-xs font-bold text-white" style={{ background: data.client.color }}>{KIND_LABEL[p.kind]}<br />{p.title}</span>}
            <span className="absolute right-2 top-2">{p.kind === "reels" ? <IcReel /> : p.kind === "carrossel" ? <IcCar /> : null}</span>
            {p.approval !== "pendente" && <span className="absolute left-2 top-2"><Badge p={p} /></span>}
            {p.scheduled_at && <span className="num absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-5 text-[11px] font-semibold text-white opacity-0 transition group-hover:opacity-100">{WEEKDAYS[weekdayOf(dayKey(p.scheduled_at))].slice(0, 3)} {ddmm(dayKey(p.scheduled_at))} · {fmtTime(p.scheduled_at)}</span>}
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
  const [ratio, setRatio] = useState(4 / 5); // proporção da 1ª lâmina: a caixa fica do tamanho do post
  // Reels no celular: tela cheia, estilo Instagram, com a aprovação por cima do vídeo
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 767px)");
    const f = () => setIsMobile(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  const full = p.kind === "reels" && !!p.video_id && isMobile;
  const [capOpen, setCapOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { setCapOpen(false); setHint(true); scroller.current?.scrollTo({ top: 0 }); }, [p.id]);
  const idx = posts.findIndex((x) => x.id === p.id);
  useEffect(() => {
    setI(0); setRatio(4 / 5); ref.current?.scrollTo({ left: 0 });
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
    <div className={`fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm ${full ? "p-0" : "p-3"}`} onClick={onClose} role="dialog" aria-modal="true">
      <CloseButton onClose={onClose} />
      <div ref={scroller} onScroll={(e) => setHint(e.currentTarget.scrollTop < 40)} className={full ? "h-dvh w-full overflow-y-auto bg-black" : "card grid max-h-full w-full max-w-lg overflow-y-auto md:w-auto md:max-w-[calc(100vw-1.5rem)] md:overflow-hidden md:grid-cols-[auto_340px]"} onClick={(e) => e.stopPropagation()}>
        <div className={full ? "relative h-[calc(100dvh-3.5rem)]" : "relative grid place-items-center overflow-hidden"}>
          {p.kind === "reels" && p.video_id ? (
            <ReelPlayer key={p.video_id} id={p.video_id} title={p.title || "Reels"} mobile={full} className={full ? "size-full" : "aspect-[9/16] w-full bg-black md:h-[min(78vh,720px)] md:w-auto"} />
          ) : p.kind === "carrossel" && slides.length ? (
            <>
              <div ref={ref} style={{ aspectRatio: ratio }} className="flex max-h-[78vh] w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] md:h-[min(78vh,720px)] md:w-auto" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
                {slides.map((s, j) => <img key={s.id} src={thumb(s.id, 1400)} alt={s.name} className="size-full shrink-0 snap-center object-cover" referrerPolicy="no-referrer"
                  onLoad={j === 0 ? (e) => { const t = e.currentTarget; if (t.naturalWidth && t.naturalHeight) setRatio(t.naturalWidth / t.naturalHeight); } : undefined} />)}
              </div>
              {slides.length > 1 && (
                <>
                  <button aria-label="Anterior" onClick={() => goSlide(i - 1)} className="absolute left-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/75 text-lg font-bold text-white ring-1 ring-white/20">‹</button>
                  <button aria-label="Próxima" onClick={() => goSlide(i + 1)} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/75 text-lg font-bold text-white ring-1 ring-white/20">›</button>
                  <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">{slides.map((_, j) => <span key={j} className={`size-1.5 rounded-full ${j === i ? "bg-accent" : "bg-white/40"}`} />)}</span>
                </>
              )}
            </>
          ) : coverOf(p) ? (
            <img src={thumb(coverOf(p)!, 1400)} alt="" className="block h-auto max-h-[60dvh] w-full object-contain md:max-h-[min(78vh,720px)] md:w-auto md:max-w-[min(60vw,720px)]" referrerPolicy="no-referrer" />
          ) : (
            <p className="p-16 text-center text-mute md:w-[420px]">{p.kind === "reels" ? "Vídeo ainda em produção." : "Arte ainda em produção."}</p>
          )}
        </div>
        {full && (
          <button
            onClick={() => panel.current?.scrollIntoView({ behavior: "smooth" })}
            className="flex h-14 w-full items-center justify-center gap-2 border-t border-line bg-[#0f0d0c] text-sm font-bold text-ink"
          >
            <span className={`text-lg ${hint ? "animate-bounce" : ""}`}>↓</span> Aprovar ou pedir ajuste
          </button>
        )}
        <div ref={panel} className={full
          ? "flex min-h-[calc(100dvh-3.5rem)] flex-col bg-[#0f0d0c] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3"
          : "flex flex-col p-5 md:max-h-[78vh] md:overflow-y-auto"}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="num text-xs font-bold text-accent">{KIND_LABEL[p.kind]}{p.scheduled_at ? ` · ${WEEKDAYS[weekdayOf(dayKey(p.scheduled_at))]} ${ddmm(dayKey(p.scheduled_at))} às ${fmtTime(p.scheduled_at)}` : ""}</p>
              {p.title && <h3 className="mt-1 text-lg font-bold leading-snug">{p.title}</h3>}
            </div>
          </div>
          {p.caption && (full && !capOpen ? (
            <button className="mt-2 text-left text-sm leading-relaxed text-ink/90" onClick={() => setCapOpen(true)}>
              <span className="line-clamp-2">{p.caption}</span>
              <span className="font-semibold text-mute">mais</span>
            </button>
          ) : (
            <p className={`whitespace-pre-line text-sm leading-relaxed text-ink/90 ${full ? "mt-2" : "mt-4"}`}>{p.caption}</p>
          ))}

          {/* Aprovação do cliente */}
          {canReview && (
            <div className={`rounded-xl border border-line p-3.5 ${full ? "mt-3 bg-paper/60" : "mt-5 bg-paper/60"}`}>
              {p.approval === "aprovado" ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-ok">✓ Você aprovou este post</span>
                  <button className="text-xs font-semibold text-mute underline hover:text-ink" disabled={busy} onClick={() => act("pendente")}>Desfazer</button>
                </div>
              ) : p.approval === "ajuste" && !asking ? (
                <div>
                  <p className="text-sm font-bold text-warn">Ajuste pedido</p>
                  {p.approval_note && <p className="mt-1 whitespace-pre-line text-sm text-ink/90">“{p.approval_note}”</p>}
                  <div className="mt-2.5 flex gap-3 text-xs font-semibold">
                    <button className="underline hover:text-accent" onClick={() => { setNote(p.approval_note || ""); setAsking(true); }}>Editar pedido</button>
                    <button className="underline hover:text-ok" disabled={busy} onClick={() => act("aprovado")}>Aprovar assim mesmo</button>
                  </div>
                </div>
              ) : asking ? (
                <div>
                  <label className="text-sm font-bold" htmlFor="aj">O que precisa mudar?</label>
                  <textarea id="aj" autoFocus className="field mt-2 min-h-24 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: trocar a frase da capa, legenda mais curta…" />
                  <div className="mt-2.5 flex justify-end gap-2">
                    <button className="btn" onClick={() => setAsking(false)} disabled={busy}>Cancelar</button>
                    <button className="btn-pri" disabled={busy || !note.trim()} onClick={() => act("ajuste")}>Enviar pedido</button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-pri bg-ok text-[#071a11] hover:bg-ok/90" disabled={busy} onClick={() => act("aprovado")}>✓ Aprovar</button>
                  <button className="btn" disabled={busy} onClick={() => setAsking(true)}>Pedir ajuste</button>
                </div>
              )}
              {err && <p className="mt-2 text-sm font-semibold text-bad">{err}</p>}
            </div>
          )}
          <div className={`mt-auto flex flex-wrap gap-2 ${full ? "pt-3" : "pt-6"}`}>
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
  if (p.approval === "aprovado") return <span className="rounded-full bg-ok px-2 py-0.5 text-[11px] font-bold text-[#071a11]">✓ Aprovado</span>;
  if (p.approval === "ajuste") return <span className="rounded-full bg-warn px-2 py-0.5 text-[11px] font-bold text-[#1a0f02]">Ajuste</span>;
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
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#0f0d0c]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-8">
          <div className="min-w-0 flex-1 text-sm">
            {done ? (
              <p className="font-bold text-ok">✓ Planejamento aprovado{data.delivery.approved_by ? ` por ${data.delivery.approved_by}` : ""}{data.delivery.approved_at ? ` em ${new Date(data.delivery.approved_at).toLocaleDateString("pt-BR")}` : ""}</p>
            ) : (
              <>
                <p className="font-bold"><span className="num">{ok} de {total}</span> aprovados{adj ? <span className="text-warn"> · {adj} com ajuste</span> : null}</p>
                <p className="text-xs text-mute">Toque em um post para aprovar ou pedir ajuste, ou aprove tudo de uma vez.</p>
              </>
            )}
          </div>
          {!done && pend > 0 && <button className="btn-pri bg-ok text-[#071a11] hover:bg-ok/90" onClick={() => setAsk(true)}>✓ Aprovar {adj ? "os demais" : "tudo"}</button>}
        </div>
      </div>
      {ask && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => !busy && setAsk(false)} role="dialog" aria-modal="true">
          <div className="card w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">Aprovar planejamento</h2>
            <p className="mt-2 text-sm text-mute">{adj ? `Os ${pend} posts sem resposta serão aprovados. Os ${adj} com ajuste continuam aguardando a correção.` : `Os ${pend} posts serão aprovados e seguem para programação.`}</p>
            <label className="label mt-4" htmlFor="who">Seu nome (opcional)</label>
            <input id="who" className="field" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Ex.: Amanda" />
            {err && <p className="mt-3 text-sm font-semibold text-bad">{err}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn" onClick={() => setAsk(false)} disabled={busy}>Cancelar</button>
              <button className="btn-pri bg-ok text-[#071a11] hover:bg-ok/90" onClick={go} disabled={busy}>{busy ? "Aprovando…" : "Aprovar"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Identificação do cliente ---------- */
function NameGate({ client, agency, onSave }: { client: string; agency: { name: string; logo_url: string | null }; onSave: (n: string) => void }) {
  const [v, setV] = useState("");
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/85 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="ng-t">
      <form className="card viewfinder viewfinder-in w-full max-w-sm p-7 text-ink" style={{ ["--vf-size" as string]: "22px", ["--vf-width" as string]: "2px" }}
        onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v.trim().slice(0, 80)); }}>
        {agency.logo_url
          ? <img src={agency.logo_url} alt={agency.name} className="mb-4 h-7 w-auto" referrerPolicy="no-referrer" />
          : <p className="mb-2 text-xs font-bold text-mute">{agency.name}</p>}
        <p className="text-xs font-bold text-accent">{client}</p>
        <h2 id="ng-t" className="title-wide mt-1 text-[24px]">Olá! Como podemos te chamar?</h2>
        <p className="mt-2 text-sm text-mute">Seu nome aparece para a equipe junto com as aprovações e pedidos de ajuste.</p>
        <input autoFocus className="field mt-4" placeholder="Seu nome" value={v} onChange={(e) => setV(e.target.value)} aria-label="Seu nome" maxLength={80} />
        <button className="btn-pri mt-4 min-h-11 w-full" disabled={!v.trim()}>Ver o planejamento</button>
      </form>
    </div>
  );
}

/* ---------- Cronograma para aprovação: só texto, item por item ---------- */
function PlanReview({ data, token, who, readOnly, onDone }: { data: Data; token: string; who: string; readOnly: boolean; onDone: () => Promise<void> }) {
  const posts = [...data.posts].sort((a, b) => (a.scheduled_at || "9").localeCompare(b.scheduled_at || "9") || a.number - b.number);
  const ok = posts.filter((p) => p.plan_approval === "aprovado").length;
  const adj = posts.filter((p) => p.plan_approval === "ajuste").length;
  const pend = posts.length - ok - adj;
  const done = data.delivery.plan_status === "aprovado";
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // abre "próximos passos" quando o cliente termina de aprovar (não ao reabrir o link já aprovado)
  const [next, setNext] = useState(false);
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current && !readOnly) setNext(true);
    wasDone.current = done;
  }, [done, readOnly]);
  const all = async () => {
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("approve_plan", { token, who: who || null });
    setBusy(false); setConfirm(false);
    if (error) setErr("Não foi possível enviar. Recarregue a página e tente de novo."); else await onDone();
  };
  const weeks = useMemo(() => {
    const m = new Map<string, P[]>();
    posts.forEach((p) => { const k = p.scheduled_at ? mondayOf(dayKey(p.scheduled_at)) : "sem"; m.set(k, [...(m.get(k) || []), p]); });
    return [...m.entries()];
  }, [posts]);

  return (
    <>
      {done ? (
        <div className="card mb-8 border-ok/40 p-5">
          <p className="text-lg font-bold text-ok">Cronograma aprovado ✓</p>
          <p className="mt-1 text-sm text-mute">{data.agency.name} já começou a produção. Quando o conteúdo estiver pronto, você recebe o link para a aprovação final.</p>
          <button className="btn mt-3" onClick={() => setNext(true)}>{posts.some((p) => p.kind === "reels") ? "Agendar gravação e ver próximos passos" : "Ver os próximos passos"}</button>
        </div>
      ) : (
        <div className="mb-8">
          <p className="text-[15px] leading-relaxed text-ink/90">Confira o planejamento do mês antes da produção. Aprove cada conteúdo ou peça ajuste dizendo o que mudar. <span className="text-mute">Ainda não há vídeos nem artes: isso vem depois.</span></p>
          <p className="num mt-3 text-sm"><b className="text-ok">{ok} aprovados</b> · <b className={adj ? "text-warn" : "text-mute"}>{adj} com ajuste</b> · <span className="text-mute">{pend} para ver</span></p>
        </div>
      )}
      {readOnly && <p className="mb-6 rounded-lg border border-line p-3 text-sm text-mute">Você está vendo como a equipe. O cliente vê esta mesma tela, com os botões Aprovar e Pedir ajuste ativos em cada conteúdo.</p>}
      <nav aria-label="Conteúdos do mês" className="card mb-10 p-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-mute">Neste cronograma</p>
        <ol className="mt-2 grid gap-1 sm:grid-cols-2">
          {posts.map((p) => (
            <li key={p.id}>
              <a href={`#plano-${p.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-paper">
                <span className={`size-2 shrink-0 rounded-full ${p.plan_approval === "aprovado" ? "bg-ok" : p.plan_approval === "ajuste" ? "bg-warn" : "border border-mute"}`} />
                <span className="shrink-0 text-xs font-bold text-mute">{KIND_LABEL[p.kind]} {p.number}</span>
                <span className="truncate">{p.title || ""}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="grid gap-10">
        {weeks.map(([w, ps], i) => (
          <section key={w}>
            <h3 className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2.5 text-[17px] font-extrabold tracking-tight">
              <span className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-accent" />{w === "sem" ? "Sem data definida" : `Semana ${i + 1}`}</span>
              {w !== "sem" && <span className="num text-xs font-semibold text-mute">{ddmm(w)} a {ddmm(addDays(w, 6))}</span>}
            </h3>
            <div className="mt-4 grid gap-5">
              {ps.map((p) => <PlanItem key={p.id} p={p} token={token} who={who} readOnly={readOnly} onDone={onDone} />)}
            </div>
          </section>
        ))}
      </div>
      {!readOnly && !done && pend > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#0f0d0c]/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <p className="num min-w-0 flex-1 text-sm"><b>{ok}</b> de {posts.length} aprovados</p>
            {confirm ? (
              <>
                <button className="btn" onClick={() => setConfirm(false)} disabled={busy}>Voltar</button>
                <button className="btn-pri" onClick={all} disabled={busy}>{busy ? "Enviando…" : `Aprovar ${pend}`}</button>
              </>
            ) : (
              <button className="btn-pri" onClick={() => setConfirm(true)}>{pend === 1 ? "Aprovar o que falta" : `Aprovar os ${pend} que faltam`}</button>
            )}
          </div>
          {confirm && <p className="mx-auto mt-2 max-w-3xl text-xs text-mute">Você vai aprovar {pend} conteúdo{pend > 1 ? "s" : ""} do jeito que estão.{adj ? ` Os ${adj} com ajuste continuam com a equipe.` : ""}</p>}
          {err && <p className="mx-auto mt-2 max-w-3xl text-sm text-bad" role="alert">{err}</p>}
        </div>
      )}
      {next && <NextSteps posts={posts} agency={data.agency.name} client={data.client.name} title={data.delivery.title} token={token} who={who} readOnly={readOnly} onClose={() => setNext(false)} />}
    </>
  );
}

/** Tela depois do cronograma aprovado: o que acontece agora, em linguagem do cliente. */
function NextSteps({ posts, agency, client, title, token, who, readOnly, onClose }: { posts: P[]; agency: string; client: string; title: string; token: string; who: string; readOnly: boolean; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const n = (k: Kind) => posts.filter((p) => p.kind === k).length;
  const videos = n("reels"), arts = n("carrossel") + n("estatico");
  const plural = (q: number, one: string, many: string) => `${q} ${q === 1 ? one : many}`;
  const steps = [
    ...(videos ? [{ t: "Gravação", d: `${plural(videos, "vídeo para gravar", "vídeos para gravar")}.`, rec: true }] : []),
    { t: videos && arts ? "Edição e artes" : videos ? "Edição" : "Criação das artes", d: [videos ? plural(videos, "vídeo editado", "vídeos editados") : "", arts ? plural(arts, "arte criada", "artes criadas") : ""].filter(Boolean).join(" e ") + " a partir do que você aprovou." },
    { t: "Revisão da equipe", d: `${agency} confere tudo antes de te mostrar.` },
    { t: "Sua aprovação final", d: "Você recebe um link igual a este, agora com os vídeos e artes prontos, para aprovar ou pedir ajuste." },
    { t: "Agendamento", d: "Com tudo aprovado, os posts são agendados nas datas do cronograma." },
  ];
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Próximos passos">
      <div className="card max-h-[90vh] w-full max-w-lg overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm font-semibold text-ok">Cronograma aprovado ✓</p>
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight">Obrigado! Agora é com a gente.</h2>
        <p className="mt-2 text-[15px] text-mute">Veja o que acontece a partir de agora:</p>
        <ol className="mt-5 grid gap-4">
          {steps.map((s, i) => (
            <li key={s.t} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3">
              <span className={`grid size-8 place-items-center rounded-full text-sm font-bold ${i === 0 ? "bg-accent text-black" : "bg-paper text-mute"}`}>{i + 1}</span>
              <div>
                <p className="font-bold">{s.t}{i === 0 && <span className="ml-2 text-xs font-semibold text-accent">próximo passo</span>}</p>
                <p className="mt-0.5 text-sm text-ink/80">{s.d}</p>
                {"rec" in s && <RecordingPicker token={token} who={who} client={client} title={title} readOnly={readOnly} />}
              </div>
            </li>
          ))}
        </ol>
        <button className="btn-pri mt-6 w-full" onClick={onClose}>Entendi</button>
      </div>
    </div>
  );
}

type RecInfo = { whatsapp: string | null; booked: (Slot & { status: "reservado" | "confirmado" }) | null; free: Slot[] };

/** Escolher horário de gravação na agenda única da agência (só horários livres). */
function RecordingPicker({ token, who, client, title, readOnly }: { token: string; who: string; client: string; title: string; readOnly: boolean }) {
  const [info, setInfo] = useState<RecInfo | null | undefined>(undefined);
  const [pick, setPick] = useState<Slot | null>(null);
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = async () => {
    const { data, error } = await supabase.rpc("get_public_recording", { token });
    setInfo(error ? null : (data as RecInfo));
  };
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  if (info === undefined) return <p className="mt-2 text-sm text-mute">Carregando horários…</p>;
  if (info === null) return <p className="mt-1 text-sm text-ink/80">A equipe vai combinar com você o melhor dia e horário.</p>;
  const label = (s: Slot) => `${WEEKDAYS[weekdayOf(dayKey(s.starts_at))]} ${ddmm(dayKey(s.starts_at))}, ${rangeLabel(s)}${s.place ? ` · ${s.place}` : ""}`;
  const wa = info.whatsapp ? waLink(info.whatsapp, `Olá! Aqui é ${who || "o cliente"} (${client}). Aprovei o cronograma de ${title} e quero falar sobre a gravação.`) : null;
  const book = async () => {
    if (!pick) return;
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("book_recording", { token, slot: pick.id, note: note.trim() || null, who: who || null });
    setBusy(false);
    if (error) { setErr(error.message.includes("livre") ? "Esse horário acabou de ser escolhido. Escolha outro." : "Não foi possível reservar. Tente de novo."); setPick(null); await load(); return; }
    setPick(null); setChanging(false); setNote(""); await load();
  };
  const cancel = async () => {
    if (!window.confirm("Cancelar este horário? Ele volta a ficar livre.")) return;
    setBusy(true);
    await supabase.rpc("cancel_recording", { token, who: who || null });
    setBusy(false); await load();
  };
  const b = info.booked;
  const showPicker = !readOnly && (!b || (changing && b.status === "reservado"));
  return (
    <div className="mt-3 rounded-xl border border-line p-3">
      {b && (
        <div>
          <p className="text-sm"><b>Sua gravação:</b> {label(b)}</p>
          <p className={`mt-0.5 text-xs font-semibold ${b.status === "confirmado" ? "text-ok" : "text-warn"}`}>{b.status === "confirmado" ? "Confirmada pela equipe ✓" : "Reservada · aguardando a equipe confirmar"}</p>
          {b.status === "reservado" && !readOnly && !changing && (
            <div className="mt-2 flex gap-3 text-sm font-semibold">
              <button className="text-accent" onClick={() => setChanging(true)}>Trocar horário</button>
              <button className="text-mute hover:text-ink" onClick={cancel} disabled={busy}>Cancelar</button>
            </div>
          )}
        </div>
      )}
      {showPicker && (
        info.free.length ? (
          <div className={b ? "mt-3 border-t border-line pt-3" : ""}>
            <p className="text-sm font-semibold">{b ? "Escolha o novo horário" : "Escolha um horário para a gravação"}</p>
            <div className="mt-2 grid max-h-64 gap-3 overflow-y-auto pr-1">
              {byDay(info.free).map(([d, ss]) => (
                <div key={d}>
                  <p className="text-xs font-bold text-mute">{WEEKDAYS[weekdayOf(d)]}, {ddmm(d)}</p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {ss.map((s) => (
                      <button key={s.id} onClick={() => setPick(s)} aria-pressed={pick?.id === s.id}
                        className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${pick?.id === s.id ? "border-accent bg-accent text-black" : "border-line hover:border-ink"}`}>
                        {rangeLabel(s)}{s.place ? <span className="ml-1 font-normal opacity-70">· {s.place}</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {pick && (
              <div className="mt-3">
                <input className="field" placeholder="Observação (opcional): endereço, quem vai gravar…" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                <button className="btn-pri mt-2 w-full" onClick={book} disabled={busy}>{busy ? "Reservando…" : `Reservar ${label(pick)}`}</button>
              </div>
            )}
            {changing && <button className="mt-2 text-sm font-semibold text-mute" onClick={() => { setChanging(false); setPick(null); }}>Manter o horário atual</button>}
          </div>
        ) : <p className="text-sm text-mute">{b ? "Não há outros horários livres agora." : "A equipe ainda não abriu horários de gravação."} {wa ? "Fale com a gente pelo WhatsApp." : "A equipe vai combinar com você."}</p>
      )}
      {readOnly && !b && <p className="text-sm text-mute">O cliente escolhe aqui um horário livre da agenda de gravação ({info.free.length} livre{info.free.length === 1 ? "" : "s"} agora).</p>}
      {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}
      {wa && <a className="btn mt-3 inline-flex" href={wa} target="_blank" rel="noopener">Falar com a equipe no WhatsApp</a>}
    </div>
  );
}

const KIND_TONE: Record<Kind, string> = { reels: "bg-[#c084fc]", carrossel: "bg-[#60a5fa]", estatico: "bg-[#fbbf24]" };

/** Texto longo legível: parágrafos separados, corta em 5 linhas com "ler tudo". */
function ReadBlock({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 320 || text.split("\n").length > 6;
  return (
    <section className="mt-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-mute">{label}</p>
      <div className={`relative mt-1.5 ${long && !open ? "max-h-[8.5rem] overflow-hidden" : ""}`}>
        <p className="whitespace-pre-line text-[16px] leading-7 text-ink/90">{text}</p>
        {long && !open && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-card to-transparent" />}
      </div>
      {long && <button className="mt-1 text-sm font-semibold text-accent" onClick={() => setOpen(!open)}>{open ? "Mostrar menos" : `Ler ${label.toLowerCase()} completa`}</button>}
    </section>
  );
}

function PlanItem({ p, token, who, readOnly, onDone }: { p: P; token: string; who: string; readOnly: boolean; onDone: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const act = async (decision: "aprovado" | "ajuste" | "pendente") => {
    if (readOnly) return;
    if (decision === "ajuste" && !note.trim()) { setErr("Escreva o que precisa mudar."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("review_plan", { token, post: p.id, decision, note: decision === "ajuste" ? note.trim() : null, who: who || null });
    setBusy(false);
    if (error) { setErr("Não foi possível enviar. Recarregue a página e tente de novo."); return; }
    setAsking(false); setNote("");
    await onDone();
  };
  const ring = p.plan_approval === "aprovado" ? "border-ok/50" : p.plan_approval === "ajuste" ? "border-warn/60" : "";
  return (
    <article id={`plano-${p.id}`} className={`card scroll-mt-24 overflow-hidden ${ring}`}>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 sm:px-6">
        <span className={`size-2 rounded-full ${KIND_TONE[p.kind]}`} />
        <span className="text-xs font-bold uppercase tracking-[0.08em]">{KIND_LABEL[p.kind]} {p.number}</span>
        {p.scheduled_at && <span className="num text-xs text-mute">· {WEEKDAYS[weekdayOf(dayKey(p.scheduled_at))]} {ddmm(dayKey(p.scheduled_at))}, {fmtTime(p.scheduled_at)}</span>}
        <span className="ml-auto">
          {p.plan_approval === "aprovado" && <span className="chip bg-ok/15 text-ok">✓ Aprovado</span>}
          {p.plan_approval === "ajuste" && <span className="chip bg-warn/15 text-warn">Ajuste pedido</span>}
        </span>
      </div>
      <div className="px-4 pb-5 pt-4 sm:px-6">
        <h4 className="text-[20px] font-extrabold leading-snug tracking-tight">{p.title?.trim() || `${KIND_LABEL[p.kind]} ${p.number}`}</h4>
        {p.caption?.trim() && <ReadBlock label="Legenda" text={p.caption} />}
        {p.script?.trim() && <ReadBlock label="Roteiro" text={p.script} />}
        {!p.caption?.trim() && !p.script?.trim() && <p className="mt-3 text-sm text-mute">Sem legenda ou roteiro escrito ainda.</p>}
        {p.plan_approval === "ajuste" && p.plan_note && <p className="mt-4 rounded-lg bg-warn/10 p-3 text-sm"><b>Pedido de ajuste:</b> {p.plan_note}</p>}

        {p.plan_approval === "pendente" ? (
          asking ? (
            <div className="mt-5">
              <label className="label" htmlFor={`n-${p.id}`}>O que precisa mudar neste conteúdo?</label>
              <textarea id={`n-${p.id}`} autoFocus className="field min-h-24" maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setErr(""); }} placeholder="Ex.: trocar o tema, ajustar a legenda, mudar a data" />
              <div className="mt-2 flex gap-2">
                <button className="btn" onClick={() => { setAsking(false); setErr(""); }} disabled={busy}>Cancelar</button>
                <button className="btn-pri" onClick={() => act("ajuste")} disabled={busy}>{busy ? "Enviando…" : "Enviar pedido"}</button>
              </div>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-2 border-t border-line pt-4 sm:flex sm:justify-end">
              <button className="btn min-h-11" onClick={() => setAsking(true)} disabled={busy || readOnly}>Pedir ajuste</button>
              <button className="btn-pri min-h-11 bg-ok text-[#04140c]" onClick={() => act("aprovado")} disabled={busy || readOnly}>{busy ? "Enviando…" : "Aprovar"}</button>
            </div>
          )
        ) : (
          <div className="mt-4 flex justify-end"><button className="text-sm font-semibold text-mute hover:text-ink disabled:opacity-50" onClick={() => act("pendente")} disabled={busy || readOnly}>Desfazer</button></div>
        )}
        {readOnly && p.plan_approval === "pendente" && !asking && <p className="mt-2 text-right text-xs text-mute">Prévia da equipe: só o cliente aprova ou pede ajuste.</p>}
        {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}
      </div>
    </article>
  );
}
