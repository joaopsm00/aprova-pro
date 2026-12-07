"use client";
import Link from "next/link";
import Avatar from "@/components/Avatar";

/** Cabeçalho das telas de etapa: etapa · alcance, título e uma linha de contexto. */
export function StageHeader({ kicker, title, sub }: { kicker: string; title: string; sub?: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-accent">{kicker}</p>
      <h1 className="title-wide text-[clamp(32px,5vw,52px)]">{title}</h1>
      {sub && <p className="mt-1 text-sm text-mute sm:text-[15px]">{sub}</p>}
    </div>
  );
}

/** Linha de cliente com estado, usada nas visões de todos os clientes. */
export function ClientRow({ href, client, title, detail, tone, right }: {
  href: string; client: { name: string; color: string; avatar_url: string | null }; title: string; detail?: React.ReactNode;
  tone?: "ok" | "warn" | "bad" | "mute"; right?: React.ReactNode;
}) {
  const dot = tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : tone === "bad" ? "bg-bad" : "bg-line";
  return (
    <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-paper">
      <Avatar name={client.name} color={client.color} url={client.avatar_url} className="size-9 text-sm" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[15px] font-bold"><span className="truncate">{client.name}</span><span className={`size-2 shrink-0 rounded-full ${dot}`} /></span>
        <span className="block truncate text-sm text-mute">{title}{detail ? <> · {detail}</> : null}</span>
      </span>
      {right && <span className="shrink-0 text-right text-sm">{right}</span>}
      <span className="shrink-0 text-mute" aria-hidden="true">›</span>
    </Link>
  );
}

export function Group({ title, count, children, empty }: { title: string; count: number; children: React.ReactNode; empty?: string }) {
  return (
    <section className="mt-8">
      <h2 className="text-[15px] font-extrabold tracking-tight">{title} <span className="font-semibold text-mute">{count}</span></h2>
      {count === 0 ? <p className="mt-2 text-sm text-mute">{empty || "Nada aqui."}</p> : <div className="card mt-3 divide-y divide-line overflow-hidden">{children}</div>}
    </section>
  );
}
