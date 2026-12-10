// Central de tarefas: tipos, rótulos e filtros (puros, testados em tasks.test.ts)

export type TaskStatus = "a_fazer" | "em_andamento" | "em_revisao" | "concluida" | "cancelada";
export type TaskPriority = "baixa" | "media" | "alta" | "urgente";
export type TaskRole = "responsavel" | "colaborador" | "observador";

export type TaskMember = { task_id: string; user_id: string; role: TaskRole };

export type Task = {
  id: string;
  client_id: string | null;
  delivery_id: string | null;
  post_id: string | null;
  parent_id: string | null;
  title: string;
  description: string | null;
  category_id: string | null;
  type_id: string | null;
  due_at: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  task_members?: TaskMember[];
};

export type Category = { id: string; name: string; color: string; position: number; archived: boolean };
export type TaskType = { id: string; category_id: string | null; name: string; archived: boolean };
export type ChecklistItem = { id: string; task_id: string; text: string; done: boolean; position: number };
export type TaskEvent = { id: number; task_id: string; actor: string | null; kind: string; detail: Record<string, unknown>; created_at: string };
export type Person = { user_id: string; email: string; name: string | null };

export const STATUS_LABEL: Record<TaskStatus, string> = {
  a_fazer: "A fazer",
  em_andamento: "Em andamento",
  em_revisao: "Em revisão",
  concluida: "Concluída",
  cancelada: "Cancelada",
};
export const STATUS_TONE: Record<TaskStatus, string> = {
  a_fazer: "bg-ink/5 text-ink",
  em_andamento: "bg-accent/10 text-accent",
  em_revisao: "bg-warn/10 text-warn",
  concluida: "bg-ok/10 text-ok",
  cancelada: "bg-ink/5 text-mute line-through",
};
export const PRIORITY_LABEL: Record<TaskPriority, string> = { baixa: "Baixa", media: "Média", alta: "Alta", urgente: "Urgente" };
export const PRIORITY_RANK: Record<TaskPriority, number> = { urgente: 0, alta: 1, media: 2, baixa: 3 };
export const ROLE_LABEL: Record<TaskRole, string> = { responsavel: "Responsável", colaborador: "Colaborador", observador: "Observador" };

export const OPEN: TaskStatus[] = ["a_fazer", "em_andamento", "em_revisao"];
export const isOpen = (t: Pick<Task, "status">) => OPEN.includes(t.status);
export const isLate = (t: Pick<Task, "status" | "due_at">, now = Date.now()) =>
  isOpen(t) && !!t.due_at && new Date(t.due_at).getTime() < now;

export const ownerOf = (t: Task) => t.task_members?.find((m) => m.role === "responsavel")?.user_id ?? null;
export const peopleOf = (t: Task, role: TaskRole) => (t.task_members || []).filter((m) => m.role === role).map((m) => m.user_id);
export const personName = (p?: Person | null) => (p ? p.name?.trim() || p.email.split("@")[0] : "—");

export type View = "minhas" | "equipe" | "atrasadas" | "sem_responsavel";
export const VIEW_LABEL: Record<View, string> = {
  minhas: "Minhas tarefas",
  equipe: "Tarefas da equipe",
  atrasadas: "Atrasadas",
  sem_responsavel: "Sem responsável",
};

export type Filters = {
  owner?: string;        // responsável principal ou colaborador
  observer?: string;
  client?: string;       // "none" = sem cliente
  category?: string;
  type?: string;
  status?: TaskStatus | "abertas" | "todas";
  priority?: TaskPriority;
  from?: string;         // yyyy-mm-dd (prazo)
  to?: string;
  q?: string;
};

const dayOf = (iso: string) => {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  return f.format(d);
};

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Aplica a visão e os filtros combinados. Só tarefas principais (subtarefas aparecem dentro da mãe). */
export function filterTasks(tasks: Task[], view: View, me: string, f: Filters, now = Date.now()): Task[] {
  const status = f.status || "abertas";
  return tasks.filter((t) => {
    if (t.parent_id) return false;
    const owner = ownerOf(t);
    const doers = [owner, ...peopleOf(t, "colaborador")].filter(Boolean) as string[];
    if (view === "minhas" && !doers.includes(me)) return false;
    if (view === "atrasadas" && !isLate(t, now)) return false;
    if (view === "sem_responsavel" && (owner || !isOpen(t))) return false;
    if (status === "abertas" && !isOpen(t)) return false;
    if (status !== "abertas" && status !== "todas" && t.status !== status) return false;
    if (f.owner && !doers.includes(f.owner)) return false;
    if (f.observer && !peopleOf(t, "observador").includes(f.observer)) return false;
    if (f.client === "none" ? t.client_id : f.client && t.client_id !== f.client) return false;
    if (f.category && t.category_id !== f.category) return false;
    if (f.type && t.type_id !== f.type) return false;
    if (f.priority && t.priority !== f.priority) return false;
    if ((f.from || f.to) && !t.due_at) return false;
    if (f.from && dayOf(t.due_at!) < f.from) return false;
    if (f.to && dayOf(t.due_at!) > f.to) return false;
    if (f.q && !norm(`${t.title} ${t.description || ""}`).includes(norm(f.q.trim()))) return false;
    return true;
  });
}

export type Sort = "prazo" | "prioridade" | "recentes";
export function sortTasks(tasks: Task[], sort: Sort): Task[] {
  const due = (t: Task) => (t.due_at ? new Date(t.due_at).getTime() : Infinity);
  return [...tasks].sort((a, b) => {
    if (sort === "recentes") return b.created_at.localeCompare(a.created_at);
    if (sort === "prioridade") return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || due(a) - due(b);
    return due(a) - due(b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  });
}

/** Tarefas que ainda impedem esta de ser concluída. */
export function blockers(taskId: string, deps: { task_id: string; depends_on: string }[], all: Task[]): Task[] {
  const byId = new Map(all.map((t) => [t.id, t]));
  return deps.filter((d) => d.task_id === taskId).map((d) => byId.get(d.depends_on)).filter((t): t is Task => !!t && isOpen(t));
}

/** Prazo relativo curto: "hoje", "amanhã", "atrasada 3 dias", "em 5 dias" */
export function dueLabel(t: Pick<Task, "due_at" | "status">, now = Date.now()) {
  if (!t.due_at) return "";
  const today = dayOf(new Date(now).toISOString());
  const d = dayOf(t.due_at);
  const diff = Math.round((Date.parse(d) - Date.parse(today)) / 86400000);
  if (isOpen(t) && new Date(t.due_at).getTime() < now) return diff === 0 ? "vence hoje (passou)" : `atrasada ${-diff} dia${diff === -1 ? "" : "s"}`;
  if (diff === 0) return "hoje";
  if (diff === 1) return "amanhã";
  if (diff < 0) return `${-diff} dia${diff === -1 ? "" : "s"} atrás`;
  return `em ${diff} dias`;
}
