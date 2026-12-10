import { addDays, dayKey, fmtTime } from "./dates";

export type Slot = { id: string; starts_at: string; ends_at: string; place: string | null };
export type TeamSlot = Slot & {
  filmmaker: string; status: "livre" | "reservado" | "confirmado";
  delivery_id: string | null; client_id: string | null; booked_by: string | null; booked_at: string | null; note: string | null;
};

/** Agrupa horários por dia (yyyy-mm-dd em SP), em ordem. */
export function byDay<T extends { starts_at: string }>(slots: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  [...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).forEach((s) => {
    const k = dayKey(s.starts_at);
    m.set(k, [...(m.get(k) || []), s]);
  });
  return [...m.entries()];
}

/** "14:00–17:00" */
export const rangeLabel = (s: { starts_at: string; ends_at: string }) => `${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)}`;

/** Mesmo dia em N semanas seguidas (1 = só este dia). */
export const weekly = (day: string, weeks: number) =>
  Array.from({ length: Math.max(1, Math.min(12, weeks)) }, (_, i) => addDays(day, i * 7));

/** Só dígitos; aceita número com DDI (55...) ou sem (assume Brasil). Inválido = null. */
export function cleanPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (!d) return null;
  const full = d.length <= 11 ? `55${d}` : d;
  return full.length >= 12 && full.length <= 15 ? full : null;
}

export const waLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
