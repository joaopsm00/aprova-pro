export const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
export const WEEKDAYS = ["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"];

const TZ = "America/Sao_Paulo";

export function fmtDate(iso: string | null | undefined, withTime = false) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", {
    timeZone: TZ, day: "2-digit", month: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export function daysFrom(iso: string | null) {
  if (!iso) return null;
  return Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
}

export function relDays(iso: string | null) {
  const d = daysFrom(iso);
  if (d == null) return "nunca";
  if (d === 0) return "hoje";
  if (d === 1) return "ontem";
  if (d === -1) return "amanhã";
  return d > 0 ? `há ${d} dias` : `em ${-d} dias`;
}

/** Partes de data em São Paulo, para inputs date/time */
export function localParts(iso: string | null) {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === "24" ? "00" : p.hour}:${p.minute}` };
}
/** São Paulo não tem horário de verão desde 2019: -03:00 fixo */
export function toIso(date: string, time: string) {
  if (!date) return null;
  return new Date(`${date}T${time || "12:00"}:00-03:00`).toISOString();
}
/** Chave yyyy-mm-dd em SP */
export const dayKey = (iso: string) => localParts(iso).date;

export function nextMonthTitle() {
  const d = new Date();
  const m = (d.getMonth() + 1) % 12;
  const y = d.getFullYear() + (m === 0 ? 1 : 0);
  return `${MONTHS[m]} ${y}`;
}

/** Segunda-feira (yyyy-mm-dd) da semana de uma data yyyy-mm-dd */
export function mondayOf(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}
export function addDays(key: string, n: number) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}
export const ddmm = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
export const weekdayOf = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** "agora", "há 5 min", "há 3 h", "ontem 14:02", "28/11 14:02" */
export function relTime(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.round(ms / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 12) return `há ${h} h`;
  const t = fmtTime(iso);
  if (dayKey(iso) === dayKey(new Date(Date.now() - 86400000).toISOString())) return `ontem ${t}`;
  if (dayKey(iso) === dayKey(new Date().toISOString())) return `hoje ${t}`;
  return `${fmtDate(iso)} ${t}`;
}

/** Leva o dia do mês de um post para outro mês, sem passar do último dia. */
export function dayInMonth(year: number, month0: number, day: number) {
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  return `${year}-${String(month0 + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}


/** "Janeiro 2027" → { y: 2027, m0: 0 }. Sem mês reconhecível, null. */
export function monthOfTitle(title: string): { y: number; m0: number } | null {
  const t = title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const m0 = MONTHS.findIndex((m) => t.includes(m.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()));
  const y = t.match(/\b(20\d\d)\b/);
  if (m0 < 0) return null;
  return { y: y ? +y[1] : new Date().getFullYear(), m0 };
}
