-- Link antigo /p/<token> redireciona para o link fixo do cliente (/<slug>?mes=...).
-- Só para entregas já enviadas; rascunho continua abrindo em /p/<token> para a equipe.
create or replace function public.client_link_for_token(token text) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('slug', c.slug, 'title', d.title)
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  where d.public_token = token and d.status <> 'rascunho' and c.slug is not null
$$;

revoke all on function public.client_link_for_token(text) from public;
grant execute on function public.client_link_for_token(text) to anon, authenticated;
