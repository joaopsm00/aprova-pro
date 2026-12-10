"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// Arrastar com o dedo ou com o mouse (Pointer Events), igual no celular e no computador.
// Os alvos marcam onde dá para soltar com data-drop="valor".
// Só vira arraste depois de mover alguns pixels: um toque simples continua sendo clique.

export type DropInfo = { id: string; target: string; y: number };
type State = { id: string; label: string; x: number; y: number; x0: number; y0: number; active: boolean; over: string | null };

export function useDrag(onDrop: (d: DropInfo) => void) {
  const [drag, setDrag] = useState<State | null>(null);
  const cur = useRef<State | null>(null);
  const cb = useRef(onDrop);
  cb.current = onDrop;
  const scroller = useRef<number | null>(null);

  const set = (s: State | null) => { cur.current = s; setDrag(s); };
  const targetAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    return el?.closest<HTMLElement>("[data-drop]")?.dataset.drop || null;
  };
  const stopScroll = () => { if (scroller.current) cancelAnimationFrame(scroller.current); scroller.current = null; };
  // perto da borda, rola a área horizontal do quadro
  const edgeScroll = (x: number) => {
    stopScroll();
    const board = document.querySelector<HTMLElement>("[data-board]");
    if (!board) return;
    const r = board.getBoundingClientRect();
    const v = x < r.left + 48 ? -14 : x > r.right - 48 ? 14 : 0;
    if (!v) return;
    const step = () => { board.scrollLeft += v; scroller.current = requestAnimationFrame(step); };
    scroller.current = requestAnimationFrame(step);
  };

  const id = drag?.id;
  useEffect(() => {
    if (!id) return;
    const move = (e: PointerEvent) => {
      const d = cur.current;
      if (!d) return;
      const active = d.active || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6;
      if (active) {
        e.preventDefault();
        if (!d.active) { document.body.style.userSelect = "none"; window.getSelection()?.removeAllRanges(); }
        edgeScroll(e.clientX);
      }
      set({ ...d, active, x: e.clientX, y: e.clientY, over: active ? targetAt(e.clientX, e.clientY) : null });
    };
    const up = (e: PointerEvent) => {
      stopScroll();
      const d = cur.current;
      set(null);
      if (!d?.active) return;
      const t = targetAt(e.clientX, e.clientY);
      if (t) cb.current({ id: d.id, target: t, y: e.clientY });
    };
    const cancel = () => { stopScroll(); set(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") cancel(); };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      stopScroll();
      document.body.style.userSelect = "";
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useCallback((id: string, label: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    set({ id, label, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, active: false, over: null });
  }, []);

  return { drag: drag?.active ? drag : null, start };
}
