"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Inv = { email: string; agency_name: string; created_at: string };

/** Só para o administrador da plataforma: libera uma agência nova por e-mail. */
export default function AgencyInvites() {
  const [admin, setAdmin] = useState(false);
  const [list, setList] = useState<Inv[]>([]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const { data: ok } = await supabase.rpc("is_platform_admin");
    setAdmin(!!ok);
    if (ok) {
      const { data } = await supabase.from("agency_invites").select("email,agency_name,created_at").order("created_at");
      setList((data as Inv[]) || []);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!admin) return null;
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const em = email.trim().toLowerCase(), nm = name.trim();
    if (!em || !nm) { setErr("Preencha o e-mail e o nome da agência."); return; }
    const { error } = await supabase.from("agency_invites").upsert({ email: em, agency_name: nm });
    if (error) { setErr("Não consegui salvar o convite."); return; }
    setEmail(""); setName(""); load();
  };
  const cancel = async (em: string) => { await supabase.from("agency_invites").delete().eq("email", em); load(); };
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <section className="card p-6 lg:col-span-2">
      <h2 className="text-2xl font-extrabold tracking-tight">Agências</h2>
      <p className="text-sm text-mute">Libere uma agência nova pelo e-mail do dono. Ele entra em <b className="text-ink">{origin}/login</b>, clica em “Primeiro acesso”, cria a senha e já cai na agência dele, vazia e separada das outras.</p>
      {!!list.length && (
        <ul className="mt-4 divide-y divide-line">
          {list.map((i) => (
            <li key={i.email} className="flex items-center gap-3 py-2.5 text-mute">
              <span className="min-w-0 flex-1 truncate"><b className="text-ink">{i.agency_name}</b> · {i.email}</span>
              <span className="chip bg-warn/10 text-warn">Aguardando cadastro</span>
              <button className="text-sm font-semibold hover:text-bad" onClick={() => cancel(i.email)}>Cancelar</button>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={add}>
        <input className="field" placeholder="Nome da agência" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da agência" />
        <input className="field" type="email" placeholder="email@do-dono.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail do dono da agência" />
        <button className="btn-pri">Liberar agência</button>
      </form>
      {err && <p className="mt-2 text-sm font-semibold text-bad">{err}</p>}
    </section>
  );
}
