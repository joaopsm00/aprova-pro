"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";

// Botão "Ativar avisos" do link fixo do cliente (Web Push).
// No iPhone o aviso só funciona com o link aberto pela tela de início, então mostramos como fazer.
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

type State = "idle" | "on" | "busy" | "denied" | "ios" | "unsupported";

function b64ToBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export default function NotifyButton({ slug, variant = "big" }: { slug: string; variant?: "big" | "small" }) {
  const [st, setSt] = useState<State>("idle");
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !VAPID) { setSt(ios && !standalone ? "ios" : "unsupported"); return; }
    if (Notification.permission === "denied") { setSt("denied"); return; }
    navigator.serviceWorker.register("/sw.js").then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") setSt("on");
    }).catch(() => {});
  }, []);

  const enable = async () => {
    if (st === "ios") { setHelp(true); return; }
    setSt("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setSt(perm === "denied" ? "denied" : "idle"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) });
      const j = sub.toJSON();
      const { data, error } = await supabase.rpc("push_subscribe", { slug, endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth });
      setSt(!error && data ? "on" : "idle");
    } catch { setSt("idle"); }
  };
  const disable = async () => {
    setSt("busy");
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await supabase.rpc("push_unsubscribe", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    } catch {}
    setSt("idle");
  };

  if (st === "unsupported") return null;
  const small = variant === "small";
  const label = st === "on" ? "Avisos ativados ✓" : st === "busy" ? "Um instante…" : st === "denied" ? "Avisos bloqueados" : "Ativar avisos";

  return (
    <>
      <button type="button" disabled={st === "busy"} onClick={st === "on" ? disable : st === "denied" ? () => setHelp(true) : enable}
        title={st === "on" ? "Toque para desativar" : undefined}
        className={small
          ? `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${st === "on" ? "border-ok/40 text-ok" : st === "denied" ? "border-line text-mute" : "border-accent/40 text-accent hover:bg-accent/10"}`
          : `inline-flex min-h-12 items-center gap-2.5 rounded-xl px-5 text-[15px] font-bold transition-colors ${st === "on" ? "border border-ok/40 bg-ok/10 text-ok" : st === "denied" ? "border border-line text-mute hover:border-mute" : "bg-accent text-[#120c06] hover:bg-[#ff8d24]"}`}>
        <Bell className={small ? "size-3.5" : "size-[18px]"} />{label}
      </button>
      {!small && st !== "on" && <p className="mt-2 text-xs text-mute">Avisamos no seu celular quando houver conteúdo para aprovar.</p>}
      {help && createPortal(
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/60 p-4 sm:place-items-center" onClick={() => setHelp(false)}>
          <div role="dialog" aria-modal="true" aria-label="Como ativar os avisos" className="w-full max-w-sm rounded-2xl border border-[#2b2723] bg-[#161412] p-6 text-left text-[#f2ede6]" onClick={(e) => e.stopPropagation()}>
            {st === "denied" ? (
              <>
                <p className="text-lg font-bold">Os avisos estão bloqueados</p>
                <p className="mt-2 text-sm leading-relaxed text-[#9b948b]">Libere as notificações deste site nos ajustes do navegador e toque em Ativar avisos de novo.</p>
              </>
            ) : (
              <>
                <p className="text-lg font-bold">No iPhone, é rapidinho</p>
                <ol className="mt-4 grid gap-3 text-sm leading-relaxed">
                  <li><b className="text-[#ff7a00]">1.</b> No Safari, toque em <b>Compartilhar</b> <span aria-hidden="true">(□↑)</span>.</li>
                  <li><b className="text-[#ff7a00]">2.</b> Escolha <b>Adicionar à Tela de Início</b>.</li>
                  <li><b className="text-[#ff7a00]">3.</b> Abra pelo novo ícone e toque em <b>Ativar avisos</b>.</li>
                </ol>
              </>
            )}
            <button type="button" className="mt-6 min-h-11 w-full rounded-xl border border-[#2b2723] text-sm font-semibold hover:border-[#9b948b]" onClick={() => setHelp(false)}>Entendi</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function Bell({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
