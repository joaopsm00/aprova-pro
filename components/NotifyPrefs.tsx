"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Tipos de aviso que a pessoa pode desligar, agrupados como ela pensa neles.
const GROUPS: { title: string; items: { kinds: string[]; label: string; hint?: string }[] }[] = [
  { title: "Demandas", items: [
    { kinds: ["assign"], label: "Nova demanda para mim" },
    { kinds: ["due_soon", "due_1h"], label: "Prazo chegando", hint: "Um dia antes e uma hora antes" },
    { kinds: ["late"], label: "Demanda atrasada" },
  ] },
  { title: "Conversas", items: [
    { kinds: ["comment"], label: "Comentário em algo que é meu" },
    { kinds: ["mention"], label: "Quando alguém me marca com @" },
  ] },
  { title: "Cliente", items: [
    { kinds: ["client_approve"], label: "Cliente aprovou" },
    { kinds: ["client_adjust", "plan_adjust"], label: "Cliente pediu ajuste" },
    { kinds: ["client_view"], label: "Cliente abriu o link", hint: "Vem desligado: acontece muitas vezes" },
  ] },
  { title: "Instagram", items: [
    { kinds: ["published"], label: "Post publicado" },
    { kinds: ["publish_failed"], label: "Falha ao publicar" },
  ] },
];

/** Preferências de aviso da pessoa logada (sininho e aviso do navegador). */
export default function NotifyPrefs() {
  const [muted, setMuted] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      const { data } = await supabase.from("members").select("notify_muted").eq("user_id", u.user?.id || "").maybeSingle();
      setMuted((data as { notify_muted?: string[] } | null)?.notify_muted ?? []);
    })();
  }, []);
  const toggle = async (kinds: string[], on: boolean) => {
    if (!muted) return;
    const next = on ? muted.filter((k) => !kinds.includes(k)) : Array.from(new Set([...muted, ...kinds]));
    setMuted(next); setErr("");
    const { error } = await supabase.rpc("set_notify_muted", { kinds: next });
    if (error) { setErr("Não consegui salvar. Tente de novo."); setMuted(muted); }
  };
  return (
    <section className="card p-6">
      <h2 className="text-2xl font-extrabold tracking-tight">Meus avisos</h2>
      <p className="text-sm text-mute">O que aparece no sininho e no aviso do navegador. Vale só para você.</p>
      {!muted ? <p className="mt-4 text-sm text-mute">Carregando…</p> : (
        <div className="mt-4 grid gap-5">
          {GROUPS.map((g) => (
            <fieldset key={g.title}>
              <legend className="text-xs font-semibold uppercase tracking-wide text-mute">{g.title}</legend>
              <div className="mt-2 grid gap-2">
                {g.items.map((it) => {
                  const on = !it.kinds.some((k) => muted.includes(k));
                  return (
                    <label key={it.label} className="flex items-start gap-2.5 text-sm">
                      <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => toggle(it.kinds, e.target.checked)} />
                      <span>{it.label}{it.hint && <span className="block text-xs text-mute">{it.hint}</span>}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {err && <p className="mt-3 text-sm text-bad" role="alert">{err}</p>}
    </section>
  );
}
