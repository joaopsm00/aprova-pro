"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// ID do portfólio da agência (BM 01).
const BM_ID = process.env.NEXT_PUBLIC_META_BUSINESS_ID || "127332206527540";

type Status = "checking" | "connected" | "waiting" | "off" | "error";
type Check = { status: Status; via?: "bm" | "cliente"; username?: string; loginReady?: boolean; detail?: string };

/** Confere se o Instagram do cliente já está acessível (pelo BM 01 ou pelo link de acesso). */
export async function checkConnection(clientId: string): Promise<Check> {
  const { data } = await supabase.auth.getSession();
  const jwt = data.session?.access_token;
  if (!jwt) return { status: "error", detail: "Sessão expirada." };
  const r = await fetch(`/api/instagram/ultimo?client=${clientId}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (!j) return { status: "error", detail: "Não consegui verificar agora." };
  const base = { loginReady: !!j.loginReady, username: j.account?.username };
  if ((j.via === "bm" || j.via === "cliente") && !j.error) return { ...base, status: "connected", via: j.via };
  if (j.via === "cliente" && j.error) return { ...base, status: "error", via: "cliente", detail: `A conexão parou de funcionar: ${j.error}` };
  if (!j.configured) return { ...base, status: "off" };
  return { ...base, status: "waiting" };
}

export default function ConnectInstagram({ clientId, handle, onClose }: { clientId: string; handle: string; onClose?: () => void }) {
  const [c, setC] = useState<Check>({ status: "checking" });
  const [connectToken, setConnectToken] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);

  const check = useCallback(async () => {
    setC((x) => ({ ...x, status: "checking" }));
    setC(await checkConnection(clientId));
  }, [clientId]);

  useEffect(() => {
    check();
    supabase.from("clients").select("connect_token").eq("id", clientId).single().then(({ data }) => setConnectToken(data?.connect_token ?? null));
  }, [check, clientId]);

  const h = handle.replace(/^@/, "");
  const label = h ? `@${h}` : "o Instagram";
  const url = connectToken && typeof window !== "undefined" ? `${window.location.origin}/conectar/${connectToken}` : "";
  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 2500); } catch {}
  };

  const disconnect = async () => {
    await supabase.from("instagram_connections").delete().eq("client_id", clientId);
    setConfirmOff(false);
    check();
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Instagram {h ? `· @${h}` : ""}</h2>
        <StatusChip status={c.status} />
      </div>

      {c.status === "connected" ? (
        <div className="mt-4 space-y-4 text-sm">
          <p>
            Conectado em <b>@{c.username || h}</b> ({c.via === "cliente" ? "pelo link de acesso" : "pelo BM 01"}).
            O card, engajamentos, publicações e agendamentos já usam essa conta.
          </p>
          {url && (
            <div className="rounded-lg border border-line bg-paper/50 p-3">
              <p className="text-xs font-semibold text-mute">Link de acesso desta página</p>
              <div className="mt-2 flex gap-2">
                <input aria-label="Link de acesso" readOnly className="field text-[13px]" value={url} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn shrink-0" onClick={() => copy("link", url)}>{copied === "link" ? "Copiado ✓" : "Copiar"}</button>
                <a className="btn shrink-0" href={url} target="_blank" rel="noopener">Abrir ↗</a>
              </div>
            </div>
          )}
          {c.via === "cliente" && (
            <div>
              {!confirmOff
                ? <button type="button" className="text-sm font-semibold text-bad hover:underline" onClick={() => setConfirmOff(true)}>Desconectar conta</button>
                : <p className="text-sm">O app para de publicar nesta conta. <button type="button" className="font-semibold text-bad underline" onClick={disconnect}>Confirmar desconexão</button> · <button type="button" className="text-mute" onClick={() => setConfirmOff(false)}>Cancelar</button></p>}
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-mute">Use o link de acesso desta página ou vincule a conta diretamente no BM 01 da agência.</p>
          {c.status === "error" && <p className="mt-3 text-sm text-bad">{c.detail}</p>}

          <section className="mt-5 rounded-xl border border-line bg-paper/50 p-4">
            <p className="text-sm font-bold">Link de acesso desta página</p>
            <p className="mt-1 text-xs text-mute">Abra, toque em <b className="text-ink">Entrar com Instagram</b> e use o login e a senha de {label}. Se o navegador já estiver logado em outra conta, o Instagram pede para entrar de novo.</p>
            <p className="mt-2 text-xs text-mute">
              Antes da aprovação da Meta: adicione {label} como <b className="text-ink">Testador do Instagram</b> no app (Funções do app → Funções) e aceite o convite no Instagram da conta (Configurações → Apps e sites → Convites de testador).
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input aria-label="Link de acesso" readOnly className="field min-w-0 flex-1 text-[13px]" value={url} onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="btn shrink-0" onClick={() => copy("link", url)} disabled={!url}>{copied === "link" ? "Copiado ✓" : "Copiar link"}</button>
              {url && <a className="btn-pri shrink-0" href={url} target="_blank" rel="noopener">Abrir acesso ↗</a>}
            </div>
            {!c.loginReady && (
              <p className="mt-2 text-xs text-warn">
                Login pelo link aguarda <code className="text-ink">INSTAGRAM_APP_ID</code> e <code className="text-ink">INSTAGRAM_APP_SECRET</code> na Vercel. Enquanto isso, conecte pelo BM 01 abaixo.
              </p>
            )}
          </section>

          <details className="mt-4 rounded-xl border border-line p-4" open={!c.loginReady}>
            <summary className="cursor-pointer text-sm font-bold">Conectar pelo BM 01 (equipe)</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-sm text-mute">
              <li>
                Garanta que {label} esteja no portfólio <b className="text-ink">BM 01</b> (ID <code className="text-ink">{BM_ID}</code>).
                <button type="button" className="ml-2 text-xs font-semibold text-accent underline" onClick={() => copy("bm", BM_ID)}>
                  {copied === "bm" ? "ID copiado ✓" : "Copiar ID"}
                </button>
              </li>
              <li>
                No BM 01: <b className="text-ink">Usuários do sistema → usuário do AprovaPost → Atribuir ativos → Contas do Instagram</b> → marque {label} (Conteúdo e Insights).
              </li>
            </ol>
            <a className="mt-3 inline-block text-xs font-semibold text-ink underline" href={`https://business.facebook.com/settings/?business_id=${BM_ID}`} target="_blank" rel="noopener">
              Abrir configurações do BM 01 ↗
            </a>
          </details>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" className="btn" onClick={check} disabled={c.status === "checking"}>{c.status === "checking" ? "Verificando…" : "Verificar conexão"}</button>
            {c.status === "waiting" && <span className="text-sm text-mute">Ainda não aparece.</span>}
            {c.status === "off" && <span className="text-sm text-warn">Instagram ainda não configurado neste ambiente.</span>}
          </div>
        </>
      )}

      {onClose && (
        <div className="mt-6 flex justify-end">
          <button type="button" className="btn-pri" onClick={onClose}>{c.status === "connected" ? "Concluir" : "Fechar"}</button>
        </div>
      )}
    </div>
  );
}

function StatusChip({ status }: { status: Status }) {
  if (status === "connected") return <span className="chip bg-ok/10 text-ok">Conectado ✓</span>;
  if (status === "checking") return <span className="chip bg-ink/5 text-mute">Verificando…</span>;
  return <span className="chip bg-warn/10 text-warn">Não conectado</span>;
}
