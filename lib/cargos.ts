/** Cargos da equipe e o que cada um vê primeiro. Gestor vê tudo. */
export type Cargo = "gestor" | "atendimento" | "designer" | "editor" | "filmmaker";

export const CARGOS: { key: Cargo; label: string; hint: string }[] = [
  { key: "gestor", label: "Gestor", hint: "Vê tudo e cuida da equipe e da marca" },
  { key: "atendimento", label: "Atendimento / social media", hint: "Clientes, cronogramas, aprovações e calendário" },
  { key: "designer", label: "Designer", hint: "Só as demandas de arte dele" },
  { key: "editor", label: "Editor", hint: "Só as edições dele" },
  { key: "filmmaker", label: "Filmmaker", hint: "Gravações e as demandas de captação dele" },
];

export const cargoLabel = (c?: string | null) => CARGOS.find((x) => x.key === c)?.label || "Gestor";

const ALL = ["/", "/demandas", "/calendario", "/gravacoes", "/relatorios", "/equipe"];
const NAV: Record<Cargo, string[]> = {
  gestor: ALL,
  atendimento: ["/", "/demandas", "/calendario", "/gravacoes", "/relatorios", "/equipe"],
  designer: ["/demandas", "/calendario", "/equipe"],
  editor: ["/demandas", "/calendario", "/equipe"],
  filmmaker: ["/demandas", "/calendario", "/gravacoes", "/equipe"],
};

/** Itens do menu para o cargo (desconhecido = gestor). */
export const navFor = (c?: string | null) => NAV[(c as Cargo) in NAV ? (c as Cargo) : "gestor"];

/** Primeira tela do cargo. */
export const homeFor = (c?: string | null) => navFor(c)[0];

/** Cargos que abrem as demandas já filtradas em "minhas". */
export const focusOnMine = (c?: string | null) => c === "designer" || c === "editor" || c === "filmmaker";
