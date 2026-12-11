-- Lixeira, modelos e prazo do "Gravar" vindo da gravação confirmada.

-- ============ 1. Gravação confirmada vira prazo (e responsável) da tarefa Gravar ============
create or replace function public.recording_sets_gravar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'confirmado' and new.delivery_id is not null
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.starts_at is distinct from new.starts_at
          or old.delivery_id is distinct from new.delivery_id or old.filmmaker is distinct from new.filmmaker) then
    update public.tasks t set due_at = new.starts_at, due_has_time = true
     where t.stage_post_id in (select id from public.posts where delivery_id = new.delivery_id)
       and t.completed_at is null and t.due_at is distinct from new.starts_at;
    if new.filmmaker is not null then
      insert into public.task_assignees(task_id, user_id)
      select t.id, new.filmmaker from public.tasks t
       where t.stage_post_id in (select id from public.posts where delivery_id = new.delivery_id) and t.completed_at is null
      on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists recording_sets_gravar on public.recording_slots;
create trigger recording_sets_gravar after insert or update on public.recording_slots
  for each row execute function public.recording_sets_gravar();

-- Gravar criado depois da gravação já confirmada: nasce com a data dela
create or replace function public.task_gravar_due() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if new.stage_post_id is not null then
    select rs.starts_at into s from public.recording_slots rs join public.posts p on p.delivery_id = rs.delivery_id
     where p.id = new.stage_post_id and rs.status = 'confirmado' order by rs.starts_at limit 1;
    if found then new.due_at := s.starts_at; new.due_has_time := true; end if;
  end if;
  return new;
end $$;
drop trigger if exists task_gravar_due on public.tasks;
create trigger task_gravar_due before insert on public.tasks for each row execute function public.task_gravar_due();

-- ============ 2. Lixeira ============
-- Apagar não apaga: o item (e o que depende dele) entra na lixeira e some das telas.
-- Restaurar devolve tudo. Depois de 30 dias, ou em "Apagar de vez", sai do banco.
create table if not exists public.trash (
  id uuid primary key default gen_random_uuid(),
  batch uuid not null,
  agency_id int not null references public.agency(id) on delete cascade,
  kind text not null check (kind in ('client', 'delivery', 'post', 'task')),
  row_id uuid not null unique,
  root boolean not null default false,
  label text,
  detail text,
  token text,
  deleted_by uuid default auth.uid(),
  deleted_at timestamptz not null default now()
);
create index if not exists trash_batch on public.trash(batch);
create index if not exists trash_agency on public.trash(agency_id, deleted_at desc);
alter table public.trash enable row level security;
grant select on public.trash to authenticated;
drop policy if exists agencia_le on public.trash;
create policy agencia_le on public.trash for select to authenticated
  using (agency_id = public.my_agency() and (public.sees_all() or deleted_by = auth.uid()));

create or replace function public.in_trash(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trash where row_id = rid)
$$;

-- some das telas (inclusive dentro de outras consultas)
do $$
declare t text;
begin
  foreach t in array array['clients', 'deliveries', 'posts', 'tasks'] loop
    execute format('drop policy if exists lixeira_esconde on public.%I', t);
    execute format('create policy lixeira_esconde on public.%I as restrictive for select to authenticated using (not public.in_trash(id))', t);
  end loop;
end $$;

create or replace function public.trash_put(p_kind text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  b uuid := gen_random_uuid();
  aid int := public.my_agency();
  lbl text; det text;
  dels uuid[] := '{}'; pos uuid[] := '{}'; tks uuid[] := '{}';
begin
  if aid is null then raise exception 'sem agência'; end if;
  if public.in_trash(p_id) then return null; end if;

  if p_kind = 'client' then
    select c.name into lbl from public.clients c where c.id = p_id and c.agency_id = aid and public.client_visible(c.id);
    if lbl is null then raise exception 'não encontrado'; end if;
    select coalesce(array_agg(id), '{}') into dels from public.deliveries where client_id = p_id;
    select coalesce(array_agg(id), '{}') into pos from public.posts where delivery_id = any(dels) or client_id = p_id;
    select coalesce(array_agg(id), '{}') into tks from public.tasks
     where client_id = p_id or delivery_id = any(dels) or post_id = any(pos) or stage_post_id = any(pos);
  elsif p_kind = 'delivery' then
    select d.title, c.name into lbl, det from public.deliveries d join public.clients c on c.id = d.client_id
     where d.id = p_id and c.agency_id = aid and public.delivery_visible(d.id);
    if lbl is null then raise exception 'não encontrado'; end if;
    dels := array[p_id];
    select coalesce(array_agg(id), '{}') into pos from public.posts where delivery_id = p_id;
    select coalesce(array_agg(id), '{}') into tks from public.tasks
     where delivery_id = p_id or post_id = any(pos) or stage_post_id = any(pos);
  elsif p_kind = 'post' then
    select initcap(case p.kind when 'estatico' then 'estático' else p.kind end) || ' ' || p.number || coalesce(' · ' || p.title, ''), d.title || ' · ' || c.name
      into lbl, det from public.posts p join public.deliveries d on d.id = p.delivery_id join public.clients c on c.id = p.client_id
     where p.id = p_id and c.agency_id = aid and public.post_visible(p.id);
    if lbl is null then raise exception 'não encontrado'; end if;
    pos := array[p_id];
    select coalesce(array_agg(id), '{}') into tks from public.tasks where post_id = p_id or stage_post_id = p_id;
  elsif p_kind = 'task' then
    select t.title, c.name into lbl, det from public.tasks t left join public.clients c on c.id = t.client_id
     where t.id = p_id and t.agency_id = aid and public.task_visible(t.id);
    if lbl is null then raise exception 'não encontrado'; end if;
    with recursive tree as (select id from public.tasks where id = p_id
      union select t.id from public.tasks t join tree on t.parent_id = tree.id)
    select array_agg(id) into tks from tree;
  else
    raise exception 'tipo inválido';
  end if;

  -- o item escolhido
  insert into public.trash(batch, agency_id, kind, row_id, root, label, detail)
  values (b, aid, p_kind, p_id, true, left(lbl, 200), left(det, 200));
  -- o que depende dele (o que já estava na lixeira fica no lote dele)
  insert into public.trash(batch, agency_id, kind, row_id, token)
  select b, aid, 'delivery', d.id, d.public_token from public.deliveries d where d.id = any(dels) and d.id <> p_id
  on conflict (row_id) do nothing;
  insert into public.trash(batch, agency_id, kind, row_id) select b, aid, 'post', x from unnest(pos) x where x <> p_id on conflict (row_id) do nothing;
  insert into public.trash(batch, agency_id, kind, row_id) select b, aid, 'task', x from unnest(tks) x where x <> p_id on conflict (row_id) do nothing;

  -- link do cliente para de abrir: troca o token e guarda o antigo
  update public.trash tr set token = d.public_token from public.deliveries d
   where tr.batch = b and tr.kind = 'delivery' and d.id = tr.row_id;
  update public.deliveries set public_token = replace(gen_random_uuid()::text, '-', '')
   where id in (select row_id from public.trash where batch = b and kind = 'delivery');
  return b;
end $$;

create or replace function public.trash_restore(p_batch uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.trash where batch = p_batch and root and agency_id = public.my_agency();
  if not found then raise exception 'não encontrado'; end if;
  if not (public.sees_all() or r.deleted_by = auth.uid()) then raise exception 'sem permissão'; end if;
  -- o "pai" ainda na lixeira? restaure ele antes
  if (r.kind = 'delivery' and exists (select 1 from public.deliveries d where d.id = r.row_id and public.in_trash(d.client_id)))
     or (r.kind = 'post' and exists (select 1 from public.posts p where p.id = r.row_id and public.in_trash(p.delivery_id)))
     or (r.kind = 'task' and exists (select 1 from public.tasks t where t.id = r.row_id and t.parent_id is not null and public.in_trash(t.parent_id))) then
    raise exception 'restaure_pai_antes';
  end if;
  update public.deliveries d set public_token = tr.token from public.trash tr
   where tr.batch = p_batch and tr.kind = 'delivery' and tr.token is not null and d.id = tr.row_id;
  delete from public.trash where batch = p_batch;
end $$;

-- apaga de vez (cascata do banco cuida do resto)
create or replace function public.trash_purge(p_batch uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.trash where batch = p_batch and root and agency_id = public.my_agency();
  if not found then return; end if;
  if not (public.is_manager() or r.deleted_by = auth.uid()) then raise exception 'sem permissão'; end if;
  perform public.trash_drop(p_batch);
end $$;

create or replace function public.trash_drop(p_batch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.tasks where id in (select row_id from public.trash where batch = p_batch and kind = 'task');
  delete from public.posts where id in (select row_id from public.trash where batch = p_batch and kind = 'post');
  delete from public.deliveries where id in (select row_id from public.trash where batch = p_batch and kind = 'delivery');
  delete from public.clients where id in (select row_id from public.trash where batch = p_batch and kind = 'client');
  delete from public.trash where batch = p_batch;
end $$;
revoke execute on function public.trash_drop(uuid) from public, anon, authenticated;

-- some sozinho depois de 30 dias (roda quando alguém abre a lixeira)
create or replace function public.trash_cleanup() returns int
language plpgsql security definer set search_path = public as $$
declare b uuid; n int := 0;
begin
  for b in select batch from public.trash where root and agency_id = public.my_agency() and deleted_at < now() - interval '30 days' loop
    perform public.trash_drop(b); n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function public.trash_put(text, uuid), public.trash_restore(uuid), public.trash_purge(uuid), public.trash_cleanup() from public, anon;
grant execute on function public.trash_put(text, uuid), public.trash_restore(uuid), public.trash_purge(uuid), public.trash_cleanup() to authenticated;

-- link do cliente: post na lixeira não aparece (funções recriadas a partir da versão de produção)
CREATE OR REPLACE FUNCTION public.get_public_delivery(token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
         order by p.scheduled_at nulls last, p.kind, p.number) from public.posts p where p.delivery_id = d.id and not public.in_trash(p.id)), '[]'::jsonb)
  )
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  join public.agency a on a.id = c.agency_id
  where d.public_token = token
    and (d.status <> 'rascunho' or d.plan_status in ('enviado', 'aprovado') or public.owns_client(c.id))
$function$;

CREATE OR REPLACE FUNCTION public.get_public_profile_sim(token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'client', jsonb_build_object('name', c.name, 'handle', c.handle, 'color', c.color, 'avatar_url', c.avatar_url,
      'profile_sim', coalesce(c.profile_sim, '{}'::jsonb)),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d2.id, 'title', d2.title, 'status', d2.status))
       from public.deliveries d2 where d2.client_id = c.id and d2.status <> 'rascunho' and not public.in_trash(d2.id)), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(jsonb_build_object(
         'id', p.id, 'delivery_id', p.delivery_id, 'kind', p.kind, 'number', p.number, 'title', p.title, 'caption', p.caption,
         'scheduled_at', p.scheduled_at, 'video_id', p.video_id, 'cover_id', p.cover_id, 'media', p.media, 'folder_id', p.folder_id,
         'approval', p.approval, 'approval_note', p.approval_note, 'posted', p.posted, 'published_at', p.published_at,
         'auto_publish', p.auto_publish)
         order by p.scheduled_at nulls last, p.kind, p.number)
       from public.posts p join public.deliveries d2 on d2.id = p.delivery_id
       where d2.client_id = c.id and d2.status <> 'rascunho' and not public.in_trash(p.id) and not public.in_trash(d2.id)), '[]'::jsonb)
  )
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  where d.public_token = token and (d.status <> 'rascunho' or public.owns_client(c.id))
$function$;

-- ============ 3. Modelos (cronograma e demanda) ============
create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  kind text not null check (kind in ('cronograma', 'demanda')),
  name text not null check (char_length(name) between 1 and 60),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 200000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists templates_agency on public.templates(agency_id, kind, name);
alter table public.templates enable row level security;
grant select, insert, update, delete on public.templates to authenticated;
drop policy if exists agencia_le on public.templates;
drop policy if exists agencia_cria on public.templates;
drop policy if exists agencia_edita on public.templates;
drop policy if exists agencia_apaga on public.templates;
create policy agencia_le on public.templates for select to authenticated using (agency_id = public.my_agency());
create policy agencia_cria on public.templates for insert to authenticated with check (agency_id = public.my_agency());
create policy agencia_edita on public.templates for update to authenticated using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());
create policy agencia_apaga on public.templates for delete to authenticated using (agency_id = public.my_agency() and (created_by = auth.uid() or public.is_manager()));
