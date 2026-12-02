"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import Logo from "@/components/Logo";

type State = "loading" | "out" | "noaccess" | "ok";
type Toast = { id: string; text: string; sub: string; href: string; tone: "view" | "ok" | "adj" };

export function eventText(kind: string, name: string | null, client: string, title: string, detail: string | null) {
  const who = name || "O cliente";
  if (kind === "view") return { text: `${who} abriu a entrega`, sub: `${client} · ${title}`, tone: "view" as const };
  if (kind === "approve_all") return { text: `${who} aprovou o planejamento`, sub: `${client} · ${title}${detail ? ` · ${detail}` : ""}`, tone: "ok" as const };
  if (kind === "undo") return { text: `${who} desfez: ${detail || "um post"}`, sub: `${client} · ${title}`, tone: "adj" as const };
  if (kind === "approve") return { text: `${who} aprovou ${detail || "um post"}`, sub: `${client} · ${title}`, tone: "ok" as const };
  return { text: `${who} pediu ajuste`, sub: `${client} · ${detail || title}`, tone: "adj" as const };
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("loading");
  const [email, setEmail] = useState("");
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
    return <div className="app-dark grid min-h-screen place-items-center text-mute">Carregando…</div>;

  if (state === "noaccess")
    return (
      <div className="app-dark grid min-h-screen place-items-center p-6">
        <div className="card max-w-md p-8">
          <Logo />
          <h1 className="mt-6 text-2xl font-bold">Sem acesso ainda</h1>
          <p className="mt-2 text-mute">A conta <b className="text-ink">{email}</b> não está na equipe. Peça para alguém da equipe adicionar este e-mail em Equipe e depois entre de novo.</p>
          <button className="btn mt-6" onClick={out}>Sair</button>
        </div>
      </div>
    );

  const nav = [
    { href: "/", label: "Painel" },
    { href: "/equipe", label: "Equipe e marca" },
  ];
  const askNotify = typeof Notification !== "undefined" && Notification.permission === "default";
  return (
    <div className="app-dark">
      <header className="sticky top-0 z-20 border-b border-line bg-[#090909]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" aria-label="AprovaPost"><Logo /></Link>
          <nav className="flex gap-1">
            {nav.map((n) => {
              const on = n.href === "/" ? path === "/" || path.startsWith("/clientes") || path.startsWith("/entregas") : path.startsWith(n.href);
              return <Link key={n.href} href={n.href} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${on ? "bg-accent text-black" : "text-mute hover:text-ink"}`}>{n.label}</Link>;
            })}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-mute">
            {askNotify && <button className="hidden font-semibold text-accent hover:underline sm:inline" onClick={() => Notification.requestPermission()}>Ativar avisos</button>}
            <span className="hidden sm:inline">{email}</span>
            <button onClick={out} className="font-semibold text-ink hover:underline">Sair</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">{children}</main>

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
