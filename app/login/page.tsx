"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Logo from "@/components/Logo";
import Responsavel from "@/components/Responsavel";

function Login() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg("");
    if (mode === "up") {
      const { error } = await supabase.auth.signUp({ email, password: pass });
      if (error) { setMsg(traduz(error.message)); setBusy(false); return; }
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
    if (error) {
      setMsg(mode === "up" ? "Conta criada, mas este e-mail ainda não foi convidado pela equipe." : traduz(error.message));
      setBusy(false); return;
    }
    router.replace(next);
  };

  return (
    <div className="app-dark grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm">
        <form onSubmit={submit} className="card w-full p-7">
          <h1><Logo size="size-10" /></h1>
          <p className="mt-3 text-mute">{mode === "in" ? "Entre com sua conta da equipe." : "Crie sua senha. O e-mail precisa ter sido convidado."}</p>
          <label className="label mt-6" htmlFor="em">E-mail</label>
          <input id="em" className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <label className="label mt-4" htmlFor="pw">Senha</label>
          <input id="pw" className="field" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={6} required value={pass} onChange={(e) => setPass(e.target.value)} />
          {msg && <p className="mt-4 text-sm text-bad">{msg}</p>}
          <button className="btn-pri mt-6 w-full" disabled={busy}>{busy ? "Aguarde…" : mode === "in" ? "Entrar" : "Criar conta"}</button>
          <button type="button" className="mt-4 w-full text-sm font-semibold text-mute hover:text-ink" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(""); }}>
            {mode === "in" ? "Primeiro acesso? Criar conta" : "Já tenho conta"}
          </button>
        </form>
        <div className="mt-4 text-center"><Responsavel compact /></div>
      </div>
    </div>
  );
}

function traduz(m: string) {
  if (/Invalid login/i.test(m)) return "E-mail ou senha incorretos.";
  if (/already registered/i.test(m)) return "Este e-mail já tem conta. Use Entrar.";
  if (/rate limit/i.test(m)) return "Muitas tentativas. Espere alguns minutos.";
  if (/Password/i.test(m)) return "A senha precisa ter pelo menos 6 caracteres.";
  return m;
}

export default function Page() {
  return <Suspense><Login /></Suspense>;
}
