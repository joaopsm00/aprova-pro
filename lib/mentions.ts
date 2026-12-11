// Menções com @ nos comentários: quem foi marcado e como mostrar o texto.
export type Mentionable = { user_id: string; email: string; name: string | null };

/** Como a pessoa aparece depois do @ (nome, ou a parte antes do @ do e-mail). */
export const handleOf = (m: Mentionable) => m.name?.trim() || m.email.split("@")[0];

/** Quem está marcado no texto. Nomes maiores primeiro, para "@Ana Paula" não contar como "@Ana". */
export function mentionsIn(body: string, members: Mentionable[]): string[] {
  const low = body.toLowerCase();
  const found = new Set<string>();
  let rest = low;
  for (const m of [...members].sort((a, b) => handleOf(b).length - handleOf(a).length)) {
    const tag = `@${handleOf(m).toLowerCase()}`;
    const re = new RegExp(`${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u");
    if (re.test(rest)) { found.add(m.user_id); rest = rest.replace(re, " "); }
  }
  return [...found];
}

/** Parte o texto em pedaços normais e menções, para destacar as menções na tela. */
export function splitMentions(body: string, members: Mentionable[]): { text: string; mention: boolean }[] {
  const tags = members.map((m) => `@${handleOf(m)}`).sort((a, b) => b.length - a.length);
  if (!tags.length) return [{ text: body, mention: false }];
  const re = new RegExp(`(${tags.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  const out: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of body.matchAll(re)) {
    if (m.index! > last) out.push({ text: body.slice(last, m.index), mention: false });
    out.push({ text: m[0], mention: true });
    last = m.index! + m[0].length;
  }
  if (last < body.length) out.push({ text: body.slice(last), mention: false });
  return out;
}

/** Palavra que está sendo digitada depois de um @ (para abrir a lista de sugestões). */
export function typingMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(before);
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null;
}
