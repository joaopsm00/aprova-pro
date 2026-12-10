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
function UserMenu({ email, askNotify, onOut }: { email: string; askNotify: boolean; onOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(askNotify);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const letter = (email[0] || "?").toUpperCase();
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Sua conta"
        className={`relative grid size-9 place-items-center rounded-full border text-sm font-bold text-ink transition ${open ? "border-accent bg-accent/10" : "border-line bg-raised hover:border-mute/60"}`}>
        {letter}
        {ask && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-[#0f0d0c] bg-accent" />}
      </button>
      {open && (
        <div className="card absolute right-0 top-11 z-30 w-64 p-1.5 shadow-2xl shadow-black/60">
          <p className="truncate px-3 py-2 text-xs text-mute" title={email}>{email}</p>
          {ask && (
            <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-accent hover:bg-paper"
              onClick={async () => { await Notification.requestPermission(); setAsk(Notification.permission === "default"); }}>
              <span className="size-2 rounded-full bg-accent" /> Ativar avisos no navegador
            </button>
          )}
          <button className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink hover:bg-paper" onClick={onOut}>Sair</button>
        </div>
      )}
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("loading");
  const [email, setEmail] = useState("");
  const [uid, setUid] = useState("");
  const [access, setAccess] = useState<Access>(accessOf("member", null));
  const [toasts, setToasts] = useState<Toast[]>([]);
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
      let { data: m, error: e1 } = await supabase.from("members").select("role,cargo:cargos(*)").eq("user_id", s.user.id).maybeSingle();
      if (e1) ({ data: m } = await supabase.from("members").select("role").eq("user_id", s.user.id).maybeSingle()); // banco sem cargos ainda
      const row = m as { role: string; cargo: CargoRow | null } | null;
      const a = accessOf(row?.role, row?.cargo);
      setAccess(a);
      // tela fora do cargo: volta para a primeira tela permitida
      const pg = pageOf(path);
      if (row && pg && !a.pages.includes(pg)) { router.replace(homeOf(a)); return; }
      setState(m ? "ok" : "noaccess");
    };
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") router.replace("/login"); });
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

  const nav = [
    { href: "/", label: "Painel" },
    { href: "/demandas", label: "Demandas" },
    { href: "/calendario", label: "Calendário" },
    { href: "/gravacoes", label: "Gravações" },
    { href: "/relatorios", label: "Relatórios" },
    { href: "/equipe", label: "Equipe" },
  ].filter((n) => access.pages.includes(n.href));
  const askNotify = typeof Notification !== "undefined" && Notification.permission === "default";
  return (
    <div className="app-dark flex flex-col">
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
            <UserMenu email={email} askNotify={askNotify} onOut={out} />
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
