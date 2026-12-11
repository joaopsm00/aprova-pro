"use client";
import { toTrash } from "@/lib/templates";
import Link from "next/link";
import { DateInput, TimeInput } from "@/components/DateInput";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import Shell, { eventText } from "@/components/Shell";
import DeleteButton from "@/components/Confirm";
import ImportCronograma from "@/components/ImportCronograma";
import PlanBar from "@/components/PlanBar";
import PlanTemplates from "@/components/PlanTemplates";
import DeliverySteps from "@/components/DeliverySteps";
import { currentStep, deliverySteps, type StepKey } from "@/lib/etapas";
import MentionBox, { CommentText } from "@/components/MentionBox";
import type { Mentionable } from "@/lib/mentions";
import { relTime as relT } from "@/lib/dates";
import { changedParts, reviewText, roundInfo, roundLimit } from "@/lib/rounds";
import { supabase, getMe, type Client, type Delivery, type Folders, type Kind, type Media, type Post, type Review } from "@/lib/supabase";
import { KIND_LABEL, GROUP_FIELDS, coverOf, driveLinks, folderId, folderUrl, groupsOf, isImageEntry, keepPins, linkTarget, natural, partLinks, plan, ratioIssue, readSubfolders, thumb, viewUrl, type Entry, type Group } from "@/lib/drive";
import { WEEKDAYS, weekdayOf, addDays, dayKey, ddmm, fmtDate, localParts, mondayOf, relTime, toIso } from "@/lib/dates";

const KIND_ORDER: Record<Kind, number> = { reels: 0, carrossel: 1, estatico: 2 };
const sortPosts = (a: Post, b: Post) =>
  (a.scheduled_at || "9").localeCompare(b.scheduled_at || "9") || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.number - b.number;

async function listFolder(id: string): Promise<Entry[]> {
  const { data: s } = await supabase.auth.getSession();
  const r = await fetch(`/api/drive?id=${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${s.session?.access_token || ""}` } });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Erro ao ler pasta");
  return j.files;
}

function Editor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [d, setD] = useState<Delivery | null>(null);
  const [c, setC] = useState<Client | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const postsRef = useRef<Post[]>([]);
  postsRef.current = posts;
  const [folders, setFolders] = useState<Folders>({});
  const [sync, setSync] = useState<{ busy: boolean; msg: string; notes: string[]; err?: boolean }>({ busy: false, msg: "", notes: [] });
  const [copied, setCopied] = useState(false);
  const [adding, setAdding] = useState(false);
  const [agencyRem, setAgencyRem] = useState("");
  const [agencyRounds, setAgencyRounds] = useState<number | null>(null);
  const [cards, setCards] = useState<{ id: string; post_id: string | null; delivery_id: string | null; recording_delivery_id?: string | null }[]>([]);
  const [team, setTeam] = useState<{ me: string; members: Mentionable[] }>({ me: "", members: [] });
  const [events, setEvents] = useState<{ id: string; kind: string; name: string | null; detail: string | null; created_at: string }[]>([]);
  const pending = useRef<Record<string, Partial<Post>>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [swapping, setSwapping] = useState<Post | null>(null);
  const [saving, setSaving] = useState<"" | "saving" | "saved" | "error">("");

  useEffect(() => {
    (async () => {
      const { data: del } = await supabase.from("deliveries").select("*").eq("id", id).single();
      if (!del) return;
      const { data: ev } = await supabase.from("client_events").select("id,kind,name,detail,created_at").eq("delivery_id", id).order("created_at", { ascending: false }).limit(20);
      setEvents(ev || []);
      Promise.all([getMe(), supabase.from("members").select("user_id,email,name")]).then(([u, m]) =>
        setTeam({ me: u.data.user?.id || "", members: (m.data as Mentionable[]) || [] }));
      const [cl, ps, ag] = await Promise.all([
        supabase.from("clients").select("*").eq("id", del.client_id).single(),
        supabase.from("posts").select("*").eq("delivery_id", id),
        supabase.from("agency").select("reminders,max_rounds").single(),
      ]);
      setD(del as Delivery); setFolders((del as Delivery).folders || {});
      setC(cl.data as Client); setPosts(((ps.data as Post[]) || []).sort(sortPosts));
      setAgencyRem(ag.data?.reminders || "");
      setAgencyRounds(ag.data?.max_rounds ?? null);
    })();
  }, [id]);

  const saveDelivery = async (patch: Partial<Delivery>) => {
    setD((x) => (x ? { ...x, ...patch } : x));
    await supabase.from("deliveries").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  };

  // Junta todas as mudanças pendentes e grava; salva sozinho após 1,5 s ou no botão Salvar
  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const batch = pending.current;
    pending.current = {};
    const ids = Object.keys(batch);
    if (!ids.length) { setDirty(false); return true; }
    setSaving("saving");
    const res = await Promise.all(ids.map((pid) => supabase.from("posts").update(batch[pid]).eq("id", pid)));
    const failed = ids.filter((_, i) => res[i].error);
    if (failed.length) {
      failed.forEach((pid) => { pending.current[pid] = { ...batch[pid], ...(pending.current[pid] || {}) }; });
      setSaving("error"); setDirty(true); return false;
    }
    setDirty(Object.keys(pending.current).length > 0);
    setSaving("saved"); setTimeout(() => setSaving((x) => (x === "saved" ? "" : x)), 2500);
    return true;
  };
  // conteúdo mudou depois de aprovado: volta para o cliente aprovar a nova versão
  const reopen = async (p: Post) => {
    const { error } = await supabase.from("posts").update({ approval: "pendente", approval_note: null }).eq("id", p.id);
    if (error) return;
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, approval: "pendente", approval_note: null, changed_after_approval: false } : x)));
    if (d?.status === "aprovado") await saveDelivery({ status: "enviado", approved_at: null });
  };
  // cards em Demandas ligados a esta entrega: o do cronograma e um de produção por post
  const loadCards = async () => {
    const { data: ps } = await supabase.from("posts").select("id").eq("delivery_id", id);
    const ids = ((ps as { id: string }[]) || []).map((x) => x.id);
    const sel = "id,post_id,delivery_id";
    const [a, b, c2] = await Promise.all([
      supabase.from("tasks").select(sel).eq("delivery_id", id),
      ids.length ? supabase.from("tasks").select(sel).in("post_id", ids) : Promise.resolve({ data: [] }),
      supabase.from("tasks").select("id,post_id,delivery_id,recording_delivery_id").eq("recording_delivery_id", id),
    ]);
    setCards([...((a.data as typeof cards) || []), ...((b.data as typeof cards) || []), ...((c2.data as typeof cards) || [])]);
  };
  useEffect(() => { loadCards(); }, [id, d?.plan_status]); // eslint-disable-line react-hooks/exhaustive-deps
  const patchPost = (pid: string, patch: Partial<Post>) => {
    const resort = "scheduled_at" in patch;
    setPosts((ps) => {
      const next = ps.map((p) => (p.id === pid ? { ...p, ...patch } : p));
      return resort ? next.sort(sortPosts) : next;
    });
    // ao mudar a data o card muda de lugar: rola até ele para não perder de vista
    if (resort) requestAnimationFrame(() => document.getElementById(`post-${pid}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
    pending.current[pid] = { ...(pending.current[pid] || {}), ...patch };
    setDirty(true); setSaving("");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1500);
  };
  const saveAll = async () => {
    if (!d) return;
    setSaving("saving");
    const { error } = await supabase.from("deliveries").update({ title: d.title, reminders: d.reminders || null, folders, updated_at: new Date().toISOString() }).eq("id", id);
    const ok = await flush();
    setSaving(error || !ok ? "error" : "saved");
    if (!error && ok) setTimeout(() => setSaving((x) => (x === "saved" ? "" : x)), 2500);
  };
  // Publicação no Instagram ao vivo: quando o agendador ou o botão mudam o post no banco,
  // atualiza só os campos de publicação (não mexe no que está sendo editado).
  useEffect(() => {
    // campos que mudam fora desta tela: publicação, decisões do cliente (cronograma e aprovação final)
    const LIVE = ["posted", "ig_media_id", "published_at", "publish_error", "ig_publish_state", "auto_publish", "publishing_at",
      "plan_approval", "plan_note", "plan_at", "approval", "approval_note", "adjust_count", "changed_after_approval"] as const;
    const refreshDelivery = async () => {
      const { data } = await supabase.from("deliveries").select("status,approved_at,approved_by,plan_status,plan_sent_at,plan_approved_at,plan_approved_by").eq("id", id).single();
      if (data) setD((x) => (x ? { ...x, ...(data as Partial<Delivery>) } : x));
    };
    const ch = supabase.channel(`posts-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "posts", filter: `delivery_id=eq.${id}` }, (msg) => {
        const n = msg.new as Partial<Post> & { id: string };
        setPosts((ps) => ps.map((x) => {
          if (x.id !== n.id) return x;
          const patch: Partial<Post> = {};
          for (const k of LIVE) if (k in n) (patch as Record<string, unknown>)[k] = (n as Record<string, unknown>)[k];
          return { ...x, ...patch };
        }));
      })
      // cada ação do cliente gera um evento: atualiza a atividade, o status da entrega e os cards
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "client_events", filter: `delivery_id=eq.${id}` }, (msg) => {
        const e = msg.new as { id: string; kind: string; name: string | null; detail: string | null; created_at: string };
        setEvents((x) => (x.some((y) => y.id === e.id) ? x : [e, ...x].slice(0, 20)));
        if (e.kind !== "view") { refreshDelivery(); loadCards(); }
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (Object.keys(pending.current).length) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const readDrive = async () => {
    const ids = { videos: folderId(folders.videos), capas: folderId(folders.capas), conteudos: folderId(folders.conteudos) };
    if (!ids.videos && !ids.capas && !ids.conteudos) { setSync({ busy: false, msg: "Cole pelo menos um link de pasta.", notes: [], err: true }); return; }
    setSync({ busy: true, msg: "Lendo pastas no Drive…", notes: [] });
    await flush();
    await saveDelivery({ folders });
    try {
      const [v, cp, ct] = await Promise.all([
        ids.videos ? listFolder(ids.videos) : [],
        ids.capas ? listFolder(ids.capas) : [],
        ids.conteudos ? listFolder(ids.conteudos) : [],
      ]);
      const subs = await readSubfolders(ct, listFolder, (msg) => setSync((s) => ({ ...s, msg })));
      const { posts: fresh, notes } = plan(v, cp, ct, subs);
      // trocas feitas à mão continuam valendo
      const { data: cur } = await supabase.from("posts").select("kind,number,video_id,cover_id,media,folder_id,pins").eq("delivery_id", id);
      const planned = keepPins(fresh, (cur as Post[]) || []);
      if (!planned.length) { setSync({ busy: false, msg: "Não achei vídeos nem imagens nessas pastas. Confira se os links estão certos e compartilhados.", notes, err: true }); return; }
      const rows = planned.map((p) => ({ ...p, delivery_id: id, client_id: d!.client_id }));
      const { error } = await supabase.from("posts").upsert(rows, { onConflict: "delivery_id,kind,number" });
      if (error) throw new Error("Erro ao salvar no banco.");
      const { data: ps } = await supabase.from("posts").select("*").eq("delivery_id", id);
      const all = (ps as Post[]) || [];
      const missing = all.filter((p) => !planned.some((q) => q.kind === p.kind && q.number === p.number) && !p.pins?.length && (p.video_id || p.media.length));
      missing.forEach((p) => notes.push(`${KIND_LABEL[p.kind]} ${p.number} sumiu das pastas: o post ficou, com os arquivos antigos.`));
      setPosts(all.sort(sortPosts));
      const n = (k: Kind) => planned.filter((p) => p.kind === k).length;
      setSync({ busy: false, msg: `Pronto: ${n("reels")} reels, ${n("carrossel")} carrosséis e ${n("estatico")} estáticos.`, notes });
    } catch (e) {
      setSync({ busy: false, msg: e instanceof Error ? e.message : "Erro ao ler o Drive.", notes: [], err: true });
    }
  };

  const link = typeof window !== "undefined" && d ? `${window.location.origin}/p/${d.public_token}` : "";
  const send = async () => {
    await saveAll();
    if (d?.status === "rascunho") await saveDelivery({ status: "enviado", sent_at: new Date().toISOString() });
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch {}
  };

  const addPost = async (kind: Kind) => {
    const n = Math.max(0, ...posts.filter((p) => p.kind === kind).map((p) => p.number)) + 1;
    const { data } = await supabase.from("posts").insert({ delivery_id: id, client_id: d!.client_id, kind, number: n }).select("*").single();
    if (data) setPosts((ps) => [...ps, data as Post].sort(sortPosts));
    setAdding(false);
  };
  const delPost = async (pid: string) => {
    delete pending.current[pid];
    setPosts((ps) => ps.filter((p) => p.id !== pid));
    await toTrash("post", pid);
  };
  // troca os arquivos de dois posts do mesmo tipo e trava a escolha
  const swap = async (a: Post, b: Post, g: Group) => {
    await flush();
    const fa: Record<string, unknown> = {}, fb: Record<string, unknown> = {};
    for (const f of GROUP_FIELDS[g]) { fa[f] = b[f]; fb[f] = a[f]; }
    const pin = (p: Post) => Array.from(new Set([...(p.pins || []), g]));
    const pa = { ...fa, pins: pin(a) }, pb = { ...fb, pins: pin(b) };
    await Promise.all([supabase.from("posts").update(pa).eq("id", a.id), supabase.from("posts").update(pb).eq("id", b.id)]);
    setPosts((ps) => ps.map((p) => (p.id === a.id ? { ...p, ...pa } as Post : p.id === b.id ? { ...p, ...pb } as Post : p)));
    setSwapping(null);
  };
  // arquivo colado à mão (link do Drive): substitui o do post e trava a escolha
  const setFromLink = async (p: Post, g: Group, link: string): Promise<string | null> => {
    const t = linkTarget(link);
    if (!t) return "Esse não parece um link do Drive. Copie o link do arquivo ou da pasta (Compartilhar → Copiar link).";
    let patch: Partial<Post>;
    if (g === "video") {
      if (t.type !== "file") return "Para o vídeo, cole o link do arquivo, não da pasta.";
      patch = { video_id: t.id };
    } else if (g === "cover") {
      if (t.type !== "file") return "Para a capa, cole o link da imagem, não da pasta.";
      patch = { cover_id: t.id };
    } else if (t.type === "file") {
      patch = { media: [{ id: t.id, name: "arquivo do link" }], cover_id: t.id, folder_id: null };
    } else {
      let files: Entry[];
      try { files = await listFolder(t.id); } catch (e) { return e instanceof Error ? e.message : "Não consegui ler a pasta."; }
      const imgs = files.filter(isImageEntry).sort(natural);
      if (!imgs.length) return "Não achei imagens nessa pasta. Confira se é a pasta certa e se está compartilhada por link.";
      if (p.kind === "estatico") patch = { media: [{ id: imgs[0].id, name: imgs[0].name }], cover_id: imgs[0].id, folder_id: null };
      else patch = { media: imgs.map((f) => ({ id: f.id, name: f.name })), cover_id: imgs[0].id, folder_id: t.id };
    }
    await flush();
    const full = { ...patch, pins: Array.from(new Set([...(p.pins || []), g])) };
    const { error } = await supabase.from("posts").update(full).eq("id", p.id);
    if (error) return "Erro ao salvar. Tente de novo.";
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...full } as Post : x)));
    setSwapping(null);
    return null;
  };
  // lâminas do carrossel editadas à mão (trocar uma, tirar, adicionar por link): grava a lista e trava a escolha
  const setSlides = async (p: Post, media: Media[], folder: string | null = null): Promise<string | null> => {
    await flush();
    const full = { media, cover_id: media[0]?.id ?? null, folder_id: folder, pins: Array.from(new Set([...(p.pins || []), "asset"])) };
    const { error } = await supabase.from("posts").update(full).eq("id", p.id);
    if (error) return "Erro ao salvar. Tente de novo.";
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...full } as Post : x)));
    setSwapping((x) => (x && x.id === p.id ? { ...x, ...full } as Post : x));
    return null;
  };
  // links colados (pasta ou arquivos) viram lâminas, na ordem
  const slidesFromLinks = async (text: string): Promise<{ media?: Media[]; folder?: string | null; err?: string }> => {
    const { targets, bad } = driveLinks(text);
    if (bad.length) return { err: `Não parece link do Drive: ${bad.slice(0, 2).join(", ")}${bad.length > 2 ? "…" : ""}` };
    if (!targets.length) return { err: "Cole pelo menos um link." };
    const media: Media[] = [];
    for (const t of targets) {
      if (t.type === "file") { media.push({ id: t.id, name: `link ${media.length + 1}` }); continue; }
      let files: Entry[];
      try { files = await listFolder(t.id); } catch (e) { return { err: e instanceof Error ? e.message : "Não consegui ler a pasta." }; }
      const imgs = files.filter(isImageEntry).sort(natural);
      if (!imgs.length) return { err: "Não achei imagens numa das pastas. Confira se está compartilhada por link." };
      imgs.forEach((f) => media.push({ id: f.id, name: f.name }));
    }
    if (media.length > 20) return { err: "O Instagram aceita no máximo 20 lâminas por carrossel." };
    return { media, folder: targets.length === 1 && targets[0].type === "folder" ? targets[0].id : null };
  };
  const unpin = async (p: Post) => {
    await supabase.from("posts").update({ pins: [] }).eq("id", p.id);
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, pins: [] } : x)));
  };
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishPhase, setPublishPhase] = useState<"saving" | "sending" | null>(null);
  // Confere a cada 10 s (até ~6 min) se a publicação em andamento terminou.
  const watchPublish = async (pid: string) => {
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 4_000));
      const { data: row } = await supabase.from("posts").select("posted,ig_media_id,published_at,publish_error,ig_publish_state,auto_publish").eq("id", pid).maybeSingle();
      if (!row) return;
      if (row.posted || row.publish_error || !row.ig_publish_state) {
        setPosts((ps) => ps.map((x) => (x.id === pid ? { ...x, ...row } : x)));
        return;
      }
    }
  };
  const publishNow = async (p: Post) => {
    setPublishingId(p.id); setPublishPhase("saving");
    // Salva o que estiver pendente. Se falhar, não publica pela metade.
    if (!(await flush())) {
      setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, publish_error: "Não consegui salvar as alterações. Nada foi publicado. Tente de novo." } : x)));
      setPublishingId(null); setPublishPhase(null);
      return;
    }
    // Legenda como está na tela agora (o servidor grava antes de publicar).
    const current = postsRef.current.find((x) => x.id === p.id) || p;
    setPublishPhase("sending");
    try {
      const { data } = await supabase.auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) throw new Error("Sessão expirada. Faça login de novo.");
      const r = await fetch("/api/instagram/publicar", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ postId: p.id, caption: current.caption ?? null }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, publish_error: j.error || "Erro ao publicar." } : x)));
        return;
      }
      if (j.status === "pending") {
        // A Meta ainda está processando: o agendador termina. Acompanha o post até sair.
        setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, ig_publish_state: { stage: "container", startedAt: new Date().toISOString() }, publish_error: null } : x)));
        void watchPublish(p.id);
        return;
      }
      setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, posted: true, auto_publish: false, ig_media_id: j.id, published_at: j.publishedAt, publish_error: null, ig_publish_state: null } : x)));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao publicar.";
      setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, publish_error: msg } : x)));
    } finally {
      setPublishingId(null); setPublishPhase(null);
    }
  };
  const delDelivery = async () => { await toTrash("delivery", id); router.replace(`/clientes/${d!.client_id}`); };

  const unscheduled = posts.filter((p) => !p.scheduled_at).length;

  if (!d || !c) return <p className="text-mute">Carregando…</p>;
  const steps = deliverySteps(d, posts);
  const now = currentStep(steps);
  const go = (k: StepKey) => document.getElementById(`etapa-${k === "final" || k === "publicacao" ? "envio" : k}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const planOpen = d.plan_status === "rascunho" || d.plan_status === "enviado";
  const approvedN = posts.filter((p) => p.approval === "aprovado").length;
  const adjustN = posts.filter((p) => p.approval === "ajuste").length;
  const reloadPosts = async () => { const { data } = await supabase.from("posts").select("*").eq("delivery_id", id); setPosts(((data as Post[]) || []).sort(sortPosts)); loadCards(); };
  const planCard = cards.find((t) => t.delivery_id === id);
  const postCards = cards.filter((t) => t.post_id);
  const cardOf = (pid: string) => postCards.find((t) => t.post_id === pid)?.id;
  const recCard = cards.find((t) => t.recording_delivery_id === id)?.id;
  const recOf = (pid: string) => (posts.find((p) => p.id === pid)?.kind === "reels" ? recCard : undefined);

  return (
    <>
      <Link href={`/clientes/${c.id}`} className="text-sm font-semibold text-mute hover:text-ink">← {c.name}</Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input aria-label="Título da entrega" className="title-wide min-w-0 flex-1 bg-transparent text-[clamp(30px,4.4vw,44px)] outline-none focus:underline focus:decoration-accent" value={d.title}
          onChange={(e) => setD({ ...d, title: e.target.value })} onBlur={(e) => saveDelivery({ title: e.target.value })} />
        <span className={`text-sm font-semibold ${saving === "error" ? "text-bad" : dirty ? "text-warn" : "text-ok"}`} aria-live="polite">
          {saving === "error" ? "Não salvou" : saving === "saving" ? "Salvando…" : dirty ? "Alterações não salvas" : "Tudo salvo ✓"}
        </span>
        {(dirty || saving === "error") && <button className="btn" onClick={saveAll} disabled={saving === "saving"}>Salvar</button>}
        <a className="btn" href={`/p/${d.public_token}`} target="_blank" rel="noopener" onClick={() => { flush(); }}>Ver como o cliente</a>
        <details className="relative">
          <summary className="btn cursor-pointer list-none" aria-label="Mais opções">⋯</summary>
          <div className="card absolute right-0 z-20 mt-1 grid w-64 gap-3 p-3 shadow-lg">
            <label className="text-xs font-semibold text-mute">Situação da aprovação final
              <select aria-label="Situação" className="field mt-1" value={d.status} onChange={(e) => saveDelivery({ status: e.target.value as Delivery["status"] })}>
                <option value="rascunho">Rascunho</option><option value="enviado">Enviado</option><option value="aprovado">Aprovado</option>
              </select>
            </label>
            <DeleteButton title={`Apagar a entrega ${d.title}?`} detail="A entrega vai para a lixeira com os posts e demandas dela, e o link do cliente para de abrir. Dá para restaurar por 30 dias." onConfirm={delDelivery} />
          </div>
        </details>
      </div>
      {saving === "error" && <p className="mt-1 text-sm text-bad">Não consegui salvar. Confira a internet e clique em Salvar de novo.</p>}

      <DeliverySteps steps={steps} onGo={go} />

      {events.length > 0 && (
        <details className="card mt-4 p-4">
          <summary className="cursor-pointer text-sm">
            <b>Atividade do cliente:</b> {eventText(events[0].kind, events[0].name, "", "", events[0].detail).text.toLowerCase()} · {relTime(events[0].created_at)}
            <span className="ml-2 text-mute">({events.filter((e) => e.kind === "view").length} acesso{events.filter((e) => e.kind === "view").length === 1 ? "" : "s"})</span>
          </summary>
          <ul className="mt-3 grid gap-1.5 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex gap-3"><span className="w-24 shrink-0 text-mute">{relTime(e.created_at)}</span><span>{eventText(e.kind, e.name, "", "", e.detail).text}{e.detail && e.kind === "adjust" ? ` · ${e.detail}` : ""}</span></li>
            ))}
          </ul>
        </details>
      )}

      {/* Etapa 1: cronograma (texto dos posts) */}
      <div id="etapa-cronograma" className="scroll-mt-20">
        <PlanBar d={d} posts={posts} link={link} onDelivery={saveDelivery} onPosts={reloadPosts} events={events} />
        <p className="mt-2 text-sm text-mute">
          {planCard && <>Em Demandas: <Link className="font-semibold text-ink underline" href={`/demandas?d=${planCard.id}`}>card da entrega</Link>, com as tarefas de cada post dentro. </>}
          {postCards.length > 0
            ? <><b className="text-ink">{postCards.length} de {posts.length} posts</b> já viraram tarefas (reels: gravação e edição do mês em checklist; artes: criar) · <Link className="font-semibold text-ink underline" href="/demandas">ver no quadro</Link></>
            : posts.length > 0 && planOpen ? <>Quando o cliente aprovar o cronograma, os reels entram numa demanda única de Gravação e depois numa de Edição, cada uma com checklist; editado, o reels vira demanda própria em Revisão interna. Artes vão para Design.</> : null}
        </p>
        {(planOpen || !posts.length) && (
          <ImportCronograma deliveryId={id} clientId={c.id} title={d.title} posts={posts} beforeApply={flush} onDone={reloadPosts} />
        )}
      </div>

      {/* Etapa 2: arquivos do Drive */}
      <details id="etapa-producao" className="card group mt-6 scroll-mt-20 p-5" open={!planOpen || Object.values(folders).some(Boolean) || undefined}>
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
          <span>
            <span className="block text-xs font-semibold text-accent">Etapa 2 · Produção</span>
            <span className="text-lg font-bold">Arquivos do Drive</span>
            {planOpen && <span className="block text-sm text-mute">Normalmente vem depois que o cliente aprova o cronograma.</span>}
          </span>
          <span className="text-sm font-semibold text-mute group-open:hidden">Abrir</span>
        </summary>
        <p className="mt-3 text-sm text-mute">Cole os links. Vídeos e capas casam pelo número (1.mp4 + 1.png = REELS 1). Em Conteúdos, imagem solta vira estático e subpasta vira carrossel; também vale separar em pastas CARROSSEIS (uma subpasta por carrossel) e ESTATICOS. Lâminas soltas com nome "Carrossel 1 - 2" entram no CARROSSEL 1.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {(["videos", "capas", "conteudos"] as const).map((k) => {
            const fid = folderId(folders[k]);
            return (
              <div key={k}>
                <label className="label" htmlFor={`f-${k}`}>{{ videos: "Vídeos (reels)", capas: "Capas dos reels", conteudos: "Conteúdos (estáticos e carrosséis)" }[k]}</label>
                <input id={`f-${k}`} className="field" placeholder="https://drive.google.com/drive/folders/…" value={folders[k] || ""} onChange={(e) => setFolders({ ...folders, [k]: e.target.value })} />
                {folders[k] && !fid && <p className="mt-1 text-xs text-bad">Esse não parece um link de pasta.</p>}
                {fid && <a className="mt-1 inline-block text-xs font-semibold text-mute underline" href={folderUrl(fid)} target="_blank" rel="noopener">Abrir pasta</a>}
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className="btn-pri" onClick={readDrive} disabled={sync.busy}>{sync.busy ? "Lendo…" : posts.length ? "Ler pastas e ligar arquivos" : "Ler pastas e montar posts"}</button>
          {sync.msg && <span className={`text-sm ${sync.err ? "text-bad" : "text-ink"}`}>{sync.msg}</span>}
        </div>
        {sync.notes.length > 0 && (
          <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-warn">{sync.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        )}
        {posts.length > 0 && <p className="mt-3 text-xs text-mute">Ler de novo não apaga datas, títulos, legendas nem roteiros: só troca os arquivos.</p>}
      </details>

      {/* Etapas 3 e 4: aprovação final e publicação */}
      <section id="etapa-envio" className={`card mt-6 scroll-mt-20 p-5 ${now === "producao" || now === "final" ? "border-accent/40" : ""}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-accent">Etapa 3 · Aprovação final</p>
            <h2 className="text-lg font-bold">{d.status === "rascunho" ? "Enviar os conteúdos prontos" : d.status === "enviado" ? "Cliente aprovando os conteúdos" : "Conteúdos aprovados"}</h2>
            <p className="mt-0.5 text-sm text-mute">
              {d.status === "rascunho" && (planOpen ? "Primeiro o cliente aprova o cronograma. Depois, com os arquivos ligados, envie o link para a aprovação final." : "Com os arquivos ligados aos posts, envie o link. O cliente vê os vídeos e artes e aprova cada um.")}
              {d.status === "enviado" && <><b className="text-ok">{approvedN} aprovados</b> · <b className={adjustN ? "text-bad" : "text-mute"}>{adjustN} com ajuste</b> · {posts.length - approvedN - adjustN} pendentes</>}
              {d.status === "aprovado" && <>Tudo aprovado{d.approved_by ? ` por ${d.approved_by}` : ""}. Agende ou publique cada post na lista abaixo (etapa 4).</>}
            </p>
          </div>
          {d.status === "rascunho"
            ? <button className={planOpen ? "btn" : "btn-pri"} onClick={send}>{copied ? "Link copiado ✓" : "Enviar e copiar link"}</button>
            : <button className="btn" onClick={send}>{copied ? "Link copiado ✓" : "Copiar link do cliente"}</button>}
        </div>
        {d.status !== "rascunho" && <p className="mt-2 break-all text-xs text-mute">Link: <a className="font-semibold text-ink underline" href={link} target="_blank" rel="noopener">{link}</a></p>}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-mute hover:text-ink">Lembretes que aparecem para o cliente</summary>
          <textarea aria-label="Lembretes" className="field mt-2 min-h-28" placeholder={agencyRem} value={d.reminders ?? ""} onChange={(e) => setD({ ...d, reminders: e.target.value })} onBlur={(e) => saveDelivery({ reminders: e.target.value || null })} />
          <p className="mt-1 text-xs text-mute">Em branco, usa o texto padrão da agência (Equipe e marca).</p>
        </details>
      </section>

      {/* Posts: a mesma lista serve para todas as etapas */}
      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Posts do mês</h2>
            <p className="text-sm text-mute">{posts.length} posts{unscheduled ? <> · <b className="text-warn">{unscheduled} sem data</b></> : posts.length ? " · todos com data" : ""}</p>
          </div>
          <div className="flex gap-2">
          <PlanTemplates posts={posts} deliveryId={id} clientId={d.client_id} title={d.title} me={team.me}
            onAdded={(ps) => setPosts((cur) => [...cur, ...ps].sort(sortPosts))} />
          <div className="relative">
            <button className="btn" onClick={() => setAdding(!adding)}>+ Post</button>
            {adding && (
              <div className="card absolute right-0 z-10 mt-1 grid w-48 p-1 shadow-lg">
                {(["reels", "carrossel", "estatico"] as Kind[]).map((k) => <button key={k} className="rounded-md px-3 py-2 text-left text-sm font-semibold hover:bg-paper" onClick={() => addPost(k)}>{KIND_LABEL[k]}</button>)}
              </div>
            )}
          </div>
          </div>
        </div>
        {posts.length > 0 && <MiniCal posts={posts} />}
        {!posts.length && <p className="card mt-4 p-5 text-sm text-mute">Nenhum post ainda. Importe o cronograma, crie em “+ Post” ou leia as pastas do Drive.</p>}
        <div className="mt-4 grid gap-3">
          {posts.map((p) => (
            <PostRow key={p.id} p={p} handle={c.handle} limit={roundLimit(c, { max_rounds: agencyRounds })}
              onReopen={() => reopen(p)} team={team} card={cardOf(p.id)} rec={recOf(p.id)} publishing={publishingId === p.id} phase={publishingId === p.id ? publishPhase : null}
              onPatch={patchPost} onDelete={delPost} onSwap={() => setSwapping(p)} onUnpin={() => unpin(p)} onPublish={() => publishNow(p)} />
          ))}
        </div>
      </section>
      {swapping && <SwapModal p={swapping} posts={posts} onPick={swap} onLink={setFromLink} onSlides={setSlides} slidesFromLinks={slidesFromLinks} onClose={() => setSwapping(null)} />}

    </>
  );
}

/** Mede a proporção das artes pela miniatura do Drive (a listagem não traz as dimensões). */
const ratioCache = new Map<string, Promise<string | null>>();
const measure = (id: string) => {
  if (!ratioCache.has(id)) ratioCache.set(id, new Promise((ok) => {
    const im = new Image();
    im.referrerPolicy = "no-referrer";
    im.onload = () => ok(ratioIssue(im.naturalWidth, im.naturalHeight));
    im.onerror = () => ok(null);
    im.src = thumb(id, 400);
  }));
  return ratioCache.get(id)!;
};
function useRatioIssues(p: Post) {
  const ids = p.kind === "reels" ? [] : p.media.map((m) => m.id);
  const key = ids.join(",");
  const [issues, setIssues] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    if (!ids.length) { setIssues([]); return; }
    Promise.all(ids.map(measure)).then((rs) => {
      if (!live) return;
      setIssues(rs.flatMap((r, i) => (r ? [p.kind === "carrossel" ? `Lâmina ${i + 1}: ${r}` : `Arte: ${r}`] : [])));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return issues;
}

function PostRow({ p, handle, limit, publishing, phase, onPatch, onDelete, onSwap, onUnpin, onPublish, onReopen, team, card, rec }: { p: Post; card?: string; rec?: string; handle: string | null; limit: number | null; onReopen: () => void; team: { me: string; members: Mentionable[] }; publishing: boolean; phase: "saving" | "sending" | null; onPatch: (id: string, patch: Partial<Post>) => void; onDelete: (id: string) => void; onSwap: () => void; onUnpin: () => void; onPublish: () => void }) {
  const { date, time } = localParts(p.scheduled_at);
  const [open, setOpen] = useState(false);
  const [openScript, setOpenScript] = useState(false);
  const [history, setHistory] = useState(false);
  const [talk, setTalk] = useState(false);
  const rounds = roundInfo(p.adjust_count, limit);
  const [confirmPub, setConfirmPub] = useState(false);
  const cv = coverOf(p);
  const ratio = useRatioIssues(p);
  const warn = p.kind === "reels" && !p.video_id ? "sem vídeo" : p.kind === "reels" && !p.cover_id ? "sem capa" : p.kind !== "reels" && !p.media.length ? "sem arquivo" : "";
  const canPublish = p.kind === "reels" ? !!p.video_id : !!p.media.length;
  const igHandle = handle?.replace(/^@/, "");
  const parts = partLinks(p);
  const [copiedLinks, setCopiedLinks] = useState(false);
  const copyLinks = async () => {
    const txt = [`${KIND_LABEL[p.kind]} ${p.number}${p.title ? ` · ${p.title}` : ""}`, ...parts.map((l) => `${l.label}: ${l.url}`)].join("\n");
    try { await navigator.clipboard.writeText(txt); setCopiedLinks(true); setTimeout(() => setCopiedLinks(false), 2000); } catch {}
  };
  const fileLink = p.video_id ? viewUrl(p.video_id) : p.folder_id ? folderUrl(p.folder_id) : p.media[0] ? viewUrl(p.media[0].id) : null;
  return (
    <div id={`post-${p.id}`} className="card grid grid-cols-[auto_minmax(0,1fr)] gap-4 p-3 sm:p-4">
      <a href={fileLink || undefined} target="_blank" rel="noopener" className="relative block h-[107px] w-20 overflow-hidden rounded-md bg-line">
        {cv && <img src={thumb(cv, 240)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
        {p.kind === "carrossel" && p.media.length > 1 && <span className="absolute right-1 top-1 rounded bg-black/60 px-1 text-[11px] font-bold text-white">{p.media.length}</span>}
      </a>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-extrabold">{KIND_LABEL[p.kind]} {p.number}</span>
          {warn && <span className="chip bg-warn/10 text-warn">{warn}</span>}
          {!!ratio.length && <span className="chip bg-bad/10 text-bad">proporção fora do padrão do IG</span>}
          {p.approval === "aprovado" && <span className="chip bg-ok/10 text-ok">✓ Aprovado pelo cliente</span>}
          {p.approval === "ajuste" && <span className="chip bg-bad/10 text-bad">Ajuste pedido</span>}
          {rounds.used > 0 && <span className={`chip ${rounds.over ? "bg-bad/10 text-bad" : rounds.last ? "bg-warn/10 text-warn" : "bg-ink/5 text-mute"}`}
            title={rounds.over ? "Passou do limite de rodadas combinado. O pedido continua registrado." : undefined}>
            Rodada {rounds.round}{limit != null ? ` · ${rounds.used} de ${limit} ajustes` : ""}{rounds.over ? " · acima do limite" : ""}</span>}
          {p.changed_after_approval && <span className="chip bg-warn/10 text-warn" title="A aprovação do cliente foi de uma versão anterior">Mudou depois de aprovado</span>}
          {p.ig_media_id && <span className="chip bg-ok/10 text-ok">Publicado no IG ✓</span>}
          {!p.ig_media_id && !p.posted && !p.ig_publish_state && p.auto_publish && p.scheduled_at && <span className="chip bg-accent/15 text-accent">Agendado no IG</span>}
          {date && <span className="text-xs text-mute">{WEEKDAYS[weekdayOf(date)]}</span>}
          <label className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-mute"><input type="checkbox" checked={p.posted} onChange={(e) => {
            if (e.target.checked) return onPatch(p.id, { posted: true, auto_publish: false });
            // Desmarcar um post publicado pelo app libera para publicar de novo (ex.: foi apagado no IG).
            if (p.ig_media_id && !window.confirm("Este post foi publicado pelo app. Desmarcar libera para publicar de novo. Só faça isso se ele foi apagado do Instagram. Continuar?")) return;
            onPatch(p.id, { posted: false, ...(p.ig_media_id ? { ig_media_id: null, published_at: null, publish_error: null } : {}) });
          }} /> Postado</label>
        </div>
        {p.plan_approval === "ajuste" && (
          <p className="mt-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-sm">
            <b className="text-warn">Ajuste pedido no cronograma:</b> <span className="whitespace-pre-wrap break-words">“{p.plan_note}”</span>
            <button className="btn-pri mt-2 block" onClick={() => window.dispatchEvent(new CustomEvent("plan-fix", { detail: p.id }))}>Corrigir e reenviar</button>
          </p>
        )}
        {!!ratio.length && (
          <p className="mt-1 text-xs text-bad">{ratio.join(" · ")}. O Instagram recusa essa arte na publicação: peça ao designer em 4:5 (1080×1350) ou 1:1.</p>
        )}
        <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px_110px]">
          <input aria-label="Tema" className="field" placeholder="Tema interno (não vai no post)" value={p.title || ""} onChange={(e) => onPatch(p.id, { title: e.target.value })} />
          <DateInput aria-label="Data" value={date} onChange={(v) => onPatch(p.id, { scheduled_at: toIso(v, time), ...(v ? {} : { auto_publish: false }) })} />
          <TimeInput aria-label="Horário" value={time} disabled={!date} onChange={(v) => onPatch(p.id, { scheduled_at: toIso(date, v) })} />
        </div>
        {!!parts.length && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="text-mute">Links:</span>
            {parts.map((l) => <a key={`${l.label}-${l.id}`} href={l.url} target="_blank" rel="noopener" className="font-semibold text-ink underline decoration-line underline-offset-2 hover:decoration-ink">{l.label} ↗</a>)}
            <button className="font-semibold text-mute hover:text-ink" onClick={copyLinks}>{copiedLinks ? "Copiado ✓" : "Copiar links"}</button>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-4 text-xs font-semibold">
          <button className={p.caption?.trim() || open ? "text-mute hover:text-ink" : "text-accent hover:underline"} onClick={() => setOpen(!open)}>{open ? "Fechar legenda" : p.caption?.trim() ? "Legenda do Instagram ✓" : "+ Legenda do Instagram"}</button>
          <button className={p.script?.trim() || openScript ? "text-mute hover:text-ink" : "text-accent hover:underline"} onClick={() => setOpenScript(!openScript)}>{openScript ? "Fechar roteiro" : p.script?.trim() ? "Roteiro ✓" : "+ Roteiro"}</button>
          {rec && <Link className="text-mute hover:text-ink" href={`/demandas?d=${rec}`}>Gravação ↗</Link>}
          {card && <Link className="text-mute hover:text-ink" href={`/demandas?d=${card}`}>{p.kind === "reels" ? "Edição" : "Arte"} ↗</Link>}
          <button className="text-mute hover:text-ink" onClick={() => setTalk(!talk)}>{talk ? "Fechar conversa" : "Conversa da equipe"}</button>
          <button className="text-mute hover:text-ink" onClick={() => setHistory(!history)}>{history ? "Fechar histórico" : "Histórico"}</button>
          <button className="text-mute hover:text-ink" onClick={onSwap}>{p.kind === "reels" ? "Trocar vídeo ou capa" : p.kind === "carrossel" ? "Lâminas" : "Trocar arte"} · colar link</button>
          {!!p.pins?.length && <button className="text-accent hover:underline" onClick={onUnpin} title="Na próxima leitura do Drive, volta a seguir o número do arquivo">Trocado à mão · desfazer</button>}
          {!p.posted && canPublish && igHandle && (
            <>
              <label className="inline-flex items-center gap-1.5 text-ink" title={p.scheduled_at ? "Publicar automaticamente no Instagram na data e horário definidos" : "Defina data e horário para agendar"}>
                <input type="checkbox" checked={!!p.auto_publish} disabled={!p.scheduled_at} onChange={(e) => onPatch(p.id, { auto_publish: e.target.checked, publish_error: null })} />
                Agendar no IG
              </label>
              {publishing ? (
                <span className="text-accent">Publicando…</span>
              ) : confirmPub ? (
                <span className="inline-flex items-center gap-2">
                  <button className="text-accent underline" onClick={() => { setConfirmPub(false); onPublish(); }}>{p.caption?.trim() ? `Confirmar em @${igHandle}?` : `Publicar sem legenda em @${igHandle}?`}</button>
                  <button className="text-mute hover:text-ink" onClick={() => setConfirmPub(false)}>Cancelar</button>
                </span>
              ) : (
                <button className="text-accent hover:underline" onClick={() => setConfirmPub(true)}>Publicar agora</button>
              )}
            </>
          )}
          <DeleteButton label="Apagar post" className="inline-flex items-center gap-1 text-mute hover:text-bad" title={`Apagar ${KIND_LABEL[p.kind]} ${p.number}?`}
            detail="O post vai para a lixeira e sai do link do cliente. Dá para restaurar por 30 dias. O Drive não é tocado." onConfirm={() => onDelete(p.id)} />
        </div>
        <PublishProgress p={p} phase={phase} />
        {p.publish_error && (
          <div className="mt-2 rounded-lg bg-bad/5 p-2 text-xs text-bad">
            <b>Erro ao publicar no Instagram:</b> {p.publish_error}
          </div>
        )}
        {p.approval === "ajuste" && (
          <div className="mt-2 rounded-lg bg-bad/5 p-2 text-sm">
            <b>Cliente pediu:</b> {p.approval_note || "(sem comentário)"}
            <button className="ml-2 text-xs font-semibold underline" onClick={() => onPatch(p.id, { approval: "pendente", approval_note: null })}>Marcar como corrigido</button>
          </div>
        )}
        {open && <textarea aria-label="Legenda do Instagram" placeholder="Legenda que vai no post do Instagram" className="field mt-2 min-h-24" value={p.caption || ""} onChange={(e) => onPatch(p.id, { caption: e.target.value })} />}
        {p.changed_after_approval && p.approval === "aprovado" && (
          <div className="mt-2 rounded-lg bg-warn/5 p-2 text-sm">
            O cliente aprovou uma versão anterior deste post. Reenvie para ele aprovar a nova.
            <button className="ml-2 text-xs font-semibold underline" onClick={onReopen}>Reenviar ao cliente</button>
          </div>
        )}
        {history && <PostHistory postId={p.id} />}
        {talk && <PostComments postId={p.id} team={team} />}
        {openScript && <textarea aria-label="Roteiro" placeholder="Roteiro ou briefing: cenas, texto falado, referências. O cliente vê na aprovação do cronograma." className="field mt-2 min-h-24" value={p.script || ""} onChange={(e) => onPatch(p.id, { script: e.target.value })} />}
        {!open && p.caption?.trim() && <p className="mt-1 line-clamp-1 text-xs text-mute" title={p.caption}>Legenda: {p.caption}</p>}
      </div>
    </div>
  );
}

type SlidesFromLinks = (text: string) => Promise<{ media?: Media[]; folder?: string | null; err?: string }>;
type OnSlides = (p: Post, media: Media[], folder?: string | null) => Promise<string | null>;

/** Lâminas do carrossel uma a uma: cada uma com o próprio link, trocar, tirar, mudar de lugar e adicionar por link. */
function SlideEditor({ p, onSlides, slidesFromLinks }: { p: Post; onSlides: OnSlides; slidesFromLinks: SlidesFromLinks }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [one, setOne] = useState("");
  const media = p.media || [];
  const save = async (next: Media[], folder: string | null = null) => {
    setBusy(true); setErr("");
    const e = await onSlides(p, next, folder);
    setBusy(false);
    if (e) setErr(e);
    return !e;
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= media.length) return;
    const next = [...media];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const fromText = async (t: string, mode: "add" | "replace" | number) => {
    setBusy(true); setErr("");
    const r = await slidesFromLinks(t);
    if (r.err || !r.media) { setBusy(false); setErr(r.err || "Erro ao ler os links."); return false; }
    let next: Media[];
    if (mode === "replace") next = r.media;
    else if (mode === "add") next = [...media, ...r.media];
    else next = [...media.slice(0, mode), ...r.media, ...media.slice(mode + 1)];
    if (next.length > 20) { setBusy(false); setErr("O Instagram aceita no máximo 20 lâminas por carrossel."); return false; }
    setBusy(false);
    return save(next, mode === "replace" ? r.folder ?? null : null);
  };
  return (
    <div className="mt-6 border-t border-line pt-4">
      <p className="label">Lâminas ({media.length})</p>
      <p className="text-xs text-mute">Cada lâmina tem o próprio link. Troque, tire ou mude a ordem de uma só; a escolha fica presa a este post, mesmo lendo o Drive de novo.</p>
      <ol className="mt-3 grid gap-2">
        {media.map((m, i) => (
          <li key={`${m.id}-${i}`} className="flex items-center gap-3 rounded-lg border border-line p-2">
            <a href={viewUrl(m.id)} target="_blank" rel="noopener" className="block h-14 w-11 shrink-0 overflow-hidden rounded bg-line">
              <img src={thumb(m.id, 160)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
            </a>
            <div className="min-w-0 flex-1">
              <a href={viewUrl(m.id)} target="_blank" rel="noopener" className="text-sm font-semibold hover:underline">Lâmina {i + 1} ↗</a>
              {editing === i ? (
                <div className="mt-1 flex gap-2">
                  <input className="field py-1 text-sm" autoFocus placeholder="Link da nova lâmina" value={one} onChange={(e) => setOne(e.target.value)} />
                  <button className="btn-pri shrink-0 py-1 text-sm" disabled={busy || !one.trim()} onClick={async () => { if (await fromText(one, i)) { setEditing(null); setOne(""); } }}>{busy ? "…" : "Usar"}</button>
                  <button className="text-xs text-mute" onClick={() => { setEditing(null); setOne(""); }}>Cancelar</button>
                </div>
              ) : <p className="truncate text-xs text-mute">{m.name}</p>}
            </div>
            {editing !== i && (
              <div className="flex shrink-0 items-center gap-2 text-xs font-semibold">
                <button className="text-mute hover:text-ink disabled:opacity-30" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Subir">↑</button>
                <button className="text-mute hover:text-ink disabled:opacity-30" disabled={busy || i === media.length - 1} onClick={() => move(i, 1)} aria-label="Descer">↓</button>
                <button className="text-mute hover:text-ink" disabled={busy} onClick={() => { setEditing(i); setOne(""); }}>Trocar</button>
                <button className="text-mute hover:text-bad" disabled={busy} onClick={() => save(media.filter((_, j) => j !== i))}>Tirar</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <label className="label mt-4 block" htmlFor="slides-links">Adicionar por link</label>
      <p className="text-xs text-mute">Um link por linha, na ordem das lâminas. Também vale o link da pasta do carrossel (entram 1, 2, 3…).</p>
      <textarea id="slides-links" className="field mt-2 min-h-24 text-sm" placeholder={"https://drive.google.com/file/d/…\nhttps://drive.google.com/file/d/…"} value={text} onChange={(e) => { setText(e.target.value); setErr(""); }} />
      <div className="mt-2 flex flex-wrap gap-2">
        <button className="btn-pri" disabled={busy || !text.trim()} onClick={async () => { if (await fromText(text, "add")) setText(""); }}>{busy ? "Lendo…" : "Adicionar no fim"}</button>
        <button className="btn" disabled={busy || !text.trim()} onClick={async () => { if (await fromText(text, "replace")) setText(""); }}>Substituir todas</button>
      </div>
      {err && <p className="mt-1 text-sm font-semibold text-bad">{err}</p>}
    </div>
  );
}

function SwapModal({ p, posts, onPick, onLink, onSlides, slidesFromLinks, onClose }: { p: Post; posts: Post[]; onPick: (a: Post, b: Post, g: Group) => Promise<void>; onLink: (p: Post, g: Group, link: string) => Promise<string | null>; onSlides: OnSlides; slidesFromLinks: SlidesFromLinks; onClose: () => void }) {
  const [link, setLink] = useState("");
  const [linkErr, setLinkErr] = useState("");
  const groups = groupsOf(p.kind);
  const [g, setG] = useState<Group>(groups[0]);
  const [busy, setBusy] = useState(false);
  const others = posts.filter((x) => x.kind === p.kind && x.id !== p.id).sort((a, b) => a.number - b.number);
  const img = (x: Post) => (g === "video" ? x.video_id : g === "cover" ? x.cover_id : coverOf(x));
  const label = { video: "Vídeo", cover: "Capa", asset: "Arte" } as const;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose} role="dialog" aria-modal="true">
      <div className="card max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold">{KIND_LABEL[p.kind]} {p.number}{p.title ? ` · ${p.title}` : ""}</h2>
        <p className="mt-1 text-sm text-mute">Escolha o post que está com o arquivo certo, ou cole o link no fim da janela. Os dois trocam entre si, e a troca continua valendo quando ler o Drive de novo.</p>
        {groups.length > 1 && (
          <div className="mt-4 flex gap-1">
            {groups.map((x) => <button key={x} onClick={() => setG(x)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${g === x ? "bg-accent text-black" : "text-mute hover:text-ink"}`}>Trocar {label[x].toLowerCase()}</button>)}
          </div>
        )}
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
          <div className="opacity-60">
            <span className="block aspect-[3/4] overflow-hidden rounded-md bg-line ring-2 ring-accent">{img(p) && <img src={thumb(img(p)!, 300)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />}</span>
            <span className="mt-1 block text-xs font-semibold">Atual · {KIND_LABEL[p.kind]} {p.number}</span>
          </div>
          {others.map((x) => (
            <button key={x.id} disabled={busy} onClick={async () => { setBusy(true); await onPick(p, x, g); }} className="text-left hover:opacity-80 disabled:opacity-40">
              <span className="block aspect-[3/4] overflow-hidden rounded-md bg-line">{img(x) && <img src={thumb(img(x)!, 300)} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}</span>
              <span className="mt-1 block truncate text-xs font-semibold">{label[g]} do {KIND_LABEL[x.kind]} {x.number}</span>
              {x.title && <span className="block truncate text-[11px] text-mute">{x.title}</span>}
            </button>
          ))}
        </div>
        {!others.length && <p className="mt-4 text-sm text-mute">Não há outro {KIND_LABEL[p.kind]} nesta entrega para trocar.</p>}
        {p.kind === "carrossel" ? <SlideEditor p={p} onSlides={onSlides} slidesFromLinks={slidesFromLinks} /> : (
        <div className="mt-6 border-t border-line pt-4">
          <label className="label" htmlFor="swap-link">Ou cole o link do Drive</label>
          <p className="text-xs text-mute">
            {g === "video" ? "Link do arquivo de vídeo." : g === "cover" ? "Link da imagem da capa." : "Link da imagem."}
            {" "}O arquivo fica preso a este post, mesmo lendo o Drive de novo.
          </p>
          <div className="mt-2 flex gap-2">
            <input id="swap-link" className="field" placeholder="https://drive.google.com/…" value={link} onChange={(e) => { setLink(e.target.value); setLinkErr(""); }} />
            <button className="btn-pri shrink-0" disabled={busy || !link.trim()} onClick={async () => {
              setBusy(true); setLinkErr("");
              const err = await onLink(p, g, link);
              if (err) { setLinkErr(err); setBusy(false); }
            }}>{busy ? "Lendo…" : "Usar link"}</button>
          </div>
          {linkErr && <p className="mt-1 text-sm font-semibold text-bad">{linkErr}</p>}
        </div>
        )}
        <div className="mt-6 flex justify-end"><button className="btn" onClick={onClose}>Fechar</button></div>
      </div>
    </div>
  );
}

function MiniCal({ posts }: { posts: Post[] }) {
  const dated = posts.filter((p) => p.scheduled_at);
  const weeks = useMemo(() => {
    if (!dated.length) return [];
    const keys = dated.map((p) => dayKey(p.scheduled_at!)).sort();
    const out: string[] = [];
    for (let w = mondayOf(keys[0]); w <= keys[keys.length - 1]; w = addDays(w, 7)) out.push(w);
    return out;
  }, [dated]);
  if (!weeks.length) return <p className="card mt-4 p-4 text-sm text-mute">Dê data aos posts abaixo e o calendário aparece aqui.</p>;
  const byDay: Record<string, Post[]> = {};
  dated.forEach((p) => { (byDay[dayKey(p.scheduled_at!)] ||= []).push(p); });
  const go = (pid: string) => document.getElementById(`post-${pid}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  return (
    <div className="card mt-4 overflow-x-auto p-3">
      <div className="grid min-w-[640px] grid-cols-7 gap-1 text-xs">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((w) => <div key={w} className="px-1 pb-1 font-semibold text-mute">{w}</div>)}
        {weeks.flatMap((w) => Array.from({ length: 7 }, (_, i) => {
          const k = addDays(w, i);
          return (
            <div key={k} className="min-h-16 rounded-md bg-paper p-1">
              <div className="text-[11px] text-mute">{ddmm(k)}</div>
              {(byDay[k] || []).map((p) => (
                <button key={p.id} onClick={() => go(p.id)} className="mt-0.5 block w-full truncate rounded bg-accent px-1 py-0.5 text-left text-[11px] font-semibold text-black">
                  {fmtDate(p.scheduled_at, true).slice(-5)} {KIND_LABEL[p.kind][0]}{p.number}
                </button>
              ))}
            </div>
          );
        }))}
      </div>
    </div>
  );
}

export default function Page() {
  return <Shell><Editor /></Shell>;
}

// Barra de progresso da publicação. A Meta não informa porcentagem, só "processando" ou "pronto":
// a barra mostra a etapa real e avança com o tempo enquanto a Meta processa.
function PublishProgress({ p, phase }: { p: Post; phase: "saving" | "sending" | null }) {
  const state = !p.posted ? p.ig_publish_state : null;
  const active = !!phase || !!state;
  const [now, setNow] = useState(() => Date.now());
  const [done, setDone] = useState(false);
  const wasActive = useRef(false);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  useEffect(() => {
    if (active) { wasActive.current = true; return; }
    if (wasActive.current && p.ig_media_id) {
      wasActive.current = false;
      setDone(true);
      const t = setTimeout(() => setDone(false), 5000);
      return () => clearTimeout(t);
    }
    wasActive.current = false;
  }, [active, p.ig_media_id]);

  if (!active && !done) return null;

  let pct = 100, label = "Publicado no Instagram ✓";
  if (!done) {
    const secs = state ? Math.max(0, (now - new Date(state.startedAt).getTime()) / 1000) : 0;
    if (state?.stage === "children") { pct = 25 + 20 * Math.min(1, secs / 60); label = "Meta processando as imagens do carrossel…"; }
    else if (state) { pct = 50 + 45 * (1 - Math.exp(-secs / 45)); label = `Meta processando a mídia… ${p.kind === "reels" ? "(Reels costuma levar 1 a 2 min)" : ""}`; }
    else if (phase === "sending") { pct = 15; label = "Enviando para a Meta…"; }
    else { pct = 5; label = "Salvando…"; }
  }
  return (
    <div className="mt-3" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Publicação no Instagram">
      <div className="flex items-center justify-between text-xs font-semibold">
        <span className={done ? "text-ok" : "text-accent"}>{label}</span>
        <span className="text-mute">{Math.round(pct)}%</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full transition-[width] duration-500 ${done ? "bg-ok" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Histórico de decisões do post: quem, quando, rodada, comentário e o que mudou de uma versão para outra. */
function PostHistory({ postId }: { postId: string }) {
  const [rows, setRows] = useState<Review[] | null>(null);
  useEffect(() => {
    supabase.from("post_reviews").select("*").eq("post_id", postId).order("created_at").then(({ data }) => setRows((data as Review[]) || []));
  }, [postId]);
  if (!rows) return <p className="mt-2 text-xs text-mute">Carregando histórico…</p>;
  if (!rows.length) return <p className="mt-2 text-xs text-mute">Nenhuma decisão registrada ainda.</p>;
  return (
    <ol className="mt-2 grid gap-1.5 border-l border-line pl-3 text-xs">
      {rows.map((r, i) => {
        const diff = i > 0 ? changedParts(rows[i - 1].snapshot, r.snapshot) : [];
        const tone = r.decision === "aprovado" ? "text-ok" : r.decision === "ajuste" ? "text-bad" : "text-ink";
        return (
          <li key={r.id}>
            <span className={`font-semibold ${tone}`}>{reviewText(r)}</span>
            <span className="text-mute"> · {fmtDate(r.created_at, true)}</span>
            {r.note && <span className="block text-ink/90">“{r.note}”</span>}
            {!!diff.length && <span className="block text-mute">Mudou desde a anterior: {diff.join(", ")}</span>}
          </li>
        );
      })}
    </ol>
  );
}

type PComment = { id: string; user_id: string | null; body: string; created_at: string };
/** Conversa interna sobre o post (o cliente não vê). @ avisa a pessoa marcada; quem está no card recebe aviso de cada comentário. */
function PostComments({ postId, team }: { postId: string; team: { me: string; members: Mentionable[] } }) {
  const [rows, setRows] = useState<PComment[] | null>(null);
  const [err, setErr] = useState("");
  const load = () => supabase.from("post_comments").select("id,user_id,body,created_at").eq("post_id", postId).order("created_at")
    .then(({ data }) => setRows((data as PComment[]) || []));
  useEffect(() => { load(); }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (uid: string | null) => { const m = team.members.find((x) => x.user_id === uid); return m ? m.name?.trim() || m.email.split("@")[0] : "Alguém"; };
  const send = async (body: string, mentions: string[]) => {
    setErr("");
    const { error } = await supabase.from("post_comments").insert({ post_id: postId, body, mentions });
    if (error) { setErr("Não deu para enviar. Tente de novo."); return false; }
    await load();
    return true;
  };
  const remove = async (id: string) => { await supabase.from("post_comments").delete().eq("id", id); load(); };
  return (
    <div className="mt-2 rounded-lg border border-line p-3">
      <p className="text-xs font-semibold text-mute">Conversa da equipe · o cliente não vê</p>
      {!rows ? <p className="mt-2 text-xs text-mute">Carregando…</p> : (
        <ul className="mt-2 grid gap-2.5">
          {rows.map((c) => (
            <li key={c.id}>
              <p className="text-xs text-mute"><b className="text-ink">{name(c.user_id)}</b> · {relT(c.created_at)}
                {c.user_id === team.me && <button className="ml-2 hover:text-bad" onClick={() => remove(c.id)}>apagar</button>}</p>
              <CommentText body={c.body} members={team.members} />
            </li>
          ))}
          {rows.length === 0 && <li className="text-xs text-mute">Nenhum comentário ainda. Use @ para chamar alguém.</li>}
        </ul>
      )}
      <MentionBox members={team.members} me={team.me} onSend={send} />
      {err && <p className="mt-1 text-xs text-bad" role="alert">{err}</p>}
    </div>
  );
}
