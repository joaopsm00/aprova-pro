"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import Logo, { Mark } from "@/components/Logo";
import Responsavel from "@/components/Responsavel";
import Bell from "@/components/Bell";
import { BottomNav, DesktopSidebar, Drawer, GlobalNew } from "@/components/Nav";

type State = "loading" | "out" | "noaccess" | "ok";
type Toast = { id: string; text: string; sub: string; href: string; tone: "view" | "ok" | "adj" };

export function eventText(kind: string, name: string | null, client: string, title: string, detail: string | null) {
  const who = name || "O cliente";
  if (kind === "plan_approve_all") return { text: `${who} aprovou o cronograma`, sub: `${client} · ${title}${detail ? ` · ${detail}` : ""}`, tone: "ok" as const };
  if (kind === "plan_approve") return { text: `${who} aprovou no cronograma: ${detail || "um item"}`, sub: `${client} · ${title}`, tone: "ok" as const };
  if (kind === "plan_adjust") return { text: `${who} pediu ajuste no cronograma`, sub: `${client} · ${detail || title}`, tone: "adj" as const };
  if (kind === "plan_undo") return { text: `${who} desfez no cronograma: ${detail || "um item"}`, sub: `${client} · ${title}`, tone: "adj" as const };
  if (kind === "view") return { text: `${who} abriu a entrega`, sub: `${client} · ${title}`, tone: "view" as const };
  if (kind === "approve_all") return { text: `${who} aprovou o planejamento`, sub: `${client} · ${title}${detail ? ` · ${detail}` : ""}`, tone: "ok" as const };
  if (kind === "undo") return { text: `${who} desfez: ${detail || "um post"}`, sub: `${client} · ${title}`, tone: "adj" as const };
  if (kind === "approve") return { text: `${who} aprovou ${detail || "um post"}`, sub: `${client} · ${title}`, tone: "ok" as const };
  return { text: `${who} pediu ajuste`, sub: `${client} · ${detail || title}`, tone: "adj" as const };
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("loading");
  const [email, setEmail] = useState("");
  const [uid, setUid] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [menu, setMenu] = useState(false);
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const live = useRef(false);

  useEffect(() => {
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      const s = data.session;
      if (!s) { setState("out"); router.replace(`/login?next=${encodeURIComponent(path)}`); return; }
      setEmail(s.user.email || "");
      setUid(s.user.id);
      const { data: m } = await supabase.from("members").select("user_id").eq("user_id", s.user.id).maybeSingle();
      setState(m ? "ok" : "noaccess");
    };
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") router.replace("/login"); });
    return () => sub.subscription.unsubscribe();
  }, [router, path]);

  // Avisos em tempo real: cliente abriu o link, aprovou ou pediu ajuste
  useEffect(() => {
    if (state !== "ok" || live.current) return;
    live.current = true;
    const ch = supabase.channel("client-events")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "client_events" }, async (msg) => {
        const e = msg.new as { id: string; kind: string; name: string | null; detail: string | null; delivery_id: string; client_id: string };
        const [{ data: c }, { data: d }] = await Promise.all([
          supabase.from("clients").select("name").eq("id", e.client_id).maybeSingle(),
          supabase.from("deliveries").select("title").eq("id", e.delivery_id).maybeSingle(),
        ]);
        const t = eventText(e.kind, e.name, c?.name || "", d?.title || "", e.detail);
        setToasts((x) => [...x.slice(-3), { id: e.id, href: `/entregas/${e.delivery_id}`, ...t }]);
        setTimeout(() => setToasts((x) => x.filter((y) => y.id !== e.id)), 9000);
        try { if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) new Notification(t.text, { body: t.sub, icon: "/icon.svg" }); } catch {}
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); live.current = false; };
  }, [state]);

  const out = async () => { await supabase.auth.signOut(); router.replace("/login"); };

  if (state === "loading" || state === "out")
    return <div className="app-dark grid min-h-screen place-items-center" aria-busy="true"><span className="sr-only">Carregando…</span><span className="animate-pulse motion-reduce:animate-none"><Mark className="size-12" /></span></div>;

  if (state === "noaccess")
    return (
      <div className="app-dark grid min-h-screen place-items-center p-6">
        <div className="card max-w-md p-8">
          <Logo />
          <h1 className="mt-6 text-2xl font-bold">Sem acesso ainda</h1>
          <p className="mt-2 text-mute">O AprovaPost funciona só por convite, e a conta <b className="text-ink">{email}</b> ainda não está em nenhuma agência. Peça ao dono da sua agência para convidar este e-mail em Equipe e depois entre de novo.</p>
          <button className="btn mt-6" onClick={out}>Sair</button>
        </div>
      </div>
    );

  const askNotify = typeof Notification !== "undefined" && Notification.permission === "default";
  return (
    <div className="app-dark flex flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-[#0f0d0c]/90 backdrop-blur-md">
        <div className="flex h-14 items-center gap-3 px-4">
          <button onClick={() => setMenu(true)} aria-label="Abrir menu" className="-ml-1 grid size-9 place-items-center rounded-lg text-ink/80 hover:bg-paper lg:hidden">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <Link href="/" aria-label="AprovaPost · Hoje" className="shrink-0"><Logo size="size-7" /></Link>
          <button onClick={() => setCreating(true)} className="btn-pri ml-6 hidden h-9 lg:inline-flex">+ Nova demanda</button>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Bell userId={uid} />
            <Profile email={email} askNotify={askNotify} onOut={out} />
          </div>
        </div>
      </header>
      <Suspense>
        <DesktopSidebar />
        <Drawer open={menu} onClose={() => setMenu(false)} />
        <BottomNav onMenu={() => setMenu(true)} onNew={() => setCreating(true)} />
        {creating && <GlobalNew onClose={() => setCreating(false)} />}
      </Suspense>
      <div className="flex flex-1 flex-col lg:pl-60">
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">{children}</main>
      <div className="mx-auto w-full max-w-6xl px-4 pb-8 pt-4">
        <div className="border-t border-line pt-5"><Responsavel compact /></div>
      </div>

      </div>

      {/* avisos */}
      <div className="pointer-events-none fixed bottom-24 right-4 z-[70] lg:bottom-4 grid w-[min(360px,calc(100vw-32px))] gap-2" aria-live="polite">
        {toasts.map((t) => (
          <Link key={t.id} href={t.href} className="pointer-events-auto card flex items-start gap-3 p-3 shadow-2xl shadow-black/60 hover:border-accent">
            <span className={`mt-1 size-2.5 shrink-0 rounded-full ${t.tone === "ok" ? "bg-ok" : t.tone === "adj" ? "bg-warn" : "bg-accent"}`} />
            <span className="min-w-0">
              <span className="block text-sm font-bold">{t.text}</span>
              <span className="block truncate text-xs text-mute">{t.sub}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Perfil: e-mail, equipe e configurações, avisos do navegador e sair. */
function Profile({ email, askNotify, onOut }: { email: string; askNotify: boolean; onOut: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const ini = (email.split("@")[0] || "?").slice(0, 2).toUpperCase();
  return (
    <div className="relative" ref={box}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Perfil e configurações"
        className="grid size-9 place-items-center rounded-full bg-[#3a332c] text-xs font-bold text-ink hover:ring-2 hover:ring-line">{ini}</button>
      {open && (
        <div className="card absolute right-0 top-11 z-50 grid w-64 p-1.5 shadow-2xl shadow-black/60">
          <p className="truncate px-3 pb-2 pt-1.5 text-xs text-mute">{email}</p>
          <Link href="/equipe" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-semibold hover:bg-paper">Equipe, marca e integrações</Link>
          {askNotify && <button onClick={() => { Notification.requestPermission(); setOpen(false); }} className="rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-accent hover:bg-paper">Ativar avisos no navegador</button>}
          <button onClick={onOut} className="rounded-lg px-3 py-2.5 text-left text-sm font-semibold hover:bg-paper">Sair</button>
        </div>
      )}
    </div>
  );
}
