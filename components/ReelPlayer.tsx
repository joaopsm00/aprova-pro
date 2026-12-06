"use client";
import { useEffect, useRef, useState } from "react";
import { previewUrl } from "@/lib/drive";

// Arquivo original do Drive (a qualidade em que foi exportado, ex. 1080p). confirm=t pula o aviso de vírus de arquivo grande.
const originalUrl = (id: string) => `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;

/**
 * Player do reels: toca o arquivo original (qualidade máxima) com controles próprios.
 * Se o arquivo der erro, troca sozinho pelo player do Drive.
 * mobile=true: estilo Instagram (mudo no início, toque pausa, botão de som, barra de progresso).
 */
export default function ReelPlayer({ id, title, mobile, className = "" }: { id: string; title: string; mobile: boolean; className?: string }) {
  const v = useRef<HTMLVideoElement>(null);
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [pct, setPct] = useState(0);

  // troca pelo player do Drive só se o arquivo der erro de verdade (o iPhone às vezes só baixa o vídeo depois do toque)
  useEffect(() => { setFallback(false); setReady(false); setPct(0); setPaused(true); }, [id]);

  if (fallback) {
    return <iframe src={previewUrl(id)} className={className} allow="autoplay; fullscreen" allowFullScreen title={title} />;
  }

  const toggle = () => {
    const el = v.current; if (!el) return;
    if (el.paused) { el.play().catch(() => null); } else el.pause();
  };

  return (
    <div className={`relative ${className}`}>
      <video
        ref={v}
        src={originalUrl(id)}
        className="size-full bg-black object-contain"
        playsInline
        autoPlay
        muted={mobile ? muted : undefined}
        loop={mobile}
        controls={!mobile}
        preload="auto"
        onLoadedMetadata={() => setReady(true)}
        onLoadedData={() => setReady(true)}
        onError={() => setFallback(true)}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onTimeUpdate={(e) => { const el = e.currentTarget; if (el.duration) setPct((el.currentTime / el.duration) * 100); }}
        onClick={mobile ? toggle : undefined}
        aria-label={title}
      />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="size-8 animate-spin rounded-full border-2 border-white/25 border-t-white" aria-label="Carregando vídeo" />
        </div>
      )}
      {mobile && ready && (
        <>
          {paused && (
            <button onClick={toggle} aria-label="Continuar" className="absolute inset-0 grid place-items-center">
              <span className="grid size-16 place-items-center rounded-full bg-black/55 text-3xl text-white">▶</span>
            </button>
          )}
          <button
            onClick={() => { const el = v.current; if (!el) return; el.muted = !muted; setMuted(!muted); if (el.paused) el.play().catch(() => null); }}
            aria-label={muted ? "Ativar som" : "Tirar som"}
            className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1.5 text-xs font-bold text-white ring-1 ring-white/20"
          >
            {muted ? "🔇 Toque para ouvir" : "🔊 Som ligado"}
          </button>
          <div className="absolute inset-x-0 top-0 h-0.5 bg-white/15"><div className="h-full bg-white" style={{ width: `${pct}%` }} /></div>
        </>
      )}
    </div>
  );
}
