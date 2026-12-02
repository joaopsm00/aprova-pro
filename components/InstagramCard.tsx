"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fmtDate, relDays } from "@/lib/dates";
import ConnectInstagram from "@/components/ConnectInstagram";

type IgPost = { id: string; type: string; product?: string; caption: string | null; image: string | null; permalink: string; timestamp: string };
type Res = { configured: boolean; account?: { username: string; picture?: string } | null; posts?: IgPost[]; via?: "bm" | "cliente" | "discovery"; error?: string; loginReady?: boolean };

const label = (p: IgPost) => (p.product === "REELS" ? "Reels" : p.type === "CAROUSEL_ALBUM" ? "Carrossel" : p.type === "VIDEO" ? "Vídeo" : "Estático");

// Último post real do cliente, lido do Instagram. Some sozinho enquanto o token não existir.
export default function InstagramCard({ clientId, handle }: { clientId: string; handle: string | null }) {
  const [r, setR] = useState<Res | null>(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) return;
      const res = await fetch(`/api/instagram/ultimo?client=${clientId}`, { headers: { Authorization: `Bearer ${jwt}` } }).catch(() => null);
      setR(res ? await res.json().catch(() => null) : null);
    })();
  }, [clientId]);

  if (!r) return null;
  if (!r.configured) return (
    <section className="card p-4">
      <h2 className="font-bold">No Instagram</h2>
      <p className="mt-2 text-sm text-mute">Instagram ainda não configurado neste ambiente.</p>
    </section>
  );

  const [last, ...rest] = r.posts || [];
  const connected = (r.via === "bm" || r.via === "cliente") && !r.error;
  const modal = connecting && (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4" onClick={() => setConnecting(false)}>
      <div className="card w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
        <ConnectInstagram clientId={clientId} handle={handle || ""} onClose={() => setConnecting(false)} />
      </div>
    </div>
  );
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">No Instagram</h2>
        {r.account && <a className="truncate text-xs font-semibold text-mute hover:text-ink" href={`https://instagram.com/${r.account.username}`} target="_blank" rel="noopener">@{r.account.username} ↗</a>}
      </div>
      {r.error && <p className="mt-2 text-sm text-warn">{r.error}</p>}
      {!r.error && !last && <p className="mt-2 text-sm text-mute">Nenhum post encontrado.</p>}
      {last && (
        <a href={last.permalink} target="_blank" rel="noopener" className="mt-3 flex gap-3 rounded-lg hover:bg-paper">
          <span className="relative block aspect-[4/5] w-24 shrink-0 overflow-hidden rounded bg-line">
            {last.image && <img src={last.image} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
          </span>
          <span className="min-w-0 py-1">
            <span className="block text-[13px] font-semibold text-mute">Último post real</span>
            <span className="block text-xl font-extrabold tracking-tight">{fmtDate(last.timestamp)}</span>
            <span className="block text-xs text-mute">{relDays(last.timestamp)} · {label(last)}</span>
            {last.caption && <span className="mt-1 line-clamp-2 block text-xs text-mute">{last.caption}</span>}
          </span>
        </a>
      )}
      {rest.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-1">
          {rest.map((p) => (
            <a key={p.id} href={p.permalink} target="_blank" rel="noopener" title={`${label(p)} · ${fmtDate(p.timestamp, true)}`} className="relative aspect-[4/5] overflow-hidden rounded bg-line">
              {p.image && <img src={p.image} alt="" className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-4 text-[10px] font-semibold text-white">{fmtDate(p.timestamp)}</span>
            </a>
          ))}
        </div>
      )}
      {r.via === "discovery" && <p className="mt-2 text-xs text-mute">Conta fora do BM: lida pelo perfil público.</p>}
      <button className="btn mt-3 w-full" onClick={() => setConnecting(true)}>{connected ? "Gerenciar conexão" : "Conectar Instagram"}</button>
      {modal}
    </section>
  );
}
