// "Janeiro 2027" -> "janeiro-2027": identifica o mês no link fixo do cliente (?mes=)
export function monthKey(t: string) {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
