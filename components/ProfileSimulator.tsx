"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import ReelPlayer from "@/components/ReelPlayer";
import type { Client, Delivery, Post } from "@/lib/supabase";
import { KIND_LABEL, coverOf, folderUrl, thumb, viewUrl } from "@/lib/drive";
import { WEEKDAYS, ddmm, dayKey, fmtDate, fmtTime, weekdayOf } from "@/lib/dates";
import {
  SIM_STATUS, applyOrder, moveItem, movedCount, photoUrl, prettyLink, publishedBy, safeHref, scheduleOrder, simStatus,
  type ProfileSim, type SimStatus,
} from "@/lib/simulador";

type Item = { p: Post; s: SimStatus; delivery?: Delivery };
const PAGE = 60;

/**
 * Simulador de Perfil: prévia visual do Instagram do cliente com os posts do AprovaPro.
 * Não fala com a Meta e não muda datas: a ordem arrastada aqui é só visual.
 */
export default function ProfileSimulator({ client, posts, deliveries, onSave, readOnly = false, onOpenPost }: {
  client: Client;
  posts: Post[];
  deliveries: Delivery[];
  onSave?: (sim: ProfileSim) => Promise<string | null>; // devolve a mensagem de erro, se houver
  readOnly?: boolean; // link do cliente: só visualiza, sem editar cabeçalho nem reorganizar
  onOpenPost?: (id: string) => boolean; // devolve true se quem usa abriu o post (ex.: janela de aprovação do link)
}) {
  const sim: ProfileSim = client.profile_sim || {};
  const byId = useMemo(() => Object.fromEntries(deliveries.map((d) => [d.id, d])), [deliveries]);
  const base = useMemo(() => scheduleOrder(posts), [posts]);
  const shownAll = useMemo(() => applyOrder(base, sim.order), [base, sim.order]);

  const [hide, setHide] = useState<Partial<Record<SimStatus, boolean>>>({});
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState(false);
  const [organizing, setOrganizing] = useState<Post[] | null>(null);
  const [scheduleView, setScheduleView] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const source = organizing ?? (scheduleView ? base : shownAll);
  const items: Item[] = source
    .map((p) => ({ p, s: simStatus(p, byId[p.delivery_id]?.status), delivery: byId[p.delivery_id] }))
    .filter((x) => organizing || !hide[x.s]);
  const visible = organizing ? items : items.slice(0, limit);
  const moved = movedCount(base, shownAll);
  const allCounts = source.reduce<Partial<Record<SimStatus, number>>>((a, p) => { const s = simStatus(p, byId[p.delivery_id]?.status); return { ...a, [s]: (a[s] || 0) + 1 }; }, {});

  const save = async (next: ProfileSim, ok: string) => {
    if (!onSave) return false;
    const err = await onSave(next);
    setMsg(err || ok);
    setTimeout(() => setMsg(""), 4000);
    return !err;
  };
  const saveOrder = async () => {
    if (!organizing) return;
    const same = organizing.every((p, i) => base[i]?.id === p.id);
    if (await save({ ...sim, order: same ? [] : organizing.map((p) => p.id) }, "Ordem visual salva. Nenhuma data foi alterada.")) setOrganizing(null);
  };
  const resetOrder = async () => { await save({ ...sim, order: [] }, "Grade voltou para a ordem do cronograma."); setOrganizing(null); };

  const name = sim.name?.trim() || client.name;
  const handle = (client.handle || client.name).replace(/^@/, "").toLowerCase().replace(/\s+/g, "");
  const photo = photoUrl(sim.photo) || client.avatar_url;
  const openIdx = open ? items.findIndex((x) => x.p.id === open) : -1;

  return (
    <div className="mt-6">
      {/* Aviso fixo: isto é prévia */}
      <div className="card flex flex-wrap items-start gap-3 border-warn/40 bg-warn/5 p-3.5 text-sm">
        <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-warn text-xs font-black text-[#1a0f02]">!</span>
        <p className="min-w-0 flex-1 text-ink/90">
          <b>Prévia, não é o perfil real.</b> Nada aqui muda o Instagram. Posts feitos direto no Instagram, fixados e stories não aparecem,
          então a grade real pode ficar diferente. Só conta como <b>Publicado</b> o que teve a publicação confirmada.
        </p>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,470px)_minmax(0,1fr)]">
        {/* Perfil */}
        <div className="card mx-auto w-full max-w-[470px] overflow-hidden">
          <div className="flex items-center gap-5 px-5 pb-3 pt-6">
            <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full text-3xl font-bold text-white ring-2 ring-line ring-offset-2 ring-offset-card" style={{ background: client.color }}>
              {photo ? <img src={photo} alt="" className="size-full object-cover" referrerPolicy="no-referrer" /> : client.name.trim()[0]}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold">{handle}</p>
              <p className="mt-1 text-sm text-mute"><b className="num text-ink">{items.length}</b> publicações na prévia</p>
            </div>
          </div>
          <div className="px-5 pb-4 text-sm leading-snug">
            <p className="font-bold">{name}</p>
            {sim.category && <p className="text-mute">{sim.category}</p>}
            {sim.bio ? <p className="whitespace-pre-line">{sim.bio}</p> : readOnly ? null : <button className="text-mute underline hover:text-ink" onClick={() => setEditing(true)}>+ Adicionar bio</button>}
            {sim.link && <a href={safeHref(sim.link)} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-400 hover:underline">🔗 {prettyLink(sim.link)}</a>}
          </div>
          {!readOnly && <div className="flex gap-2 px-5 pb-4">
            <button className="btn h-8 min-h-8 flex-1 text-xs" onClick={() => setEditing(true)}>Editar cabeçalho</button>
            {!organizing
              ? <button className="btn h-8 min-h-8 flex-1 text-xs" onClick={() => { setScheduleView(false); setOrganizing(shownAll); }} disabled={!posts.length}>Organizar grade</button>
              : <button className="btn h-8 min-h-8 flex-1 text-xs" onClick={() => setOrganizing(null)}>Cancelar</button>}
          </div>}

          <div className="flex justify-center border-t border-line text-xs font-semibold tracking-widest text-mute">
            <span className="-mt-px border-t-2 border-accent py-3 text-ink">PUBLICAÇÕES</span>
          </div>

          {organizing && (
            <div className="border-t border-line bg-paper px-4 py-3 text-sm">
              <p className="font-semibold">Arraste os posts (ou toque em um e depois no lugar de destino).</p>
              <p className="mt-0.5 text-mute">É só visual: datas, horários e agendamentos continuam iguais.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className="btn-pri h-8 min-h-8 text-xs" onClick={saveOrder}>Salvar ordem visual</button>
                {(moved > 0 || organizing.some((p, i) => base[i]?.id !== p.id)) && <button className="btn h-8 min-h-8 text-xs" onClick={() => setOrganizing(base)}>Voltar à ordem do cronograma</button>}
              </div>
            </div>
          )}
          {!readOnly && !organizing && moved > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-paper px-4 py-2.5 text-xs">
              <span className="min-w-0 flex-1 text-mute">
                {scheduleView ? "Mostrando a ordem do cronograma (pelas datas)." : <>Grade reorganizada à mão: <b className="text-ink">{moved}</b> post{moved > 1 ? "s" : ""} fora da ordem das datas. As datas não mudaram.</>}
              </span>
              <button className="font-semibold underline" onClick={() => setScheduleView(!scheduleView)}>{scheduleView ? "Ver ordem visual" : "Ver ordem do cronograma"}</button>
              {!scheduleView && <button className="font-semibold text-bad underline" onClick={resetOrder}>Desfazer</button>}
            </div>
          )}

          {posts.length === 0 ? (
            <p className="border-t border-line p-8 text-center text-sm text-mute">Nenhum post ainda. Os posts das entregas deste cliente aparecem aqui.</p>
          ) : (
            <Grid items={visible} color={client.color} organizing={organizing} setOrganizing={setOrganizing} onOpen={(id) => { if (!onOpenPost?.(id)) setOpen(id); }} />
          )}
          {!organizing && items.length > visible.length && (
            <button className="w-full border-t border-line py-3 text-sm font-semibold hover:bg-paper" onClick={() => setLimit(limit + PAGE)}>
              Mostrar mais ({items.length - visible.length})
            </button>
          )}
        </div>

        {/* Lateral: legenda e filtros */}
        <aside className="grid content-start gap-4">
          <section className="card p-4">
            <h2 className="font-bold">Status na grade</h2>
            <p className="mt-0.5 text-xs text-mute">Toque para esconder ou mostrar.</p>
            <ul className="mt-3 grid gap-1">
              {(Object.keys(SIM_STATUS) as SimStatus[]).filter((k) => !readOnly || allCounts[k]).map((k) => (
                <li key={k}>
                  <button disabled={!!organizing} onClick={() => setHide({ ...hide, [k]: !hide[k] })} aria-pressed={!hide[k]}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-paper disabled:hover:bg-transparent ${hide[k] ? "opacity-40" : ""}`}>
                    <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${SIM_STATUS[k].dot}`} />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-2 text-sm font-semibold"><span>{SIM_STATUS[k].t}</span><span className="num text-mute">{allCounts[k] || 0}</span></span>
                      <span className="block text-xs text-mute">{SIM_STATUS[k].hint}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {Object.values(hide).some(Boolean) && <button className="mt-2 text-xs font-semibold underline" onClick={() => setHide({})}>Mostrar todos</button>}
          </section>
          <section className="card p-4 text-sm text-mute">
            <h2 className="font-bold text-ink">Como funciona</h2>
            <ul className="mt-2 grid list-disc gap-1 pl-4">
              {readOnly ? <>
                <li>Mostra como o perfil deve ficar com os conteúdos planejados, antes de serem publicados.</li>
                <li>Toque num post para ver a arte, a legenda, a data e o status.</li>
              </> : <>
              <li>A grade segue as datas do cronograma: o post mais novo fica em cima, sem data fica no topo.</li>
              <li>Organizar a grade serve para testar a composição. Para mudar a data de um post, mude na entrega.</li>
              <li>O cabeçalho é preenchido à mão, sem depender do Instagram.</li>
              </>}
            </ul>
          </section>
          {msg && <p role="status" className="card p-3 text-sm font-semibold">{msg}</p>}
        </aside>
      </div>

      {editing && <EditHeader sim={sim} client={client} onClose={() => setEditing(false)} onSave={async (n) => { if (await save({ ...n, order: sim.order }, "Cabeçalho salvo.")) setEditing(false); }} />}
      {openIdx >= 0 && (
        <Viewer item={items[openIdx]} color={client.color} position={openIdx + 1} readOnly={readOnly}
          onClose={() => setOpen(null)}
          prev={openIdx > 0 ? () => setOpen(items[openIdx - 1].p.id) : undefined}
          next={openIdx < items.length - 1 ? () => setOpen(items[openIdx + 1].p.id) : undefined} />
      )}
    </div>
  );
}

/* ---------- Grade ---------- */
const IcReel = () => (
  <svg viewBox="0 0 24 24" className="size-[18px] drop-shadow" fill="none" stroke="#fff" strokeWidth="2"><rect x="2.5" y="2.5" width="19" height="19" rx="5" /><path d="M2.5 8h19M9 2.5l3 5.5M15 2.5l3 5.5" /><path d="M10 11.5v6l5-3z" fill="#fff" stroke="none" /></svg>
);
const IcCar = () => (
  <svg viewBox="0 0 24 24" className="size-[18px] drop-shadow" fill="#fff"><path d="M8 2h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z" /><path d="M3 7v12a2 2 0 0 0 2 2h12" fill="none" stroke="#fff" strokeWidth="2" /></svg>
);

function Grid({ items, color, organizing, setOrganizing, onOpen }: {
  items: Item[]; color: string; organizing: Post[] | null; setOrganizing: (p: Post[]) => void; onOpen: (id: string) => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const move = (from: number, to: number) => { if (organizing && from !== to) setOrganizing(moveItem(organizing, from, to)); };
  useEffect(() => { if (!organizing) setPicked(null); }, [organizing]);

  return (
    <div className="grid grid-cols-3 gap-0.5 border-t border-line bg-line">
      {items.map(({ p, s }, i) => {
        const cv = coverOf(p);
        const pub = s === "publicado";
        return (
          <button
            key={p.id}
            draggable={!!organizing}
            onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; }}
            onDragOver={(e) => { if (drag == null) return; e.preventDefault(); setOver(i); }}
            onDragLeave={() => setOver((o) => (o === i ? null : o))}
            onDrop={(e) => { e.preventDefault(); if (drag != null) move(drag, i); setDrag(null); setOver(null); }}
            onDragEnd={() => { setDrag(null); setOver(null); }}
            onClick={() => {
              if (!organizing) return onOpen(p.id);
              if (picked == null) setPicked(i);
              else { move(picked, i); setPicked(null); }
            }}
            aria-label={`${KIND_LABEL[p.kind]} ${p.number}${p.title ? ` · ${p.title}` : ""} · ${SIM_STATUS[s].t}${organizing ? ` · posição ${i + 1}` : ""}`}
            className={`group relative aspect-[3/4] overflow-hidden bg-paper text-left ${organizing ? "cursor-grab active:cursor-grabbing" : ""} ${drag === i ? "opacity-40" : ""} ${over === i && drag !== i ? "ring-2 ring-inset ring-accent" : ""} ${picked === i ? "ring-4 ring-inset ring-accent" : ""}`}
          >
            {cv
              ? <img src={thumb(cv, 500)} alt="" draggable={false} className={`size-full object-cover ${pub ? "" : "saturate-[.92]"}`} referrerPolicy="no-referrer" loading="lazy" />
              : <span className="grid size-full place-items-center p-2 text-center text-[11px] font-bold text-white" style={{ background: color }}>{KIND_LABEL[p.kind]} {p.number}<br />{p.title}<br /><span className="font-semibold opacity-80">sem arte ainda</span></span>}
            <span className="absolute right-1.5 top-1.5">{p.kind === "reels" ? <IcReel /> : p.kind === "carrossel" ? <IcCar /> : null}</span>
            {/* status: faixa embaixo, sempre visível, para não confundir prévia com post publicado */}
            <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-1.5 pb-1 pt-4 text-[10px] font-bold leading-tight text-white">
              <span className={`size-2 shrink-0 rounded-full ${SIM_STATUS[s].dot}`} />
              <span className="min-w-0 truncate">{SIM_STATUS[s].short}</span>
              {p.scheduled_at && <span className="num ml-auto shrink-0 font-semibold opacity-80">{ddmm(dayKey(p.scheduled_at))}</span>}
            </span>
            {organizing && <span className="num absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-black/75 text-[11px] font-bold text-white">{i + 1}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Visualização individual ---------- */
function Viewer({ item, color, position, readOnly, onClose, prev, next }: {
  item: Item; color: string; position: number; readOnly?: boolean; onClose: () => void; prev?: () => void; next?: () => void;
}) {
  const { p, s, delivery } = item;
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [ratio, setRatio] = useState(4 / 5); // proporção real da 1ª lâmina: a caixa fica do tamanho do post
  useEffect(() => {
    setI(0); setRatio(4 / 5); ref.current?.scrollTo({ left: 0 });
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && prev) prev();
      if (e.key === "ArrowRight" && next) next();
    };
    window.addEventListener("keydown", k); document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [p.id, onClose, prev, next]);
  const slides = p.kind === "carrossel" ? p.media : [];
  const go = (n: number) => { const el = ref.current; if (!el) return; el.scrollTo({ left: Math.max(0, Math.min(slides.length - 1, n)) * el.clientWidth, behavior: "smooth" }); };
  const drive = p.video_id ? viewUrl(p.video_id) : p.folder_id ? folderUrl(p.folder_id) : p.media[0] ? viewUrl(p.media[0].id) : null;
  const by = publishedBy(p);
  const st = SIM_STATUS[s];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-label="Post do simulador">
      <div className="card grid max-h-full w-full max-w-lg overflow-y-auto md:w-auto md:max-w-[calc(100vw-1.5rem)] md:grid-cols-[auto_340px] md:overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="relative grid place-items-center overflow-hidden">
          {p.kind === "reels" && p.video_id ? (
            <ReelPlayer key={p.video_id} id={p.video_id} title={p.title || "Reels"} mobile={false} className="aspect-[9/16] w-full bg-black md:h-[min(78vh,720px)] md:w-auto" />
          ) : slides.length ? (
            <>
              <div ref={ref} style={{ aspectRatio: ratio }} className="flex w-full max-h-[78vh] snap-x md:h-[min(78vh,720px)] md:w-auto snap-mandatory overflow-x-auto [scrollbar-width:none]" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
                {slides.map((m, j) => <img key={m.id} src={thumb(m.id, 1400)} alt={m.name} className="size-full shrink-0 snap-center object-cover" referrerPolicy="no-referrer"
                  onLoad={j === 0 ? (e) => { const t = e.currentTarget; if (t.naturalWidth && t.naturalHeight) setRatio(t.naturalWidth / t.naturalHeight); } : undefined} />)}
              </div>
              {slides.length > 1 && (
                <>
                  <button aria-label="Lâmina anterior" onClick={() => go(i - 1)} className="absolute left-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/75 text-lg font-bold text-white ring-1 ring-white/20">‹</button>
                  <button aria-label="Próxima lâmina" onClick={() => go(i + 1)} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/75 text-lg font-bold text-white ring-1 ring-white/20">›</button>
                  <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">{slides.map((_, j) => <span key={j} className={`size-1.5 rounded-full ${j === i ? "bg-accent" : "bg-white/40"}`} />)}</span>
                </>
              )}
            </>
          ) : coverOf(p) ? (
            <img src={thumb(coverOf(p)!, 1400)} alt="" className="block h-auto max-h-[70dvh] w-full object-contain md:max-h-[min(78vh,720px)] md:w-auto md:max-w-[min(60vw,720px)]" referrerPolicy="no-referrer" />
          ) : (
            <div className="grid aspect-[4/5] w-full place-items-center p-10 md:h-[min(78vh,720px)] md:w-auto text-center text-sm font-semibold text-white" style={{ background: color }}>
              {p.kind === "reels" ? "Vídeo ainda em produção." : "Arte ainda em produção."}
            </div>
          )}
        </div>

        <div className="flex flex-col p-5 md:max-h-[78vh] md:overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="num text-xs font-bold text-accent">{KIND_LABEL[p.kind]} {p.number} · posição {position} na grade</p>
              {p.title && <h3 className="mt-1 text-lg font-bold leading-snug">{p.title}</h3>}
            </div>
            <button onClick={onClose} aria-label="Fechar" className="-mr-1 grid size-9 shrink-0 place-items-center rounded-full text-2xl text-mute hover:bg-paper hover:text-ink">×</button>
          </div>

          <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-mute">Status</dt>
            <dd><span className={`chip ${st.chip}`}>{st.t}</span><span className="mt-1 block text-xs text-mute">{by === "manual" ? "Marcado como postado pela equipe." : by === "integracao" && p.published_at ? `Confirmado pela integração em ${fmtDate(p.published_at, true)}.` : st.hint}</span></dd>
            <dt className="text-mute">Previsto</dt>
            <dd className="num">{p.scheduled_at ? `${WEEKDAYS[weekdayOf(dayKey(p.scheduled_at))]}, ${ddmm(dayKey(p.scheduled_at))} às ${fmtTime(p.scheduled_at)}` : <span className="text-warn">sem data</span>}</dd>
            <dt className="text-mute">Formato</dt>
            <dd>{p.kind === "reels" ? "Reels" : p.kind === "carrossel" ? `Carrossel · ${p.media.length} lâmina${p.media.length === 1 ? "" : "s"}` : "Post estático"}</dd>
            {delivery && <><dt className="text-mute">Entrega</dt><dd className="truncate">{delivery.title}</dd></>}
          </dl>

          {p.approval === "ajuste" && (
            <div className="mt-4 rounded-xl border border-bad/40 bg-bad/5 p-3">
              <p className="text-sm font-bold text-bad">Pedido de alteração</p>
              <p className="mt-1 whitespace-pre-line text-sm text-ink/90">{p.approval_note ? `“${p.approval_note}”` : "Sem observação escrita."}</p>
            </div>
          )}
          {p.approval !== "ajuste" && p.approval_note && (
            <div className="mt-4 rounded-xl border border-line p-3">
              <p className="text-xs font-bold text-mute">Comentário</p>
              <p className="mt-1 whitespace-pre-line text-sm">“{p.approval_note}”</p>
            </div>
          )}

          <p className="mt-4 text-xs font-bold text-mute">Legenda</p>
          {p.caption ? <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink/90">{p.caption}</p> : <p className="mt-1 text-sm text-mute">Sem legenda ainda.</p>}

          <div className="mt-auto flex flex-wrap gap-2 pt-6">
            {!readOnly && <Link href={`/entregas/${p.delivery_id}`} className="btn">Abrir na entrega</Link>}
            {drive && <a href={drive} target="_blank" rel="noopener" className="btn">Drive ↗</a>}
            <span className="ml-auto flex gap-1">
              <button className="btn px-3" aria-label="Post anterior" disabled={!prev} onClick={prev}>←</button>
              <button className="btn px-3" aria-label="Próximo post" disabled={!next} onClick={next}>→</button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Cabeçalho ---------- */
function EditHeader({ sim, client, onClose, onSave }: { sim: ProfileSim; client: Client; onClose: () => void; onSave: (s: ProfileSim) => Promise<void> }) {
  const [f, setF] = useState<ProfileSim>({ name: sim.name || "", photo: sim.photo || "", category: sim.category || "", bio: sim.bio || "", link: sim.link || "" });
  const [busy, setBusy] = useState(false);
  const badPhoto = !!f.photo?.trim() && !photoUrl(f.photo);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (badPhoto) return;
    setBusy(true);
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]).filter(([, v]) => v)) as ProfileSim;
    await onSave(clean);
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4" onClick={onClose}>
      <form className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="text-xl font-bold">Cabeçalho do perfil</h2>
        <p className="mt-1 text-sm text-mute">Preencha como está (ou vai ficar) no Instagram. Só aparece na prévia.</p>
        <label className="label mt-5" htmlFor="sn">Nome exibido</label>
        <input id="sn" className="field" placeholder={client.name} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={64} />
        <label className="label mt-4" htmlFor="sc">Categoria</label>
        <input id="sc" className="field" placeholder="Ex.: Restaurante" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} maxLength={60} />
        <label className="label mt-4" htmlFor="sb">Bio</label>
        <textarea id="sb" className="field min-h-24" value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} maxLength={150} />
        <p className="mt-1 text-right text-xs text-mute">{(f.bio || "").length}/150</p>
        <label className="label mt-2" htmlFor="sl">Link</label>
        <input id="sl" className="field" placeholder="site.com.br" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} maxLength={200} />
        <label className="label mt-4" htmlFor="sp">Foto de perfil</label>
        <input id="sp" className="field" placeholder="Link do Drive ou da imagem (vazio = foto do cliente)" value={f.photo} onChange={(e) => setF({ ...f, photo: e.target.value })} />
        {badPhoto && <p className="mt-1 text-xs font-semibold text-bad">Cole um link do Drive (arquivo) ou um endereço https de imagem.</p>}
        <p className="mt-1 text-xs text-mute">O @ vem do cadastro do cliente: @{(client.handle || "").replace(/^@/, "") || "—"}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn-pri" disabled={busy || badPhoto}>{busy ? "Salvando…" : "Salvar"}</button>
        </div>
      </form>
    </div>
  );
}
