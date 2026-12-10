"use client";
// X de fechar das janelas de post: grande, claro e fixo no canto, fácil de achar e de tocar.
export default function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClose(); }}
      aria-label="Fechar"
      title="Fechar (Esc)"
      className="fixed right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] z-[70] grid size-12 place-items-center rounded-full bg-white text-black shadow-[0_4px_20px_rgba(0,0,0,.5)] ring-1 ring-black/10 transition hover:scale-105 active:scale-95"
    >
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  );
}
