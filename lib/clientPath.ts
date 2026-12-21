// Endereço interno da página do cliente: /clientes/<slug> (o mesmo do link fixo).
// Sem slug, cai no id; /clientes/<id> continua funcionando e troca para o slug.
export const clientPath = (c: { id: string; slug?: string | null }) => `/clientes/${c.slug || c.id}`;
export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
