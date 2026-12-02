"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// ID do portfólio da agência (BM 01) que o cliente adiciona como parceiro.
const BM_ID = process.env.NEXT_PUBLIC_META_BUSINESS_ID || "127332206527540";

type Status = "checking" | "connected" | "waiting" | "off" | "error";

/** Confere se o @ do cliente já aparece para o token do BM. */
export async function checkConnection(clientId: string): Promise<{ status: Status; detail?: string }> {
  const { data } = await supabase.auth.getSession();
  const jwt = data.session?.access_token;
  if (!jwt) return { status: "error", detail: "Sessão expirada." };
  const r = await fetch(`/api/instagram/ultimo?client=${clientId}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (!j) return { status: "error", detail: "Não consegui verificar agora." };
  if (!j.configured) return { status: "off" };
  if (j.via === "bm") return { status: "connected" };
  return { status: "waiting" };
}

export function clientMessage(handle: string, agency: string) {
  return `Oi! Para a ${agency} publicar e acompanhar o Instagram @${handle} pelo nosso sistema de aprovação, preciso que você libere o acesso da agência no Meta. Leva uns 2 minutos.

Você continua dono da conta. Não mexe em anúncios, pagamento nem senha, e dá para remover quando quiser.

1. Entre em business.facebook.com/settings com o Facebook que administra o Instagram
2. Vá em Usuários → Parceiros → Adicionar
3. Escolha "Conceder a um parceiro acesso aos seus ativos" e cole o ID: ${BM_ID}
4. Em Contas do Instagram, escolha @${handle} e marque só "Conteúdo" (e "Insights", se aparecer)
5. Salve

Se o Instagram ainda não estiver num portfólio do Meta, ou não for conta comercial, me avisa que eu te ajudo numa chamada rápida.`;
}

export default function ConnectInstagram({ clientId, handle, onClose }: { clientId: string; handle: string; onClose?: () => void }) {
  const [status, setStatus] = useState<Status>("checking");
  const [detail, setDetail] = useState("");
  const [agency, setAgency] = useState("agência");
  const [copied, setCopied] = useState(false);

  const check = useCallback(async () => {
    setStatus("checking");
    const r = await checkConnection(clientId);
    setStatus(r.status); setDetail(r.detail || "");
  }, [clientId]);

  useEffect(() => {
    check();
    supabase.from("agency").select("name").single().then(({ data }) => { if (data?.name) setAgency(data.name); });
  }, [check]);

  const h = handle.replace(/^@/, "");
  const msg = clientMessage(h, agency);
  const copy = async () => { try { await navigator.clipboard.writeText(msg); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch {} };

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Conectar @{h}</h2>
        <StatusChip status={status} />
      </div>

      {status === "connected" ? (
        <p className="mt-4 text-sm">Pronto. O app já enxerga <b>@{h}</b>: o último post aparece na página do cliente e dá para publicar e agendar.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-mute">O cliente continua dono da conta. A agência recebe só acesso de conteúdo, sem anúncios nem pagamento.</p>

          <ol className="mt-5 grid gap-5">
            <li>
              <p className="text-sm font-bold">1. Mande para o cliente</p>
              <textarea aria-label="Mensagem para o cliente" readOnly className="field mt-2 min-h-44 text-[13px] leading-relaxed" value={msg} />
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={copy}>{copied ? "Copiado ✓" : "Copiar mensagem"}</button>
                <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener">Abrir no WhatsApp ↗</a>
              </div>
            </li>
            <li>
              <p className="text-sm font-bold">2. Quando ele aceitar, atribua a conta ao app</p>
              <p className="mt-1 text-sm text-mute">No BM 01: Contas do Instagram → @{h} → Atribuir pessoas → usuário do sistema do Aprova Pro → Conteúdo.</p>
              <a className="mt-2 inline-block text-sm font-semibold text-ink underline" href={`https://business.facebook.com/settings/?business_id=${BM_ID}`} target="_blank" rel="noopener">Abrir o BM 01 ↗</a>
            </li>
            <li>
              <p className="text-sm font-bold">3. Confira</p>
              <button type="button" className="btn mt-2" onClick={check} disabled={status === "checking"}>{status === "checking" ? "Verificando…" : "Verificar conexão"}</button>
              {status === "waiting" && <p className="mt-2 text-sm text-mute">Ainda não aparece. Se o cliente já aceitou, falta o passo 2.</p>}
              {status === "off" && <p className="mt-2 text-sm text-warn">O token do BM ainda não está configurado neste ambiente.</p>}
              {status === "error" && <p className="mt-2 text-sm text-bad">{detail}</p>}
            </li>
          </ol>
        </>
      )}

      {onClose && (
        <div className="mt-6 flex justify-end">
          <button type="button" className="btn-pri" onClick={onClose}>{status === "connected" ? "Concluir" : "Fazer depois"}</button>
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
