-- Roteiro de cada post (cenas, texto falado, referências), aprovado pelo cliente antes da produção.
alter table public.posts add column if not exists script text;

-- link do cliente: no modo roteiro (entrega ainda em rascunho) mostra o roteiro, sem arquivos
create or replace function public.get_public_delivery(token text) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'delivery', jsonb_build_object('id', d.id, 'title', d.title, 'status', d.status, 'reminders', coalesce(d.reminders, a.reminders), 'sent_at', d.sent_at,
      'approved_at', d.approved_at, 'approved_by', d.approved_by,
      'plan_status', d.plan_status, 'plan_sent_at', d.plan_sent_at, 'plan_approved_at', d.plan_approved_at, 'plan_approved_by', d.plan_approved_by),
    'client', jsonb_build_object('name', c.name, 'handle', c.handle, 'color', c.color, 'avatar_url', c.avatar_url),
    'agency', jsonb_build_object('name', a.name, 'logo_url', a.logo_url, 'accent', a.accent),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'kind',p.kind,'number',p.number,'title',p.title,'caption',p.caption,
         'script', case when d.status = 'rascunho' then p.script else null end,
         'scheduled_at',p.scheduled_at,
         'video_id', case when d.status = 'rascunho' then null else p.video_id end,
         'cover_id', case when d.status = 'rascunho' then null else p.cover_id end,
         'media', case when d.status = 'rascunho' then '[]'::jsonb else p.media end,
         'folder_id', case when d.status = 'rascunho' then null else p.folder_id end,
         'approval',p.approval,'approval_note',p.approval_note,
         'plan_approval',p.plan_approval,'plan_note',p.plan_note)
         order by p.scheduled_at nulls last, p.kind, p.number) from public.posts p where p.delivery_id = d.id), '[]'::jsonb)
  )
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  join public.agency a on a.id = c.agency_id
  where d.public_token = token
    and (d.status <> 'rascunho' or d.plan_status in ('enviado', 'aprovado') or public.owns_client(c.id))
$$;
