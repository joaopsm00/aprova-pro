"use client";
import { useEffect, useState } from "react";
import { cleanPhone } from "@/lib/gravacao";
import Shell from "@/components/Shell";
import { supabase, type Agency } from "@/lib/supabase";
import { thumb } from "@/lib/drive";
import MetaPortfolio from "@/components/MetaPortfolio";
import AgencyInvites from "@/components/AgencyInvites";
import NotifyPrefs from "@/components/NotifyPrefs";

type Member = { user_id: string; email: string; role: string };

const fileId = (s: string) => /\/d\/([\w-]{10,})/.exec(s)?.[1] || /[?&]id=([\w-]{10,})/.exec(s)?.[1] || null;

function Team() {
  const [ag, setAg] = useState<Agency | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [me, setMe] = useState("");
  const [saved, setSaved] = useState(false);
  const [waErr, setWaErr] = useState(false);

  const load = async () => {
    const [a, m, i, u] = await Promise.all([
      supabase.from("agency").select("*").single(),
      supabase.from("members").select("user_id,email,role").order("created_at"),
      supabase.from("invites").select("email").order("created_at"),
      supabase.auth.getUser(),
    ]);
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
  const isOwner = members.find((m) => m.user_id === me)?.role === "owner";
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  if (!ag) return <p className="text-mute">Carregando…</p>;
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <form className="card p-6" onSubmit={saveAg}>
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
        <button className="btn-pri mt-5">{saved ? "Salvo ✓" : "Salvar"}</button>
      </form>

      <section className="card p-6">
        <h2 className="text-2xl font-extrabold tracking-tight">Equipe</h2>
        <p className="text-sm text-mute">Convide pelo e-mail. A pessoa entra em <b className="text-ink">{origin}/login</b>, clica em “Primeiro acesso” e cria a senha.</p>
        <ul className="mt-4 divide-y divide-line">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 truncate">{m.email}</span>
              <span className="chip bg-ink/5">{m.role === "owner" ? "Dono" : "Equipe"}</span>
              {isOwner && m.user_id !== me && <button className="text-sm font-semibold text-bad" onClick={() => remove(m.user_id)}>Remover</button>}
            </li>
          ))}
          {invites.map((em) => (
            <li key={em} className="flex items-center gap-3 py-2.5 text-mute">
              <span className="min-w-0 flex-1 truncate">{em}</span>
              <span className="chip bg-warn/10 text-warn">Convidado</span>
              {isOwner && <button className="text-sm font-semibold hover:text-bad" onClick={() => uninvite(em)}>Cancelar</button>}
            </li>
          ))}
        </ul>
        {isOwner ? (
          <form className="mt-4 flex gap-2" onSubmit={invite}>
            <input className="field" type="email" placeholder="email@da-social-media.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail para convidar" />
            <button className="btn-pri shrink-0">Convidar</button>
          </form>
        ) : (
          <p className="mt-4 text-sm text-mute">Só o dono da conta convida ou remove pessoas da equipe.</p>
        )}
      </section>
      <NotifyPrefs />
      <MetaPortfolio />
      <AgencyInvites />
    </div>
  );
}

export default function Page() {
  return <Shell><Team /></Shell>;
}
