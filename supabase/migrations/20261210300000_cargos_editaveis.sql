-- Cargos criados pela agência (pedido do Jp em 10/dez) + bloqueio total por cargo.
-- Cada cargo define: telas do menu, alcance ("tudo" da agência ou só "meu": as demandas da pessoa),
-- se gerencia (marca, cargos, convites) e se recebe os avisos do cliente.
-- Dono da conta vê e gerencia tudo. Pessoa sem cargo vê tudo, mas não gerencia.

create table if not exists public.cargos (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  scope text not null default 'tudo' check (scope in ('tudo','meu')),
  pages text[] not null default '{/,/demandas,/calendario,/gravacoes,/relatorios,/equipe}',
  manage boolean not null default false,
  client_notices boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (agency_id, name)
);
alter table public.cargos enable row level security;

create or replace function public.seed_cargos(aid int) returns void
language sql security definer set search_path = public as $$
  insert into public.cargos (agency_id, name, scope, pages, manage, client_notices, position) values
    (aid, 'Gestor',      'tudo', '{/,/demandas,/calendario,/gravacoes,/relatorios,/equipe}', true,  true,  0),
    (aid, 'Atendimento', 'tudo', '{/,/demandas,/calendario,/gravacoes,/relatorios,/equipe}', false, true,  1),
    (aid, 'Designer',    'meu',  '{/demandas,/calendario,/equipe}',                          false, false, 2),
    (aid, 'Editor',      'meu',  '{/demandas,/calendario,/equipe}',                          false, false, 3),
    (aid, 'Filmmaker',   'meu',  '{/demandas,/calendario,/gravacoes,/equipe}',               false, false, 4)
  on conflict (agency_id, name) do nothing
$$;
revoke execute on function public.seed_cargos(int) from public, anon, authenticated;
select public.seed_cargos(id) from public.agency;

create or replace function public.agency_seed_cargos() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.seed_cargos(new.id); return new; end $$;
revoke execute on function public.agency_seed_cargos() from public, anon, authenticated;
drop trigger if exists agency_seed_cargos on public.agency;
create trigger agency_seed_cargos after insert on public.agency for each row execute function public.agency_seed_cargos();

-- members: troca o cargo fixo (texto) pelo cargo da agência. Quem estava "gestor" vira o cargo Gestor.
alter table public.members add column if not exists cargo_id uuid references public.cargos(id) on delete set null;
update public.members m set cargo_id = c.id from public.cargos c
 where c.agency_id = m.agency_id and c.name = 'Gestor' and m.cargo_id is null;
drop function if exists public.set_member_profile(uuid, text, text);
alter table public.members drop column if exists cargo;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m left join public.cargos c on c.id = m.cargo_id
                  where m.user_id = auth.uid() and (m.role = 'owner' or c.manage)) $$;

create or replace function public.sees_all() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m left join public.cargos c on c.id = m.cargo_id
                  where m.user_id = auth.uid() and (m.role = 'owner' or c.id is null or c.scope = 'tudo')) $$;

revoke execute on function public.is_manager(), public.sees_all() from public, anon;
grant execute on function public.is_manager(), public.sees_all() to authenticated;

create policy agencia_le on public.cargos for select to authenticated using (agency_id = public.my_agency());
create policy gestor_cria on public.cargos for insert to authenticated with check (agency_id = public.my_agency() and public.is_manager());
create policy gestor_edita on public.cargos for update to authenticated
  using (agency_id = public.my_agency() and public.is_manager()) with check (agency_id = public.my_agency() and public.is_manager());
create policy gestor_apaga on public.cargos for delete to authenticated using (agency_id = public.my_agency() and public.is_manager());

-- Nome: a própria pessoa ou o gestor. Cargo: só o gestor. O dono não tem cargo (vê tudo sempre).
create or replace function public.set_member_profile(p_user uuid, p_name text, p_cargo uuid, p_set_cargo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  select role into v_role from public.members where user_id = p_user and agency_id = public.my_agency();
  if v_role is null then raise exception 'Pessoa não encontrada na equipe'; end if;
  if p_user <> auth.uid() and not public.is_manager() then raise exception 'Só o gestor muda dados de outra pessoa'; end if;
  if p_set_cargo then
    if not public.is_manager() then raise exception 'Só o gestor muda cargos'; end if;
    if p_user = auth.uid() then raise exception 'Peça para outro gestor mudar o seu cargo'; end if;
    if p_cargo is not null and not exists (select 1 from public.cargos where id = p_cargo and agency_id = public.my_agency()) then
      raise exception 'Cargo não encontrado';
    end if;
  end if;
  update public.members
     set name = case when p_name is null then name else nullif(btrim(p_name), '') end,
         cargo_id = case when p_set_cargo then p_cargo else cargo_id end
   where user_id = p_user;
end $$;
revoke execute on function public.set_member_profile(uuid, text, uuid, boolean) from public, anon;
grant execute on function public.set_member_profile(uuid, text, uuid, boolean) to authenticated;

-- Convites: quem gerencia (não só o dono).
drop policy if exists dono_convida on public.invites;
drop policy if exists dono_desconvida on public.invites;
drop policy if exists dono_edita on public.invites;
create policy gestor_convida on public.invites for insert to authenticated with check (public.is_manager() and agency_id = public.my_agency());
create policy gestor_desconvida on public.invites for delete to authenticated using (public.is_manager() and agency_id = public.my_agency());
create policy gestor_edita on public.invites for update to authenticated
  using (public.is_manager() and agency_id = public.my_agency()) with check (public.is_manager() and agency_id = public.my_agency());

-- ---------- Bloqueio total para cargos com alcance "meu" ----------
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

revoke execute on function public.task_visible(uuid), public.post_visible(uuid), public.delivery_visible(uuid), public.client_visible(uuid) from public, anon;
grant execute on function public.task_visible(uuid), public.post_visible(uuid), public.delivery_visible(uuid), public.client_visible(uuid) to authenticated;

-- Regras restritivas para ler, editar e apagar (criar segue as regras de sempre).
do $$
declare r record; cmd text;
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

-- Avisos: cargo sem "avisos do cliente" só recebe o que é das demandas dele, menções
-- e, se tiver a tela Gravações, avisos de gravação.
create or replace function public.notifications_filter()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare c public.cargos;
begin
  if exists (select 1 from public.members where user_id = new.user_id and new.kind = any(notify_muted)) then
    return null;
  end if;
  select k.* into c from public.members m join public.cargos k on k.id = m.cargo_id
   where m.user_id = new.user_id and m.role <> 'owner';
  if c.id is not null and not c.client_notices
     and new.task_id is null and new.kind <> 'mention'
     and not (new.kind = 'recording' and '/gravacoes' = any(c.pages)) then
    return null;
  end if;
  return new;
end $function$;
