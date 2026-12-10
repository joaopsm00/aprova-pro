"use client";
import { useEffect, useState } from "react";
import { cleanPhone } from "@/lib/gravacao";
import Shell from "@/components/Shell";
import { supabase, type Agency } from "@/lib/supabase";
import { thumb } from "@/lib/drive";
import MetaPortfolio from "@/components/MetaPortfolio";
import AgencyInvites from "@/components/AgencyInvites";
import NotifyPrefs from "@/components/NotifyPrefs";
import { accessOf, type CargoRow } from "@/lib/cargos";
import CargosEditor from "@/components/CargosEditor";

type Member = { user_id: string; email: string; role: string; name?: string | null; cargo_id?: string | null; cargo?: CargoRow | null };

const fileId = (s: string) => /\/d\/([\w-]{10,})/.exec(s)?.[1] || /[?&]id=([\w-]{10,})/.exec(s)?.[1] || null;

function Team() {
  const [ag, setAg] = useState<Agency | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [me, setMe] = useState("");
  const [saved, setSaved] = useState(false);
  const [waErr, setWaErr] = useState(false);
  const [cargos, setCargos] = useState<CargoRow[]>([]);
  const [hasCargos, setHasCargos] = useState(false);

  const load = async () => {
    const [a, m, i, u, c] = await Promise.all([
      supabase.from("agency").select("*").single(),
      supabase.from("members").select("*,cargo:cargos(*)").order("created_at")
        .then((r) => (r.error ? supabase.from("members").select("*").order("created_at") : r)),
      supabase.from("invites").select("email").order("created_at"),
      supabase.auth.getUser(),
      supabase.from("cargos").select("*").order("position").order("created_at"),
    ]);
    setCargos((c.data as CargoRow[]) || []); setHasCargos(!c.error);
    setAg(a.data as Agency); setMembers((m.data as Member[]) || []); setInvites(((i.data as { email: string }[]) || []).map((x) => x.email));
    setMe(u.data.user?.id || "");
  };
  useEffect(() => { load(); }, []);

  const saveAg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ag) return;
    const raw = ag.logo_url?.trim() || "";
    const id = fileId(raw);
    const logo = id ? thumb(id, 1000) : raw || null;
    // campos novos só vão quando o banco já tem a coluna (veio no select *)
    const extra: Partial<Agency> = {};
    if ("max_rounds" in ag) extra.max_rounds = ag.max_rounds || null;
    if ("whatsapp" in ag) {
      const w = cleanPhone(ag.whatsapp || "");
      if ((ag.whatsapp || "").trim() && !w) { setWaErr(true); return; }
      extra.whatsapp = w;
    }
    setWaErr(false);
    await supabase.from("agency").update({ name: ag.name, reminders: ag.reminders, logo_url: logo, ...extra }).eq("id", ag.id);
    setAg({ ...ag, logo_url: logo, ...extra });
    setSaved(true); setTimeout(() => setSaved(false), 2000);
  };
  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (!em) return;
    await supabase.from("invites").upsert({ email: em });
    setEmail(""); load();
  };
  const uninvite = async (em: string) => { await supabase.from("invites").delete().eq("email", em); load(); };
  const remove = async (uid: string) => { await supabase.from("members").delete().eq("user_id", uid); load(); };
  const meRow = members.find((m) => m.user_id === me);
  const isOwner = meRow?.role === "owner";
  const hasCargo = hasCargos;
  const isManager = hasCargos ? accessOf(meRow?.role, meRow?.cargo).manage : isOwner;
  const [memErr, setMemErr] = useState("");
  const [copied, setCopied] = useState(false);
  const setProfile = async (uid: string, name: string | null, cargo?: string | null) => {
    setMemErr("");
    const setCargo = cargo !== undefined;
    setMembers((ms) => ms.map((m) => (m.user_id === uid ? { ...m, ...(name !== null ? { name } : {}), ...(setCargo ? { cargo_id: cargo, cargo: cargos.find((c) => c.id === cargo) || null } : {}) } : m)));
    const { error } = await supabase.rpc("set_member_profile", { p_user: uid, p_name: name, p_cargo: cargo ?? null, p_set_cargo: setCargo });
    if (error) { setMemErr(error.message); load(); }
  };
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  if (!ag) return <p className="text-mute">Carregando…</p>;
  return (
    <div className="grid gap-8 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
      <form className="card p-6" onSubmit={saveAg}>
        <fieldset disabled={!isManager} className="contents">
        <h1 className="title-wide text-[32px]">Marca da agência</h1>
        <p className="text-sm text-mute">Aparece na apresentação que o cliente recebe.</p>
        <label className="label mt-5" htmlFor="an">Nome</label>
        <input id="an" className="field" value={ag.name} onChange={(e) => setAg({ ...ag, name: e.target.value })} />
        <label className="label mt-4" htmlFor="al">Logo (link de uma imagem no Drive, fundo transparente)</label>
        <input id="al" className="field" value={ag.logo_url || ""} placeholder="https://drive.google.com/file/d/…" onChange={(e) => setAg({ ...ag, logo_url: e.target.value })} />
        {ag.logo_url && <div className="mt-3 inline-block rounded-lg bg-black p-4"><img src={ag.logo_url} alt="Logo" className="h-12 w-auto" referrerPolicy="no-referrer" /></div>}
        <label className="label mt-4" htmlFor="ar">Lembretes padrão</label>
        <textarea id="ar" className="field min-h-32" value={ag.reminders} onChange={(e) => setAg({ ...ag, reminders: e.target.value })} />
        {"max_rounds" in ag && <>
        <label className="label mt-4" htmlFor="amr">Limite padrão de rodadas de ajuste por post</label>
        <input id="amr" type="number" min={1} max={20} inputMode="numeric" className="field w-28" placeholder="Sem limite" value={ag.max_rounds ?? ""}
          onChange={(e) => setAg({ ...ag, max_rounds: e.target.value ? Math.min(20, Math.max(1, Number(e.target.value))) : null })} />
        <p className="mt-1 text-xs text-mute">Cada cliente pode ter o seu. Passar do limite só avisa no post.</p>
        </>}
        {"whatsapp" in ag && <>
          <label className="label mt-4" htmlFor="awa">WhatsApp da agência</label>
          <input id="awa" className="field w-60" inputMode="tel" placeholder="(11) 99999-0000" value={ag.whatsapp || ""} onChange={(e) => setAg({ ...ag, whatsapp: e.target.value })} />
          <p className={`mt-1 text-xs ${waErr ? "text-bad" : "text-mute"}`}>{waErr ? "Número inválido. Use DDD + número." : "Aparece para o cliente no link, para falar com vocês sobre a gravação."}</p>
        </>}
        {isManager ? <button className="btn-pri mt-5">{saved ? "Salvo ✓" : "Salvar"}</button>
          : <p className="mt-5 text-sm text-mute">Só o gestor muda a marca e os dados da agência.</p>}
        </fieldset>
      </form>

      <section className="card min-w-0 p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-2xl font-extrabold tracking-tight">Equipe</h2>
          <span className="text-sm text-mute">{members.length} {members.length === 1 ? "pessoa" : "pessoas"}</span>
        </div>
        <ul className="mt-4 grid gap-2">
          {members.map((m) => (
            <MemberRow key={m.user_id} m={m} me={me} cargos={cargos} hasCargo={hasCargo} isManager={isManager} canRemove={isOwner && m.user_id !== me}
              onName={(v) => setProfile(m.user_id, v)} onCargo={(v) => setProfile(m.user_id, null, v)} onRemove={() => { if (window.confirm(`Remover ${m.name || m.email} da equipe?`)) remove(m.user_id); }} />
          ))}
          {invites.map((em) => (
            <li key={em} className="flex items-center gap-3 rounded-xl border border-dashed border-line px-3 py-2.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-full border border-dashed border-mute/50 text-mute">@</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{em}</span>
                <span className="block text-xs text-warn">Convite enviado · ainda não entrou</span>
              </span>
              {isManager && <button className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-mute hover:bg-bad/10 hover:text-bad" onClick={() => uninvite(em)}>Cancelar</button>}
            </li>
          ))}
        </ul>
        {memErr && <p className="mt-2 text-sm text-bad">{memErr}</p>}
        {isManager ? (
          <div className="mt-5 rounded-xl border border-line bg-paper/50 p-4">
            <p className="text-sm font-bold">Convidar pessoa</p>
            <form className="mt-2 flex gap-2" onSubmit={invite}>
              <input className="field" type="email" placeholder="email@exemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail para convidar" />
              <button className="btn-pri shrink-0">Convidar</button>
            </form>
            <p className="mt-2 text-xs text-mute">
              A pessoa abre <button type="button" className="font-semibold text-accent hover:underline" onClick={() => { navigator.clipboard?.writeText(`${origin}/login`); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                {copied ? "link copiado ✓" : "o link de acesso (copiar)"}</button>, clica em “Primeiro acesso” e cria a senha.
            </p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-mute">Só quem gerencia a agência convida pessoas.</p>
        )}
      </section>
      {hasCargos && <CargosEditor cargos={cargos} canEdit={isManager} onChange={load} />}
      <NotifyPrefs />
      <MetaPortfolio />
      <AgencyInvites />
    </div>
  );
}

/** Uma pessoa da equipe: inicial, nome (editável), e-mail, cargo e remover. */
function MemberRow({ m, me, cargos, hasCargo, isManager, canRemove, onName, onCargo, onRemove }: {
  m: Member; me: string; cargos: CargoRow[]; hasCargo: boolean; isManager: boolean; canRemove: boolean;
  onName: (v: string) => void; onCargo: (v: string | null) => void; onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(m.name || "");
  const shown = m.name || m.email.split("@")[0];
  const canName = hasCargo && (isManager || m.user_id === me);
  const save = () => { setEditing(false); if ((val.trim() || null) !== (m.name || null)) onName(val); };
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-raised px-3 py-2.5">
      <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-extrabold ${m.role === "owner" ? "bg-gradient-to-br from-accent to-accent2 text-[#1a0d00]" : "bg-paper text-ink"}`}>
        {(shown[0] || "?").toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        {editing ? (
          <input autoFocus className="field h-8 py-0.5 text-sm" placeholder="Nome" aria-label={`Nome de ${m.email}`} value={val}
            onChange={(e) => setVal(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") { setVal(m.name || ""); setEditing(false); } }} />
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-bold text-ink">{shown}</span>
            {m.user_id === me && <span className="shrink-0 text-xs text-mute">(você)</span>}
            {canName && (
              <button className="shrink-0 rounded p-1 text-mute hover:bg-paper hover:text-accent" onClick={() => { setVal(m.name || ""); setEditing(true); }} aria-label={`Editar nome de ${m.email}`} title="Editar nome">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5" aria-hidden><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
              </button>
            )}
          </span>
        )}
        <span className="block truncate text-xs text-mute">{m.email}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {m.role === "owner" ? <span className="chip bg-accent/10 text-accent">Dono</span>
          : hasCargo && (isManager && m.user_id !== me ? (
            <select className="field h-9 w-auto py-1 text-sm" aria-label={`Cargo de ${m.email}`} value={m.cargo_id || ""} onChange={(e) => onCargo(e.target.value || null)}>
              <option value="">Sem cargo</option>
              {cargos.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          ) : <span className="chip bg-paper text-ink">{m.cargo?.name || "Sem cargo"}</span>)}
        {canRemove && (
          <button className="grid size-9 place-items-center rounded-lg text-mute hover:bg-bad/10 hover:text-bad" onClick={onRemove} aria-label={`Remover ${m.email}`} title="Remover da equipe">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></svg>
          </button>
        )}
      </span>
    </li>
  );
}

export default function Page() {
  return <Shell><Team /></Shell>;
}
