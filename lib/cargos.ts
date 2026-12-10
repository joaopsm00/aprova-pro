/** Cargos criados pela agência: telas, alcance e permissões. */
export type CargoRow = {
  id: string; name: string; scope: "tudo" | "meu"; pages: string[];
  manage: boolean; client_notices: boolean; position: number;
};

export const PAGES: { href: string; label: string }[] = [
  { href: "/", label: "Painel e clientes" },
  { href: "/demandas", label: "Demandas" },
  { href: "/calendario", label: "Calendário" },
  { href: "/gravacoes", label: "Gravações" },
  { href: "/relatorios", label: "Relatórios" },
  { href: "/equipe", label: "Equipe" },
];
const ALL = PAGES.map((p) => p.href);

/** Quem acessa o quê: dono vê tudo; sem cargo vê tudo mas não gerencia. */
export type Access = { pages: string[]; scope: "tudo" | "meu"; manage: boolean };
export function accessOf(role: string | null | undefined, cargo: CargoRow | null | undefined): Access {
  if (role === "owner") return { pages: ALL, scope: "tudo", manage: true };
  if (!cargo) return { pages: ALL, scope: "tudo", manage: false };
  const pages = ALL.filter((h) => cargo.pages.includes(h));
  return { pages: pages.length ? pages : ["/demandas"], scope: cargo.scope, manage: cargo.manage };
}

/** Primeira tela de quem tem esse acesso. */
export const homeOf = (a: Access) => a.pages[0];

/** A tela (rota) pertence a qual item do menu. Entregas não são barradas: o banco já mostra só o permitido. */
export function pageOf(path: string): string | null {
  if (path.startsWith("/entregas")) return null;
  if (path === "/" || path.startsWith("/clientes")) return "/";
  return ALL.find((h) => h !== "/" && path.startsWith(h)) || null;
}

export const SCOPES = [
  { key: "tudo" as const, label: "Tudo da agência", hint: "Todos os clientes, posts e demandas" },
  { key: "meu" as const, label: "Só o que é dele", hint: "Só as demandas em que está ou que criou, e os posts e clientes delas" },
];
