-- Simulador de Perfil no link do cliente (somente leitura).
-- Pelo token de uma entrega já enviada, devolve o cabeçalho do simulador e os posts das
-- entregas ENVIADAS do mesmo cliente (nunca rascunhos, nunca outro cliente).
-- Não mexe em get_public_delivery.
create or replace function public.get_public_profile_sim(token text) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'client', jsonb_build_object('name', c.name, 'handle', c.handle, 'color', c.color, 'avatar_url', c.avatar_url,
      'profile_sim', coalesce(c.profile_sim, '{}'::jsonb)),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d2.id, 'title', d2.title, 'status', d2.status))
       from public.deliveries d2 where d2.client_id = c.id and d2.status <> 'rascunho'), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(jsonb_build_object(
         'id', p.id, 'delivery_id', p.delivery_id, 'kind', p.kind, 'number', p.number, 'title', p.title, 'caption', p.caption,
         'scheduled_at', p.scheduled_at, 'video_id', p.video_id, 'cover_id', p.cover_id, 'media', p.media, 'folder_id', p.folder_id,
         'approval', p.approval, 'approval_note', p.approval_note, 'posted', p.posted, 'published_at', p.published_at,
         'auto_publish', p.auto_publish)
         order by p.scheduled_at nulls last, p.kind, p.number)
       from public.posts p join public.deliveries d2 on d2.id = p.delivery_id
       where d2.client_id = c.id and d2.status <> 'rascunho'), '[]'::jsonb)
  )
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  where d.public_token = token and (d.status <> 'rascunho' or public.owns_client(c.id))
$$;

revoke all on function public.get_public_profile_sim(text) from public;
grant execute on function public.get_public_profile_sim(text) to anon, authenticated;
