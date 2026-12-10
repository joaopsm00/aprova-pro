-- Bloqueio total por cargo (pedido do Jp em 10/dez).
-- Dono, gestor e atendimento veem tudo da agência.
-- Designer, editor e filmmaker só veem as demandas deles (atribuídas ou criadas por eles),
-- o card-pai e as subtarefas dessas demandas, e os posts, entregas e clientes ligados a elas.
-- Filmmaker vê também as próprias gravações. As regras são RESTRICTIVE: somam às que já existem.

create or replace function public.sees_all() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.members where user_id = auth.uid() and (role = 'owner' or cargo in ('gestor','atendimento'))) $$;

create or replace function public.task_visible(tid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if public.sees_all() then return true; end if;
  return exists (
    select 1 from public.tasks t
     where t.id = tid and t.agency_id = public.my_agency() and (
       t.created_by = auth.uid()
       or exists (select 1 from public.task_assignees a where a.task_id = t.id and a.user_id = auth.uid())
       or exists (select 1 from public.task_assignees a join public.tasks c on c.id = a.task_id where c.parent_id = t.id and a.user_id = auth.uid())
       or (t.parent_id is not null and exists (select 1 from public.task_assignees a where a.task_id = t.parent_id and a.user_id = auth.uid()))
     ));
end $$;

create or replace function public.post_visible(pid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if public.sees_all() then return true; end if;
  return exists (select 1 from public.tasks t where (t.post_id = pid or t.stage_post_id = pid) and public.task_visible(t.id));
end $$;

create or replace function public.delivery_visible(did uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if public.sees_all() then return true; end if;
  return exists (select 1 from public.posts p where p.delivery_id = did and public.post_visible(p.id))
      or exists (select 1 from public.tasks t where t.delivery_id = did and public.task_visible(t.id))
      or exists (select 1 from public.recording_slots s where s.delivery_id = did and s.filmmaker = auth.uid());
end $$;

create or replace function public.client_visible(cid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if public.sees_all() then return true; end if;
  return exists (select 1 from public.deliveries d where d.client_id = cid and public.delivery_visible(d.id))
      or exists (select 1 from public.tasks t where t.client_id = cid and public.task_visible(t.id));
end $$;

revoke execute on function public.sees_all(), public.task_visible(uuid), public.post_visible(uuid), public.delivery_visible(uuid), public.client_visible(uuid) from public, anon;
grant execute on function public.sees_all(), public.task_visible(uuid), public.post_visible(uuid), public.delivery_visible(uuid), public.client_visible(uuid) to authenticated;

-- Regras restritivas para ler, editar e apagar (criar segue as regras de sempre).
do $$
declare
  r record;
  cmd text;
begin
  for r in select * from (values
    ('tasks',                 '(created_by = auth.uid() or public.task_visible(id))'),
    ('task_assignees',        'public.task_visible(task_id)'),
    ('task_checklist',        'public.task_visible(task_id)'),
    ('task_comments',         '(user_id = auth.uid() or public.task_visible(task_id))'),
    ('task_events',           '(user_id = auth.uid() or public.task_visible(task_id))'),
    ('task_labels',           'public.task_visible(task_id)'),
    ('posts',                 'public.post_visible(id)'),
    ('post_comments',         '(user_id = auth.uid() or public.post_visible(post_id))'),
    ('post_reviews',          'public.post_visible(post_id)'),
    ('deliveries',            'public.delivery_visible(id)'),
    ('client_events',         'public.delivery_visible(delivery_id)'),
    ('clients',               'public.client_visible(id)'),
    ('instagram_connections', 'public.sees_all()'),
    ('invites',               'public.sees_all()'),
    ('recording_slots',       '(public.sees_all() or filmmaker = auth.uid())')
  ) as v(tbl, expr)
  loop
    foreach cmd in array array['select','update','delete'] loop
      execute format('drop policy if exists cargo_%s on public.%I', cmd, r.tbl);
      if cmd = 'update' then
        execute format('create policy cargo_%s on public.%I as restrictive for update to authenticated using (%s) with check (%s)', cmd, r.tbl, r.expr, r.expr);
      else
        execute format('create policy cargo_%s on public.%I as restrictive for %s to authenticated using (%s)', cmd, r.tbl, cmd, r.expr);
      end if;
    end loop;
  end loop;
end $$;

-- Avisos: designer, editor e filmmaker só recebem o que é das demandas deles,
-- menções e (filmmaker) gravações. Avisos do cliente ficam para gestor e atendimento.
create or replace function public.notifications_filter()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v_cargo text;
begin
  if exists (select 1 from public.members where user_id = new.user_id and new.kind = any(notify_muted)) then
    return null;
  end if;
  select cargo into v_cargo from public.members where user_id = new.user_id and role <> 'owner';
  if v_cargo in ('designer','editor','filmmaker')
     and new.task_id is null
     and new.kind <> 'mention'
     and not (new.kind = 'recording' and v_cargo = 'filmmaker') then
    return null;
  end if;
  return new;
end $function$;
