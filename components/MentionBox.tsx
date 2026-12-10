"use client";
import { useRef, useState } from "react";
import { handleOf, mentionsIn, splitMentions, typingMention, type Mentionable } from "@/lib/mentions";

/** Campo de comentário com @ para marcar alguém da equipe. Envia o texto e a lista de quem foi marcado. */
export default function MentionBox({ members, me, placeholder = "Escrever comentário · @ para marcar alguém", onSend }: {
  members: Mentionable[]; me: string; placeholder?: string;
  onSend: (body: string, mentions: string[]) => Promise<boolean> | boolean;
}) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState<{ start: number; query: string } | null>(null);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const others = members.filter((m) => m.user_id !== me);
  const sugg = typing ? others.filter((m) => {
    const q = typing.query.toLowerCase();
    return handleOf(m).toLowerCase().includes(q) || m.email.toLowerCase().startsWith(q);
  }).slice(0, 6) : [];

  const update = (text: string, caret: number) => { setMsg(text); setTyping(typingMention(text, caret)); setHi(0); };
  const pick = (m: Mentionable) => {
    if (!typing) return;
    const tag = `@${handleOf(m)} `;
    const caret = ref.current?.selectionStart ?? msg.length;
    const next = msg.slice(0, typing.start) + tag + msg.slice(caret);
    setMsg(next); setTyping(null);
    requestAnimationFrame(() => { const pos = typing.start + tag.length; ref.current?.focus(); ref.current?.setSelectionRange(pos, pos); });
  };
  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const body = msg.trim().slice(0, 4000);
    if (!body || busy) return;
    setBusy(true);
    const ok = await onSend(body, mentionsIn(body, others));
    setBusy(false);
    if (ok) { setMsg(""); setTyping(null); }
  };

  return (
    <form className="relative mt-3 flex gap-2" onSubmit={send}>
      <textarea ref={ref} className="field min-h-11 resize-none py-2" rows={1} placeholder={placeholder} value={msg} maxLength={4000} aria-label="Comentário"
        aria-autocomplete="list" aria-expanded={sugg.length > 0}
        onChange={(e) => update(e.target.value, e.target.selectionStart)}
        onKeyDown={(e) => {
          if (sugg.length) {
            if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => (h + 1) % sugg.length); return; }
            if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h - 1 + sugg.length) % sugg.length); return; }
            if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(sugg[hi]); return; }
            if (e.key === "Escape") { e.preventDefault(); setTyping(null); return; }
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
        }} />
      <button className="btn-pri shrink-0" disabled={!msg.trim() || busy}>{busy ? "Enviando…" : "Enviar"}</button>
      {sugg.length > 0 && (
        <ul role="listbox" className="card absolute bottom-full left-0 z-20 mb-1 grid w-64 p-1 shadow-lg">
          {sugg.map((m, i) => (
            <li key={m.user_id} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(m); }}
                className={`w-full rounded-md px-3 py-2 text-left text-sm ${i === hi ? "bg-paper" : "hover:bg-paper"}`}>
                <b>{handleOf(m)}</b> <span className="text-xs text-mute">{m.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

/** Texto do comentário com as menções destacadas. */
export function CommentText({ body, members }: { body: string; members: Mentionable[] }) {
  return (
    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">
      {splitMentions(body, members).map((p, i) => p.mention ? <b key={i} className="text-accent">{p.text}</b> : <span key={i}>{p.text}</span>)}
    </p>
  );
}
