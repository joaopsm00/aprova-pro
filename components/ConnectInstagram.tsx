"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// ID do portfólio da agência (BM 01), usado no caminho alternativo (acesso de parceiro).
const BM_ID = process.env.NEXT_PUBLIC_META_BUSINESS_ID || "127332206527540";

type Status = "checking" | "connected" | "waiting" | "off" | "error";
type Check = { status: Status; via?: "bm" | "cliente"; username?: string; loginReady?: boolean; detail?: string };

/** Confere se o Instagram do cliente já está acessível (pelo BM ou pela conexão do próprio cliente). */
export async function checkConnection(clientId: string): Promise<Check> {
  const { data } = await supabase.auth.getSession();
  const jwt = data.session?.access_token;
  if (!jwt) return { status: "error", detail: "Sessão expirada." };
  const r = await fetch(`/api/instagram/ultimo?client=${clientId}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (!j) return { status: "error", detail: "Não consegui verificar agora." };
  const base = { loginReady: !!j.loginReady, username: j.account?.username };
  if ((j.via === "bm" || j.via === "cliente") && !j.error) return { ...base, status: "connected", via: j.via };
  if (j.via === "cliente" && j.error) return { ...base, status: "error", via: "cliente", detail: `A conexão do cliente parou de funcionar: ${j.error}` };
  if (!j.configured) return { ...base, status: "off" };
  return { ...base, status: "waiting" };
}

const linkMessage = (agency: string, handle: string, url: string) =>
  `Oi! Para a ${agency} publicar no @${handle} os posts que você aprovar, preciso que você conecte o Instagram ao nosso sistema. Leva 1 minuto:

${url}

Você entra pela página da própria Meta e escolhe o Instagram. A agência não recebe senha nem acesso a anúncios ou pagamentos, e dá para desconectar quando quiser.`;

const partnerMessage = (agency: string, handle: string) =>
  `Oi! Para a ${agency} publicar e acompanhar o Instagram @${handle} pelo nosso sistema de aprovação, preciso que você libere o acesso da agência no Meta. Leva uns 2 minutos.

Você continua dono da conta. Não mexe em anúncios, pagamento nem senha, e dá para remover quando quiser.

1. Entre em business.facebook.com/settings com o Facebook que administra o Instagram
2. Vá em Usuários → Parceiros → Adicionar
3. Escolha "Conceder a um parceiro acesso aos seus ativos" e cole o ID: ${BM_ID}
4. Em Contas do Instagram, escolha @${handle} e marque só "Conteúdo" (e "Insights", se aparecer)
5. Salve

Se o Instagram ainda não estiver num portfólio do Meta, ou não for conta comercial, me avisa que eu te ajudo numa chamada rápida.`;

export default function ConnectInstagram({ clientId, handle, onClose }: { clientId: string; handle: string; onClose?: () => void }) {
  const [c, setC] = useState<Check>({ status: "checking" });
  const [agency, setAgency] = useState("agência");
  const [connectToken, setConnectToken] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);

  const check = useCallback(async () => {
    setC((x) => ({ ...x, status: "checking" }));
    setC(await checkConnection(clientId));
  }, [clientId]);

  useEffect(() => {
    check();
    supabase.from("agency").select("name").single().then(({ data }) => { if (data?.name) setAgency(data.name); });
    supabase.from("clients").select("connect_token").eq("id", clientId).single().then(({ data }) => setConnectToken(data?.connect_token ?? null));
  }, [check, clientId]);

  const h = handle.replace(/^@/, "");
  const label = h ? `@${h}` : "o Instagram";
  const url = connectToken && typeof window !== "undefined" ? `${window.location.origin}/conectar/${connectToken}` : "";
  const copy = async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 2500); } catch {} };

  const disconnect = async () => {
    await supabase.from("instagram_connections").delete().eq("client_id", clientId);
    setConfirmOff(false);
    check();
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Conectar {h ? `@${h}` : "Instagram"}</h2>
        <StatusChip status={c.status} />
      </div>

      {c.status === "connected" ? (
        <div className="mt-4 text-sm">
          <p>Pronto. O app já enxerga <b>@{c.username || h}</b>{c.via === "cliente" ? ", conectado pelo próprio cliente" : ", pelo BM 01"}. O último post aparece na página do cliente e dá para publicar e agendar.</p>
          {c.via === "cliente" && (
            <div className="mt-4">
              {!confirmOff
                ? <button type="button" className="text-sm font-semibold text-bad hover:underline" onClick={() => setConfirmOff(true)}>Desconectar</button>
                : <p className="text-sm">O app para de publicar nesta conta. Para remover de vez, o cliente também tira o app em Configurações da Meta → Integrações. <button type="button" className="font-semibold text-bad underline" onClick={disconnect}>Desconectar agora</button> · <button type="button" className="text-mute" onClick={() => setConfirmOff(false)}>Cancelar</button></p>}
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-mute">O cliente continua dono da conta. A agência só publica e lê os posts, sem anúncios nem pagamento.</p>
          {c.status === "error" && <p className="mt-3 text-sm text-bad">{c.detail}</p>}

          <section className="mt-5">
            <p className="text-sm font-bold">Mande o link de conexão para o cliente</p>
            {c.loginReady ? (
              <>
                <p className="mt-1 text-sm text-mute">Ele abre, entra pela página da Meta e escolhe o Instagram. Depois é só clicar em Verificar conexão.</p>
                <div className="mt-2 flex gap-2">
                  <input aria-label="Link de conexão" readOnly className="field text-[13px]" value={url} onFocus={(e) => e.currentTarget.select()} />
                  <button type="button" className="btn shrink-0" onClick={() => copy("link", url)} disabled={!url}>{copied === "link" ? "Copiado ✓" : "Copiar"}</button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="btn" onClick={() => copy("msg", linkMessage(agency, h || "seu perfil", url))} disabled={!url}>{copied === "msg" ? "Mensagem copiada ✓" : "Copiar mensagem"}</button>
                  <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(linkMessage(agency, h || "seu perfil", url))}`} target="_blank" rel="noopener">Abrir no WhatsApp ↗</a>
                  {url && <a className="btn" href={url} target="_blank" rel="noopener">Abrir página ↗</a>}
                </div>
                <p className="mt-2 text-xs text-mute">Enquanto a Meta não aprovar o app, o link só funciona para quem tem função no app.</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-mute">Ainda não liberado: falta configurar o login da Meta (<code className="text-ink">META_LOGIN_CONFIG_ID</code> e <code className="text-ink">META_APP_SECRET</code>). Por enquanto, use o acesso de parceiro abaixo.</p>
            )}
          </section>

          <details className="mt-5 rounded-lg border border-line p-3" open={!c.loginReady}>
            <summary className="cursor-pointer text-sm font-bold">Alternativa: acesso de parceiro pelo BM 01</summary>
            <ol className="mt-3 grid gap-4">
              <li>
                <p className="text-sm font-semibold">1. Mande para o cliente</p>
                <textarea aria-label="Mensagem para o cliente" readOnly className="field mt-2 min-h-40 text-[13px] leading-relaxed" value={partnerMessage(agency, h || "perfil")} />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="btn" onClick={() => copy("partner", partnerMessage(agency, h || "perfil"))}>{copied === "partner" ? "Copiado ✓" : "Copiar mensagem"}</button>
                  <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(partnerMessage(agency, h || "perfil"))}`} target="_blank" rel="noopener">Abrir no WhatsApp ↗</a>
                </div>
              </li>
              <li>
                <p className="text-sm font-semibold">2. Quando ele aceitar, atribua a conta ao app</p>
                <p className="mt-1 text-sm text-mute">No BM 01: Usuários do sistema → usuário do AprovaPost → Atribuir ativos → Contas do Instagram → {label} → Conteúdo.</p>
                <a className="mt-2 inline-block text-sm font-semibold text-ink underline" href={`https://business.facebook.com/settings/?business_id=${BM_ID}`} target="_blank" rel="noopener">Abrir o BM 01 ↗</a>
              </li>
            </ol>
          </details>

          <div className="mt-5">
            <button type="button" className="btn" onClick={check} disabled={c.status === "checking"}>{c.status === "checking" ? "Verificando…" : "Verificar conexão"}</button>
            {c.status === "waiting" && <span className="ml-3 text-sm text-mute">Ainda não aparece.</span>}
            {c.status === "off" && <span className="ml-3 text-sm text-warn">Instagram ainda não configurado neste ambiente.</span>}
          </div>
        </>
      )}

      {onClose && (
        <div className="mt-6 flex justify-end">
          <button type="button" className="btn-pri" onClick={onClose}>{c.status === "connected" ? "Concluir" : "Fazer depois"}</button>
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
