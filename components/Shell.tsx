"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import Logo, { Mark } from "@/components/Logo";
import Responsavel from "@/components/Responsavel";
import Bell from "@/components/Bell";
import SearchBox from "@/components/SearchBox";
import { accessOf, homeOf, pageOf, type Access, type CargoRow } from "@/lib/cargos";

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

/** Menu da conta: e-mail, ativar avisos do navegador e sair. Fecha ao clicar fora ou com Esc. */
const Ico = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0" aria-hidden><path d={d} /></svg>
);

/** Menu da conta: quem é, cargo, avisos do navegador, equipe e sair. Fecha ao clicar fora ou com Esc. */
function UserMenu({ email, name, cargo, askNotify, canTeam, onOut }: { email: string; name: string; cargo: string; askNotify: boolean; canTeam: boolean; onOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(askNotify);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setAsk(askNotify), [askNotify]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const shown = name || email.split("@")[0];
  const letter = (shown[0] || "?").toUpperCase();
  const item = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition-colors";
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" aria-label="Sua conta"
        className={`relative grid size-9 place-items-center rounded-full bg-gradient-to-br from-accent to-accent2 text-sm font-extrabold text-[#1a0d00] ring-2 transition ${open ? "ring-accent/60" : "ring-transparent hover:ring-accent/40"}`}>
        {letter}
        {ask && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-[#0f0d0c] bg-ok" aria-label="Avisos desligados" />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-30 w-72 origin-top-right overflow-hidden rounded-2xl border border-line bg-card shadow-2xl shadow-black/70">
          <div className="flex items-center gap-3 border-b border-line bg-paper/60 px-4 py-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-accent2 text-lg font-extrabold text-[#1a0d00]">{letter}</span>
            <span className="min-w-0">
              <span className="block truncate font-bold text-ink">{shown}</span>
              <span className="block truncate text-xs text-mute" title={email}>{email}</span>
              {cargo && <span className="mt-1 inline-block rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-bold text-accent">{cargo}</span>}
            </span>
          </div>
          <div className="grid gap-0.5 p-1.5">
            {ask && (
              <button role="menuitem" className={`${item} text-ink hover:bg-paper`}
                onClick={async () => { await Notification.requestPermission(); setAsk(Notification.permission === "default"); }}>
                <span className="grid size-8 place-items-center rounded-lg bg-ok/10 text-ok"><Ico d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></span>
                <span className="min-w-0"><span className="block">Ativar avisos</span><span className="block text-xs font-normal text-mute">Alertas mesmo com a aba fechada</span></span>
              </button>
            )}
            {canTeam && (
              <Link role="menuitem" href="/equipe" onClick={() => setOpen(false)} className={`${item} text-ink hover:bg-paper`}>
                <span className="grid size-8 place-items-center rounded-lg bg-raised text-mute"><Ico d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></span>
                <span className="min-w-0"><span className="block">Equipe, cargos e avisos</span><span className="block text-xs font-normal text-mute">Pessoas, convites, marca e o que te avisa</span></span>
              </Link>
            )}
            <Link role="menuitem" href="/lixeira" onClick={() => setOpen(false)} className={`${item} text-ink hover:bg-paper`}>
              <span className="grid size-8 place-items-center rounded-lg bg-raised text-mute"><Ico d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></span>
              <span className="min-w-0"><span className="block">Lixeira</span><span className="block text-xs font-normal text-mute">O que foi apagado volta por 30 dias</span></span>
            </Link>
          </div>
          <div className="border-t border-line p-1.5">
            <button role="menuitem" className={`${item} text-mute hover:bg-bad/10 hover:text-bad`} onClick={onOut}>
              <span className="grid size-8 place-items-center"><Ico d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></span>
              Sair
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Quem está logado, guardado entre telas: troca de tela abre na hora, sem esperar o banco de novo. */
type Who = { email: string; uid: string; access: Access; me: { name: string; cargo: string } };
let who: Who | null = null; // só em memória: na primeira carga servidor e navegador começam iguais
const readWho = () => who;
const saveWho = (w: Who | null) => { who = w; };

export default function Shell({ children }: { children: React.ReactNode }) {
  const [cached] = useState(readWho);
  const [state, setState] = useState<State>(cached ? "ok" : "loading");
  const [email, setEmail] = useState(cached?.email || "");
  const [uid, setUid] = useState(cached?.uid || "");
  const [access, setAccess] = useState<Access>(cached?.access || accessOf("member", null));
  const [me, setMe] = useState(cached?.me || { name: "", cargo: "" });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const router = useRouter();
  const path = usePathname();
  const live = useRef(false);

  useEffect(() => {
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      const s = data.session;
      if (!s) { saveWho(null); setState("out"); router.replace(`/login?next=${encodeURIComponent(path)}`); return; }
      setEmail(s.user.email || "");
      setUid(s.user.id);
      let { data: m, error: e1 } = await supabase.from("members").select("role,name,cargo:cargos(*)").eq("user_id", s.user.id).maybeSingle();
      if (e1) ({ data: m } = await supabase.from("members").select("role").eq("user_id", s.user.id).maybeSingle()); // banco sem cargos ainda
      const row = m as { role: string; name?: string | null; cargo?: CargoRow | null } | null;
      const meNow = { name: row?.name || "", cargo: row?.role === "owner" ? "Dono" : row?.cargo?.name || "" };
      setMe(meNow);
      const a = accessOf(row?.role, row?.cargo);
      setAccess(a);
      saveWho(row ? { email: s.user.email || "", uid: s.user.id, access: a, me: meNow } : null);
      // tela fora do cargo: volta para a primeira tela permitida
      const pg = pageOf(path);
      if (row && pg && !a.pages.includes(pg)) { router.replace(homeOf(a)); return; }
      setState(m ? "ok" : "noaccess");
    };
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { saveWho(null); router.replace("/login"); } });
    return () => sub.subscription.unsubscribe();
  }, [router, path]);

  // Avisos em tempo real: cliente abriu o link, aprovou ou pediu ajuste
  useEffect(() => {
    if (state !== "ok" || live.current || access.scope === "meu") return;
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
  }, [state, access.scope]);

  const out = async () => { saveWho(null); await supabase.auth.signOut(); router.replace("/login"); };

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

  const nav = [
    { href: "/", label: "Painel" },
    { href: "/demandas", label: "Demandas" },
    { href: "/calendario", label: "Calendário" },
    { href: "/gravacoes", label: "Gravações" },
    { href: "/relatorios", label: "Relatórios" },
    { href: "/equipe", label: "Equipe" },
  ].filter((n) => n.href !== "/equipe" && access.pages.includes(n.href)); // Equipe fica no menu da foto
  const askNotify = typeof Notification !== "undefined" && Notification.permission === "default";
  return (
    <div className="app-dark flex flex-col overflow-x-clip">
      <header className="sticky top-0 z-20 border-b border-line bg-[#0f0d0c]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-x-5 px-4 sm:gap-x-7">
          <Link href={homeOf(access)} aria-label="AprovaPost" className="shrink-0"><span className="sm:hidden"><Mark className="size-7" /></span><span className="hidden sm:inline"><Logo size="size-7" /></span></Link>
          <nav className="flex h-full min-w-0 flex-1 gap-4 overflow-x-auto whitespace-nowrap [scrollbar-width:none] sm:gap-6" aria-label="Seções">
            {nav.map((n) => {
              const on = n.href === "/" ? path === "/" || path.startsWith("/clientes") || path.startsWith("/entregas") : path.startsWith(n.href);
              return (
                <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
                  className={`relative flex h-full items-center text-sm font-semibold transition-colors ${on ? "text-ink" : "text-mute hover:text-ink"}`}>
                  {n.label}
                  {on && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-accent" />}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2.5 text-sm text-mute sm:gap-3">
            <SearchBox />
            <Bell userId={uid} />
            <UserMenu email={email} name={me.name} cargo={me.cargo} askNotify={askNotify} canTeam={access.pages.includes("/equipe")} onOut={out} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:py-10">{children}</main>
      <div className="mx-auto w-full max-w-6xl px-4 pb-8 pt-4">
        <div className="flex items-start justify-between gap-4 border-t border-line pt-5"><Responsavel compact /></div>
      </div>

      {/* avisos */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[70] grid w-[min(360px,calc(100vw-32px))] gap-2" aria-live="polite">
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
