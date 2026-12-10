"use client";
import { useEffect } from "react";

/** Janela que vira folha de baixo no celular. Fecha com Esc ou tocando fora. */
export default function Sheet({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = o; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`card flex max-h-[92vh] supports-[height:100dvh]:max-h-[92dvh] w-full flex-col rounded-b-none sm:rounded-b-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 className="truncate text-lg font-extrabold">{title}</h2>
          <button className="grid size-9 place-items-center rounded-lg text-mute hover:bg-paper hover:text-ink" onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

