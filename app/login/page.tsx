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

  const heading = { in: "Entrar", up: "Primeiro acesso", forgot: "Senha nova", reset: "Senha nova" }[mode];
  const title = { in: "Use sua conta da equipe.", up: "Crie sua senha. O e-mail precisa ter sido convidado pela equipe.", forgot: "Mandamos um link para o seu e-mail.", reset: "Escolha a senha que vai usar daqui pra frente." }[mode];
  const cta = { in: "Entrar", up: "Criar conta", forgot: "Enviar link", reset: "Salvar senha" }[mode];

  return (
    <div className="app-dark grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      {/* Destaque: o visor da câmera emoldurando a proposta do app */}
      <section className="relative hidden overflow-hidden border-r border-line lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{ background: "radial-gradient(60% 50% at 30% 60%, rgba(255,122,0,.16), transparent 70%)" }} />
        <Logo size="size-9" />
        <div className="viewfinder viewfinder-in relative px-10 py-12" style={{ ["--vf-size" as string]: "34px", ["--vf-width" as string]: "3px" }}>
          <h2 className="title-wide max-w-[13ch] text-[clamp(44px,4.6vw,72px)]">Do roteiro ao post aprovado.</h2>
          <p className="mt-6 max-w-[42ch] text-[17px] leading-relaxed text-mute">O painel da equipe para montar entregas, receber aprovações dos clientes e publicar no Instagram.</p>
        </div>
        <p className="relative text-sm text-mute">
          <a className="hover:text-ink" href="/privacidade">Privacidade</a><span className="mx-2 text-line">/</span><a className="hover:text-ink" href="/termos">Termos</a>
        </p>
      </section>

      <section className="flex flex-col justify-center px-5 py-12 sm:px-10">
        <div className="mx-auto w-full max-w-sm">
          <div className="lg:hidden"><Logo size="size-9" /></div>
          <form onSubmit={submit} className="mt-10 lg:mt-0">
            <h1 className="title-wide text-[32px]">{heading}</h1>
            <p className="mt-2 text-mute">{title}</p>

            {mode !== "reset" && (
              <>
                <label className="label mt-8" htmlFor="em">E-mail</label>
                <input id="em" className="field" type="email" autoComplete="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
              </>
            )}
            {mode !== "forgot" && (
              <>
                <div className="mt-5 flex items-end justify-between">
                  <label className="label" htmlFor="pw">{mode === "reset" ? "Senha nova" : "Senha"}</label>
                  {mode === "in" && <button type="button" className="mb-1.5 text-[13px] font-semibold text-mute hover:text-accent" onClick={() => go("forgot")}>Esqueci a senha</button>}
                </div>
                <div className="relative">
                  <input id="pw" className="field pr-20" type={show ? "text" : "password"} autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={6} required value={pass} onChange={(e) => setPass(e.target.value)} />
                  <button type="button" className="absolute inset-y-0 right-2 my-auto h-7 rounded-md px-2 text-xs font-semibold text-mute hover:text-ink" onClick={() => setShow(!show)} aria-label={show ? "Esconder senha" : "Mostrar senha"}>{show ? "Ocultar" : "Mostrar"}</button>
                </div>
                {mode !== "in" && <p className="mt-1.5 text-xs text-mute">Pelo menos 6 caracteres.</p>}
              </>
            )}

            {msg && <p className={`mt-5 rounded-lg px-3 py-2.5 text-sm ${msg.ok ? "bg-ok/10 text-ok" : "bg-bad/10 text-bad"}`} role="status">{msg.text}</p>}
            <button className="btn-pri mt-7 min-h-12 w-full text-[15px]" disabled={busy}>{busy ? "Aguarde…" : cta}</button>

            <div className="mt-6 border-t border-line pt-5 text-sm text-mute">
              {mode === "in" && <>Primeiro acesso? <button type="button" className="font-semibold text-ink hover:text-accent" onClick={() => go("up")}>Criar conta</button></>}
              {(mode === "up" || mode === "forgot") && <button type="button" className="font-semibold text-ink hover:text-accent" onClick={() => go("in")}>Voltar para Entrar</button>}
              {mode === "reset" && <span>Depois de salvar, você entra direto no painel.</span>}
            </div>
          </form>
          <p className="mt-10 text-xs text-mute lg:hidden">
            <a className="hover:text-ink" href="/privacidade">Privacidade</a><span className="mx-2 text-line">/</span><a className="hover:text-ink" href="/termos">Termos</a>
          </p>
        </div>
      </section>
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
