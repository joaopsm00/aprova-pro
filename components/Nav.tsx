"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import NewTaskSheet from "@/components/NewTaskSheet";
import { supabase } from "@/lib/supabase";
import { TASK_SELECT, type Board, type ClientLite, type Column, type Label, type LabelGroup, type Member, type Task } from "@/lib/tasks";

// Navegação no estilo ClickUp:
// - barra de baixo (celular): Hoje · Avisos · + · Clientes · Agenda
// - menu lateral (fixo no computador, deslizante no celular): atalhos + clientes com seus meses
// - dentro de um mês: caminho no topo e abas (Cronograma, Quadro, Calendário, Aprovação)

type C = { id: string; name: string; color: string };
type D = { id: string; title: string; client_id: string; created_at: string };

const I = {
  hoje: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  avisos: <path d="M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4z" />,
  clientes: <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6" /></>,
  agenda: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  quadro: <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="10" rx="1.5" /><rect x="17" y="4" width="4" height="13" rx="1.5" /></>,
  plano: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  aprovacao: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>,
  dados: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
};
const Ico = ({ d, className = "size-5" }: { d: React.ReactNode; className?: string }) =>
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;

/** Mês aberto agora (para destacar no menu e preencher o +). */
function useCurrent() {
  const path = usePathname();
  const sp = useSearchParams();
  const entrega = /^\/entregas\/([^/]+)/.exec(path)?.[1] || null;
  const cliente = /^\/clientes\/([^/]+)/.exec(path)?.[1] || sp.get("cliente");
  return { path, deliveryId: entrega || sp.get("mes"), clientId: cliente };
}

/** Clientes e meses, carregados uma vez por tela. */
function useTree() {
  const [clients, setClients] = useState<C[]>([]);
  const [months, setMonths] = useState<D[]>([]);
  useEffect(() => {
    Promise.all([
      supabase.from("clients").select("id,name,color").eq("archived", false).order("name"),
      supabase.from("deliveries").select("id,title,client_id,created_at").order("created_at", { ascending: false }).limit(200),
    ]).then(([c, d]) => { setClients((c.data as C[]) || []); setMonths((d.data as D[]) || []); });
  }, []);
  return { clients, months };
}

/** Conteúdo do menu lateral: atalhos, visões da agência e clientes com meses. */
function SideContent({ onPick }: { onPick?: () => void }) {
  const { path, deliveryId, clientId } = useCurrent();
  const { clients, months } = useTree();
  const [openC, setOpenC] = useState<string | null>(null);
  useEffect(() => { if (clientId) setOpenC(clientId); }, [clientId]);
  const cliente = /^\/clientes\/([^/]+)/.exec(path)?.[1];
  const item = (href: string, label: string, icon: React.ReactNode, on: boolean) => (
    <Link href={href} onClick={onPick} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold ${on ? "bg-paper text-ink" : "text-mute hover:bg-paper hover:text-ink"}`}>
      <Ico d={icon} className="size-[18px]" />{label}
    </Link>
  );
  return (
    <nav aria-label="Menu" className="grid gap-0.5">
      {item("/", "Hoje", I.hoje, path === "/")}
      {item("/avisos", "Avisos", I.avisos, path === "/avisos")}
      {item("/agenda", "Agenda", I.agenda, path === "/agenda")}
      <p className="mt-4 px-3 pb-1 text-xs font-semibold text-mute">Agência</p>
      {item("/demandas", "Quadro da equipe", I.quadro, path === "/demandas" && !clientId)}
      {item("/plano", "Cronogramas", I.plano, path === "/plano")}
      {item("/aprovacao", "Aprovações", I.aprovacao, path === "/aprovacao")}
      {item("/dados", "Dados", I.dados, path === "/dados")}
      <div className="mt-4 flex items-center justify-between px-3 pb-1">
        <Link href="/clientes" onClick={onPick} className={`text-xs font-semibold ${path === "/clientes" ? "text-ink" : "text-mute hover:text-ink"}`}>Clientes</Link>
      </div>
      {clients.map((c) => {
        const ms = months.filter((m) => m.client_id === c.id).slice(0, 6);
        const open = openC === c.id;
        return (
          <div key={c.id}>
            <div className={`flex items-center rounded-lg ${cliente === c.id ? "bg-paper" : "hover:bg-paper"}`}>
              <button onClick={() => setOpenC(open ? null : c.id)} aria-expanded={open} aria-label={`${open ? "Fechar" : "Abrir"} meses de ${c.name}`}
                className="grid size-8 shrink-0 place-items-center text-mute hover:text-ink">
                <svg viewBox="0 0 24 24" className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
              </button>
              <Link href={`/clientes/${c.id}`} onClick={onPick} className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-sm font-semibold">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
                <span className="truncate">{c.name}</span>
              </Link>
            </div>
            {open && (
              <div className="ml-8 grid border-l border-line pl-2">
                {ms.length === 0 && <Link href={`/clientes/${c.id}`} onClick={onPick} className="px-2 py-1.5 text-sm text-mute hover:text-ink">+ Criar o primeiro mês</Link>}
                {ms.map((m) => (
                  <Link key={m.id} href={`/entregas/${m.id}`} onClick={onPick}
                    className={`truncate rounded-md px-2 py-1.5 text-sm ${deliveryId === m.id ? "bg-paper font-semibold text-ink" : "text-mute hover:text-ink"}`}>{m.title}</Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** Menu lateral fixo (computador). */
export function DesktopSidebar() {
  return (
    <aside className="fixed bottom-0 left-0 top-14 z-20 hidden w-60 overflow-y-auto border-r border-line bg-[#0f0d0c] px-2 py-4 lg:block">
      <SideContent />
    </aside>
  );
}

/** Menu lateral deslizante (celular e tablet). */
export function Drawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = usePathname();
  useEffect(() => { onClose(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = o; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="absolute inset-y-0 left-0 w-[min(300px,85vw)] overflow-y-auto overscroll-contain border-r border-line bg-[#0f0d0c] px-2 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <SideContent onPick={onClose} />
      </div>
    </div>
  );
}

/** Barra de baixo (celular e tablet). O + cria uma demanda de qualquer lugar. */
export function BottomNav({ onMenu, onNew }: { onMenu: () => void; onNew: () => void }) {
  const { path, clientId } = useCurrent();
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => { document.body.style.paddingBottom = mq.matches ? "" : "calc(4.5rem + env(safe-area-inset-bottom))"; };
    apply(); mq.addEventListener("change", apply);
    return () => { mq.removeEventListener("change", apply); document.body.style.paddingBottom = ""; };
  }, []);
  const tab = (href: string, label: string, icon: React.ReactNode, on: boolean) => (
    <Link href={href} aria-current={on ? "page" : undefined} className={`flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-semibold ${on ? "text-ink" : "text-mute"}`}>
      <Ico d={icon} className={`size-5 ${on ? "text-accent" : ""}`} />{label}
    </Link>
  );
  const inClient = !!clientId || /^\/(entregas|clientes)/.test(path);
  return (
    <nav aria-label="Navegação" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#0f0d0c]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5 items-center">
        {tab("/", "Hoje", I.hoje, path === "/")}
        {tab("/avisos", "Avisos", I.avisos, path === "/avisos")}
        <button onClick={onNew} aria-label="Criar demanda" className="mx-auto grid size-11 place-items-center rounded-full bg-accent text-2xl font-light text-[#120c06] shadow-lg shadow-black/40 active:scale-95">+</button>
        <button onClick={onMenu} className={`flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-semibold ${inClient ? "text-ink" : "text-mute"}`}>
          <Ico d={I.clientes} className={`size-5 ${inClient ? "text-accent" : ""}`} />Clientes
        </button>
        {tab("/agenda", "Agenda", I.agenda, path === "/agenda")}
      </div>
    </nav>
  );
}

/** Criar demanda de qualquer tela: carrega o mínimo e abre a mesma folha do quadro. */
export function GlobalNew({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { clientId, deliveryId } = useCurrent();
  const [b, setB] = useState<Board | null>(null);
  const [cid, setCid] = useState<string | null>(clientId);
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      const [c, g, l, m, cl, t] = await Promise.all([
        supabase.from("task_columns").select("id,name,color,position,role,start_kinds").order("position"),
        supabase.from("label_groups").select("id,name,position,exclusive").order("position"),
        supabase.from("labels").select("id,group_id,name,color,position").order("position"),
        supabase.from("members").select("user_id,email,name").order("created_at"),
        supabase.from("clients").select("id,name,color,avatar_url").eq("archived", false).order("name"),
        supabase.from("tasks").select(TASK_SELECT).not("post_id", "is", null),
      ]);
      // dentro de um mês, o cliente vem do próprio mês
      if (!clientId && deliveryId) {
        const { data } = await supabase.from("deliveries").select("client_id").eq("id", deliveryId).maybeSingle();
        if (data) setCid(data.client_id);
      }
      setB({ me: u.user?.id || "", columns: (c.data as Column[]) || [], groups: (g.data as LabelGroup[]) || [], labels: (l.data as Label[]) || [],
        members: (m.data as Member[]) || [], clients: (cl.data as ClientLite[]) || [], tasks: (t.data as unknown as Task[]) || [] });
    })();
  }, [clientId, deliveryId]);
  if (!b) return null;
  return <NewTaskSheet b={b} clientId={cid} deliveryId={deliveryId} onClose={onClose} onCreated={(id) => { onClose(); router.push(`/demandas?d=${id}`); }} />;
}
