"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Logo from "@/components/Logo";

type Mode = "in" | "up" | "forgot" | "reset";

// Só volta para páginas do próprio app (evita mandar a pessoa para outro site depois do login).
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\\\") ? n : "/");

function Login() {
  const [mode, setMode] = useState<Mode>("in");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  useEffect(() => {
    // Já logado: segue direto. Voltando do e-mail de nova senha: abre o formulário de senha nova.
    supabase.auth.getSession().then(({ data }) => { if (data.session && mode === "in" && !location.hash.includes("type=recovery")) router.replace(next); });
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") { setMode("reset"); setMsg(null); } });
    return () => sub.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (m: Mode) => { setMode(m); setMsg(null); setPass(""); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/login` });
        setMsg(error ? { text: traduz(error.message) } : { text: "Se o e-mail tiver conta, chega um link para criar uma senha nova. Confira o spam também.", ok: true });
        return;
      }
      if (mode === "reset") {
        const { error } = await supabase.auth.updateUser({ password: pass });
        if (error) { setMsg({ text: traduz(error.message) }); return; }
        router.replace(next); return;
      }
      if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({ email, password: pass, options: { emailRedirectTo: `${location.origin}/login` } });
        if (error) { setMsg({ text: traduz(error.message) }); return; }
        if (!data.session) { setMsg({ text: "Conta criada. Confirme pelo link que enviamos para o seu e-mail e depois entre.", ok: true }); go("in"); return; }
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
      if (error) { setMsg({ text: traduz(error.message) }); return; }
      router.replace(next);
    } finally {
      setBusy(false);
    }
  };

  const title = { in: "Entre com sua conta da equipe.", up: "Crie sua senha. O e-mail precisa ter sido convidado pela equipe.", forgot: "Informe seu e-mail para criar uma senha nova.", reset: "Escolha sua senha nova." }[mode];
  const cta = { in: "Entrar", up: "Criar conta", forgot: "Enviar link", reset: "Salvar senha" }[mode];

  return (
    <div className="app-dark grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm">
        <form onSubmit={submit} className="card p-7">
          <h1><Logo size="size-10" /></h1>
          <p className="mt-3 text-mute">{title}</p>

          {mode !== "reset" && (
            <>
              <label className="label mt-6" htmlFor="em">E-mail</label>
              <input id="em" className="field" type="email" autoComplete="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
            </>
          )}
          {mode !== "forgot" && (
            <>
              <div className="mt-4 flex items-end justify-between">
                <label className="label" htmlFor="pw">{mode === "reset" ? "Senha nova" : "Senha"}</label>
                {mode === "in" && <button type="button" className="mb-1 text-xs font-semibold text-mute hover:text-ink" onClick={() => go("forgot")}>Esqueci a senha</button>}
              </div>
              <div className="relative">
                <input id="pw" className="field pr-16" type={show ? "text" : "password"} autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={6} required value={pass} onChange={(e) => setPass(e.target.value)} />
                <button type="button" className="absolute inset-y-0 right-2 my-auto h-7 rounded px-2 text-xs font-semibold text-mute hover:text-ink" onClick={() => setShow(!show)} aria-label={show ? "Esconder senha" : "Mostrar senha"}>{show ? "Ocultar" : "Mostrar"}</button>
              </div>
              {mode !== "in" && <p className="mt-1 text-xs text-mute">Pelo menos 6 caracteres.</p>}
            </>
          )}

          {msg && <p className={`mt-4 text-sm ${msg.ok ? "text-ok" : "text-bad"}`} role="status">{msg.text}</p>}
          <button className="btn-pri mt-6 w-full" disabled={busy}>{busy ? "Aguarde…" : cta}</button>

          <div className="mt-4 text-center text-sm font-semibold text-mute">
            {mode === "in" && <button type="button" className="hover:text-ink" onClick={() => go("up")}>Primeiro acesso? Criar conta</button>}
            {(mode === "up" || mode === "forgot") && <button type="button" className="hover:text-ink" onClick={() => go("in")}>Voltar para Entrar</button>}
          </div>
        </form>
        <p className="mt-5 text-center text-xs text-mute">
          <a className="hover:text-ink" href="/privacidade">Privacidade</a> · <a className="hover:text-ink" href="/termos">Termos</a>
        </p>
      </div>
    </div>
  );
}

function traduz(m: string) {
  if (/Invalid login/i.test(m)) return "E-mail ou senha incorretos.";
  if (/Email not confirmed/i.test(m)) return "Confirme seu e-mail pelo link que enviamos antes de entrar.";
  if (/already registered|already been registered/i.test(m)) return "Este e-mail já tem conta. Use Entrar.";
  if (/rate limit|security purposes/i.test(m)) return "Muitas tentativas. Espere alguns minutos.";
  if (/same.*password|different from the old/i.test(m)) return "A senha nova precisa ser diferente da antiga.";
  if (/Password/i.test(m)) return "A senha precisa ter pelo menos 6 caracteres.";
  if (/not authorized|signups not allowed/i.test(m)) return "Este e-mail não foi convidado pela equipe.";
  return "Não deu certo. Tente de novo em instantes.";
}

export default function Page() {
  return <Suspense><Login /></Suspense>;
}
