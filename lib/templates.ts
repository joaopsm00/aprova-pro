import { supabase } from "@/lib/supabase";
export { dayInMonth } from "@/lib/dates";

/** Modelos da agência: cronograma (lista de posts) e demanda (título, descrição, checklist, marcadores). */
export type PlanItem = { kind: "reels" | "carrossel" | "estatico"; title: string | null; caption: string | null; script: string | null; day: number | null; time: string | null };
export type TaskTpl = { title: string; description: string | null; priority: number; checklist: string[]; labels: string[] };
export type Template<T = unknown> = { id: string; kind: "cronograma" | "demanda"; name: string; data: T; created_by: string | null };

export async function listTemplates<T>(kind: Template["kind"]): Promise<Template<T>[]> {
  const { data } = await supabase.from("templates").select("id,kind,name,data,created_by").eq("kind", kind).order("name");
  return (data as Template<T>[]) || [];
}
export async function saveTemplate(kind: Template["kind"], name: string, data: unknown) {
  return supabase.from("templates").insert({ kind, name: name.trim().slice(0, 60), data });
}
export async function deleteTemplate(id: string) {
  return supabase.from("templates").delete().eq("id", id);
}

/** Joga para a lixeira. Volta o lote (para desfazer) ou um erro legível. */
export async function toTrash(kind: "client" | "delivery" | "post" | "task", id: string) {
  const { data, error } = await supabase.rpc("trash_put", { p_kind: kind, p_id: id });
  // banco ainda sem lixeira: apaga como antes
  if (error?.code === "PGRST202") {
    const table = { client: "clients", delivery: "deliveries", post: "posts", task: "tasks" }[kind];
    const r = await supabase.from(table).delete().eq("id", id);
    return { batch: null, error: r.error };
  }
  return { batch: (data as string | null) ?? null, error };
}
