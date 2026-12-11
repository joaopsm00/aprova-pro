// Demandas: tipos, filtros e ordenação. Sem dependência de tela, para dar para testar.

export type ColumnRole = "cliente" | "ajuste" | "concluido" | null;
export type Column = { id: string; name: string; color: string; position: number; role: ColumnRole; start_kinds?: string[] };
export type LabelGroup = { id: string; name: string; position: number; exclusive: boolean };
export type Label = { id: string; group_id: string | null; name: string; color: string; position: number };
export type Member = { user_id: string; email: string; name: string | null };

export type Task = {
  id: string;
  column_id: string;
  client_id: string | null;
  post_id: string | null;
  delivery_id?: string | null;
  parent_id?: string | null;
  title: string;
  description: string | null;
  priority: number;
  due_at: string | null;
  due_has_time: boolean;
  position: number;
  created_at: string;
  completed_at: string | null;
  task_assignees: { user_id: string }[];
  task_labels: { label_id: string }[];
  task_checklist: { id: string; done: boolean }[];
  post?: TaskPost | null;
};
export type TaskPost = {
  kind: "reels" | "estatico" | "carrossel"; number: number; cover_id: string | null; video_id: string | null;
  media: { id: string; name: string }[]; approval: "pendente" | "aprovado" | "ajuste"; approval_note: string | null; delivery_id: string; scheduled_at: string | null;
};
export const APPROVAL_CHIP = {
  pendente: { text: "Aguardando cliente", cls: "bg-accent/15 text-accent" },
  ajuste: { text: "Cliente pediu ajuste", cls: "bg-warn/15 text-warn" },
  aprovado: { text: "Aprovado", cls: "bg-ok/15 text-ok" },
} as const;

export type ClientLite = { id: string; name: string; color: string; avatar_url: string | null };
export type Board = {
  me: string; columns: Column[]; groups: LabelGroup[]; labels: Label[]; members: Member[]; clients: ClientLite[]; tasks: Task[];
};

export const TASK_SELECT =
  "id,column_id,client_id,post_id,delivery_id,parent_id,title,description,priority,due_at,due_has_time,position,created_at,completed_at,task_assignees(user_id),task_labels(label_id),task_checklist(id,done),post:posts!tasks_post_id_fkey(kind,number,cover_id,video_id,media,approval,approval_note,delivery_id,scheduled_at)";

export const PRIORITIES = [
  { v: 0, label: "Baixa", cls: "text-mute" },
  { v: 1, label: "Normal", cls: "text-ink" },
  { v: 2, label: "Alta", cls: "text-warn" },
  { v: 3, label: "Urgente", cls: "text-bad" },
] as const;

export const memberName = (m?: Member | null) => (m ? m.name?.trim() || m.email.split("@")[0] : "—");
export const initials = (s: string) => s.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");

/** Paleta para colunas e marcadores: legível no fundo escuro. */
export const SWATCHES = ["#9b948b", "#ff7a00", "#ffb547", "#ff5c4d", "#ff5c8a", "#b48cff", "#5b9cff", "#4cc9d4", "#4cd49a", "#c9b458"];

// ——— Filtros ———
export type DueFilter = "" | "atrasadas" | "hoje" | "semana" | "sem";
export type Filters = {
  q: string;
  people: string[];        // user_id; "none" = sem responsável
  clients: string[];       // client_id; "none" = sem cliente
  labels: string[];        // label_id (marcadores do mesmo grupo: OU; grupos diferentes: E)
  due: DueFilter;
  priorities: number[];
  hideDone: boolean;
};
export const EMPTY_FILTERS: Filters = { q: "", people: [], clients: [], labels: [], due: "", priorities: [], hideDone: false };

export const activeCount = (f: Filters) =>
  (f.q.trim() ? 1 : 0) + (f.people.length ? 1 : 0) + (f.clients.length ? 1 : 0) + (f.labels.length ? 1 : 0) +
  (f.due ? 1 : 0) + (f.priorities.length ? 1 : 0) + (f.hideDone ? 1 : 0);

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Dia yyyy-mm-dd em São Paulo (fuso fixo -03:00). */
export const spDay = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10);

export function isLate(t: Pick<Task, "due_at" | "due_has_time" | "completed_at">, now = Date.now()) {
  if (!t.due_at || t.completed_at) return false;
  if (t.due_has_time) return new Date(t.due_at).getTime() < now;
  return spDay(t.due_at) < spDay(new Date(now).toISOString());
}

export function matches(t: Task, f: Filters, labels: Label[], doneCols: Set<string>, now = Date.now()) {
  if (f.hideDone && doneCols.has(t.column_id)) return false;
  if (f.q.trim()) {
    const hay = norm(`${t.title} ${t.description || ""}`);
    if (!norm(f.q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  if (f.people.length) {
    const who = t.task_assignees.map((a) => a.user_id);
    if (!f.people.some((p) => (p === "none" ? who.length === 0 : who.includes(p)))) return false;
  }
  if (f.clients.length && !f.clients.some((c) => (c === "none" ? !t.client_id : t.client_id === c))) return false;
  if (f.labels.length) {
    const mine = new Set(t.task_labels.map((l) => l.label_id));
    const byGroup = new Map<string, string[]>();
    for (const id of f.labels) {
      const g = labels.find((l) => l.id === id)?.group_id || "_";
      byGroup.set(g, [...(byGroup.get(g) || []), id]);
    }
    for (const ids of byGroup.values()) if (!ids.some((id) => mine.has(id))) return false;
  }
  if (f.priorities.length && !f.priorities.includes(t.priority)) return false;
  if (f.due) {
    const today = spDay(new Date(now).toISOString());
    if (f.due === "sem") { if (t.due_at) return false; }
    else if (!t.due_at) return false;
    else if (f.due === "atrasadas") { if (!isLate(t, now) || doneCols.has(t.column_id)) return false; }
    else if (f.due === "hoje") { if (spDay(t.due_at) !== today) return false; }
    else if (f.due === "semana") {
      const end = new Date(new Date(today + "T12:00:00Z").getTime() + 6 * 86400000).toISOString().slice(0, 10);
      const d = spDay(t.due_at);
      if (d < today || d > end) return false;
    }
  }
  return true;
}

/** Ordem dentro da coluna: posição manual; empate por prazo. */
export const byPosition = (a: Task, b: Task) => a.position - b.position || (a.due_at || "9").localeCompare(b.due_at || "9");

/** Posição para soltar um card entre dois vizinhos (lista já ordenada, sem o card arrastado). */
export function positionAt(list: Pick<Task, "position">[], index: number) {
  const prev = list[index - 1]?.position;
  const next = list[index]?.position;
  if (prev == null && next == null) return 1000;
  if (prev == null) return next! - 1000;
  if (next == null) return prev + 1000;
  return (prev + next) / 2;
}

/** Filtros guardados no navegador (só preferência de tela, nada sensível). */
export function loadSaved<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? { ...fallback, ...JSON.parse(v) } : fallback; } catch { return fallback; }
}
export function store(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
}

// ——— Aprovação de primeira ———
export type ApprovedPost = { client_id: string; approval_at: string | null; adjust_count: number };
export type FirstPass = { total: number; first: number; rate: number | null; prevRate: number | null; byClient: { client_id: string; total: number; first: number; rate: number }[] };

/** Posts aprovados nos últimos `days` dias: quantos o cliente aprovou sem pedir ajuste. */
export function firstPassStats(posts: ApprovedPost[], now = Date.now(), days = 30): FirstPass {
  const span = days * 86400000;
  const inWin = (p: ApprovedPost, from: number, to: number) => { const t = p.approval_at ? new Date(p.approval_at).getTime() : NaN; return t > from && t <= to; };
  const cur = posts.filter((p) => inWin(p, now - span, now));
  const prev = posts.filter((p) => inWin(p, now - 2 * span, now - span));
  const rate = (l: ApprovedPost[]) => (l.length ? l.filter((p) => p.adjust_count === 0).length / l.length : null);
  const map = new Map<string, { total: number; first: number }>();
  for (const p of cur) {
    const m = map.get(p.client_id) || { total: 0, first: 0 };
    m.total++; if (p.adjust_count === 0) m.first++;
    map.set(p.client_id, m);
  }
  return {
    total: cur.length, first: cur.filter((p) => p.adjust_count === 0).length, rate: rate(cur), prevRate: rate(prev),
    byClient: [...map].map(([client_id, m]) => ({ client_id, ...m, rate: m.first / m.total })).sort((a, b) => a.rate - b.rate || b.total - a.total),
  };
}
