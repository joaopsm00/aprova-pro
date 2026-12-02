"use client";
import { useState } from "react";

/** Botão de apagar com confirmação em janela. */
export default function DeleteButton({ label = "Apagar", title, detail, onConfirm, className = "" }: {
  label?: string; title: string; detail: string; onConfirm: () => Promise<void> | void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); setOpen(false); } };
  return (
    <>
      <button type="button" className={className || "btn border-bad/30 text-bad hover:border-bad"} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}>
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4" onClick={() => !busy && setOpen(false)} role="dialog" aria-modal="true">
          <div className="card w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="mt-2 text-sm text-mute">{detail}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn" onClick={() => setOpen(false)} disabled={busy}>Cancelar</button>
              <button className="btn-pri bg-bad hover:bg-bad/90" onClick={go} disabled={busy} autoFocus>{busy ? "Apagando…" : "Apagar"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
