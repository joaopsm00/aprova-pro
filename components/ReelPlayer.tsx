"use client";
import { useEffect, useRef, useState } from "react";
import { previewUrl } from "@/lib/drive";

// Arquivo original do Drive (a qualidade em que foi exportado, ex. 1080p). confirm=t pula o aviso de vírus de arquivo grande.
const originalUrl = (id: string) => `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;

/**
 * Player do reels: toca o arquivo original (qualidade máxima) com controles próprios.
 * Se o arquivo não carregar (erro ou mais de 12 s sem imagem), troca sozinho pelo player do Drive.
 * mobile=true: estilo Instagram (tela cheia, mudo no início, toque pausa, sem controles nativos
 * — o rodapé com os botões de aprovação fica por cima).
 */
export default function ReelPlayer({ id, title, mobile, className = "" }: { id: string; title: string; mobile: boolean; className?: string }) {
  const v = useRef<HTMLVideoElement>(null);
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [pct, setPct] = useState(0);

  useEffect(() => {
    setFallback(false); setReady(false); setPct(0); setPaused(false);
    const t = setTimeout(() => { if (!v.current || v.current.readyState < 2) setFallback(true); }, 12000);
    return () => clearTimeout(t);
  }, [id]);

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
