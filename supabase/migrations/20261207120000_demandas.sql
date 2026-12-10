-- Demandas: kanban da equipe com colunas e marcadores por agência, responsáveis,
-- checklist, comentários, histórico e avisos. Tudo isolado por agência (RLS).

-- 1. Colunas do kanban. "role" marca as três colunas que as automações usam:
--    cliente (vai para aprovação), ajuste (cliente pediu alteração), concluido.
create table if not exists public.task_columns (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  color text not null default '#9b948b',
  position int not null default 0,
  role text check (role in ('cliente', 'ajuste', 'concluido')),
  created_at timestamptz not null default now(),
  unique (agency_id, role)
);
create index if not exists task_columns_agency_idx on public.task_columns(agency_id, position);

-- 2. Marcadores em grupos (Formato, Trabalho, Origem…). "exclusive": um marcador por grupo.
create table if not exists public.label_groups (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 30),
  position int not null default 0,
  exclusive boolean not null default false
);
create table if not exists public.labels (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  group_id uuid references public.label_groups(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 30),
  color text not null default '#9b948b',
  position int not null default 0
);
create index if not exists labels_agency_idx on public.labels(agency_id);

-- 3. Demandas
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  column_id uuid not null references public.task_columns(id) on delete restrict,
  client_id uuid references public.clients(id) on delete set null,
  post_id uuid references public.posts(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 200),
  description text,
  priority smallint not null default 1 check (priority between 0 and 3), -- 0 baixa · 1 normal · 2 alta · 3 urgente
  due_at timestamptz,
  due_has_time boolean not null default false, -- captação/reunião com horário
  position double precision not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists tasks_agency_col_idx on public.tasks(agency_id, column_id, position);
create index if not exists tasks_due_idx on public.tasks(agency_id, due_at);
create index if not exists tasks_client_idx on public.tasks(client_id);
create index if not exists tasks_post_idx on public.tasks(post_id);

create table if not exists public.task_assignees (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (task_id, user_id)
);
create index if not exists task_assignees_user_idx on public.task_assignees(user_id);

create table if not exists public.task_labels (
  task_id uuid not null references public.tasks(id) on delete cascade,
  label_id uuid not null references public.labels(id) on delete cascade,
  primary key (task_id, label_id)
);

create table if not exists public.task_checklist (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  text text not null check (length(trim(text)) between 1 and 300),
  done boolean not null default false,
  position int not null default 0
);
create index if not exists task_checklist_task_idx on public.task_checklist(task_id);

create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists task_comments_task_idx on public.task_comments(task_id, created_at);

-- histórico imutável (só o banco escreve, por gatilho)
create table if not exists public.task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid,
  kind text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists task_events_task_idx on public.task_events(task_id, created_at);

-- avisos para cada pessoa (sino do app; push e e-mail usam a mesma tabela depois)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  href text,
  task_id uuid references public.tasks(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);

-- 4. Funções de apoio
create or replace function public.owns_task(tid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.tasks t where t.id = tid and t.agency_id = public.my_agency()) $$;

create or replace function public.in_my_agency(uid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.members m where m.user_id = uid and m.agency_id = public.my_agency()) $$;

create or replace function public.my_column(cid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.task_columns c where c.id = cid and c.agency_id = public.my_agency()) $$;

create or replace function public.my_label(lid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.labels l where l.id = lid and l.agency_id = public.my_agency()) $$;

create or replace function public.my_label_group(gid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.label_groups g where g.id = gid and g.agency_id = public.my_agency()) $$;

create or replace function public.my_post(pid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.posts p where p.id = pid and public.owns_client(p.client_id)) $$;

revoke execute on function public.owns_task(uuid), public.in_my_agency(uuid), public.my_column(uuid), public.my_label(uuid), public.my_label_group(uuid), public.my_post(uuid) from public, anon;
grant execute on function public.owns_task(uuid), public.in_my_agency(uuid), public.my_column(uuid), public.my_label(uuid), public.my_label_group(uuid), public.my_post(uuid) to authenticated;

-- 5. Regras de acesso
alter table public.task_columns enable row level security;
alter table public.label_groups enable row level security;
alter table public.labels enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_labels enable row level security;
alter table public.task_checklist enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_events enable row level security;
alter table public.notifications enable row level security;

-- colunas: as três com papel não podem ser apagadas nem perder o papel
create policy agencia_le on public.task_columns for select to authenticated using (agency_id = public.my_agency());
create policy agencia_cria on public.task_columns for insert to authenticated with check (agency_id = public.my_agency() and role is null);
create policy agencia_edita on public.task_columns for update to authenticated using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());
create policy agencia_apaga on public.task_columns for delete to authenticated using (agency_id = public.my_agency() and role is null);
revoke update on public.task_columns from authenticated;
grant update (name, color, position) on public.task_columns to authenticated;

create policy agencia_tudo on public.label_groups for all to authenticated
  using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());
create policy agencia_tudo on public.labels for all to authenticated
  using (agency_id = public.my_agency())
  with check (agency_id = public.my_agency() and (group_id is null or public.my_label_group(group_id)));

create policy agencia_tudo on public.tasks for all to authenticated
  using (agency_id = public.my_agency())
  with check (agency_id = public.my_agency() and public.my_column(column_id)
    and (client_id is null or public.owns_client(client_id))
    and (post_id is null or public.my_post(post_id)));
revoke update on public.tasks from authenticated;
grant update (column_id, client_id, post_id, title, description, priority, due_at, due_has_time, position) on public.tasks to authenticated;

create policy agencia_tudo on public.task_assignees for all to authenticated
  using (public.owns_task(task_id)) with check (public.owns_task(task_id) and public.in_my_agency(user_id));
create policy agencia_tudo on public.task_labels for all to authenticated
  using (public.owns_task(task_id)) with check (public.owns_task(task_id) and public.my_label(label_id));
create policy agencia_tudo on public.task_checklist for all to authenticated
  using (public.owns_task(task_id)) with check (public.owns_task(task_id));

-- comentários: todos da agência leem; cada um escreve, edita e apaga os próprios
create policy agencia_le on public.task_comments for select to authenticated using (public.owns_task(task_id));
create policy autor_cria on public.task_comments for insert to authenticated with check (public.owns_task(task_id) and user_id = auth.uid());
create policy autor_edita on public.task_comments for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.owns_task(task_id));
create policy autor_apaga on public.task_comments for delete to authenticated using (user_id = auth.uid());

create policy agencia_le on public.task_events for select to authenticated using (public.owns_task(task_id));
revoke insert, update, delete on public.task_events from authenticated, anon;

create policy dono_le on public.notifications for select to authenticated using (user_id = auth.uid());
create policy dono_marca on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy dono_apaga on public.notifications for delete to authenticated using (user_id = auth.uid());
revoke insert on public.notifications from authenticated, anon;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

revoke all on public.task_columns, public.label_groups, public.labels, public.tasks, public.task_assignees, public.task_labels,
  public.task_checklist, public.task_comments, public.task_events, public.notifications from anon;

-- 6. Gatilhos: histórico, conclusão e avisos
create or replace function public.task_touch() returns trigger
language plpgsql security definer set search_path = public
as $$
declare old_name text; new_name text; new_role text;
begin
  if tg_op = 'INSERT' then
    select role into new_role from public.task_columns where id = new.column_id;
    new.completed_at := case when new_role = 'concluido' then now() else null end;
    return new;
  end if;
  new.updated_at := now();
  if new.column_id is distinct from old.column_id then
    select name into old_name from public.task_columns where id = old.column_id;
    select name, role into new_name, new_role from public.task_columns where id = new.column_id;
    new.completed_at := case when new_role = 'concluido' then now() else null end;
    insert into public.task_events(task_id, user_id, kind, detail) values (new.id, auth.uid(), 'move', old_name || ' → ' || new_name);
  end if;
  if new.due_at is distinct from old.due_at then
    insert into public.task_events(task_id, user_id, kind, detail) values (new.id, auth.uid(), 'due', to_char(new.due_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'));
  end if;
  return new;
end $$;
drop trigger if exists task_touch on public.tasks;
create trigger task_touch before insert or update on public.tasks for each row execute function public.task_touch();

create or replace function public.task_created() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.task_events(task_id, user_id, kind) values (new.id, auth.uid(), 'create');
  return new;
end $$;
drop trigger if exists task_created on public.tasks;
create trigger task_created after insert on public.tasks for each row execute function public.task_created();

-- atribuiu alguém: histórico + aviso para a pessoa (se não foi ela mesma)
create or replace function public.task_assigned() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks; who text;
begin
  select * into t from public.tasks where id = new.task_id;
  select coalesce(nullif(name, ''), split_part(email, '@', 1)) into who from public.members where user_id = new.user_id;
  insert into public.task_events(task_id, user_id, kind, detail) values (new.task_id, auth.uid(), 'assign', who);
  if new.user_id is distinct from auth.uid() then
    insert into public.notifications(user_id, kind, title, body, href, task_id)
    values (new.user_id, 'assign', 'Nova demanda para você', t.title, '/demandas?d=' || t.id, t.id);
  end if;
  return new;
end $$;
drop trigger if exists task_assigned on public.task_assignees;
create trigger task_assigned after insert on public.task_assignees for each row execute function public.task_assigned();

-- comentário: avisa os responsáveis (menos o autor)
create or replace function public.task_commented() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks; who text;
begin
  select * into t from public.tasks where id = new.task_id;
  select coalesce(nullif(name, ''), split_part(email, '@', 1)) into who from public.members where user_id = new.user_id;
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select a.user_id, 'comment', coalesce(who, 'Alguém') || ' comentou em ' || t.title, left(new.body, 140), '/demandas?d=' || t.id, t.id
  from public.task_assignees a where a.task_id = new.task_id and a.user_id is distinct from new.user_id;
  return new;
end $$;
drop trigger if exists task_commented on public.task_comments;
create trigger task_commented after insert on public.task_comments for each row execute function public.task_commented();

-- 7. Processo padrão para cada agência (existentes e novas)
create or replace function public.seed_task_defaults(aid int) returns void
language plpgsql security definer set search_path = public
as $$
declare g_fmt uuid; g_trab uuid; g_orig uuid;
begin
  if exists (select 1 from public.task_columns where agency_id = aid) then return; end if;
  insert into public.task_columns(agency_id, name, color, position, role) values
    (aid, 'A fazer', '#9b948b', 0, null),
    (aid, 'Produção', '#5b9cff', 1, null),
    (aid, 'Revisão interna', '#b48cff', 2, null),
    (aid, 'Com o cliente', '#ff7a00', 3, 'cliente'),
    (aid, 'Ajuste', '#ffb547', 4, 'ajuste'),
    (aid, 'Concluído', '#4cd49a', 5, 'concluido');
  insert into public.label_groups(agency_id, name, position, exclusive) values (aid, 'Formato', 0, true) returning id into g_fmt;
  insert into public.label_groups(agency_id, name, position, exclusive) values (aid, 'Trabalho', 1, false) returning id into g_trab;
  insert into public.label_groups(agency_id, name, position, exclusive) values (aid, 'Origem', 2, true) returning id into g_orig;
  insert into public.labels(agency_id, group_id, name, color, position) values
    (aid, g_fmt, 'Reels', '#ff5c8a', 0), (aid, g_fmt, 'Carrossel', '#5b9cff', 1), (aid, g_fmt, 'Estático', '#4cc9d4', 2), (aid, g_fmt, 'Stories', '#b48cff', 3),
    (aid, g_trab, 'Cronograma', '#ff7a00', 0), (aid, g_trab, 'Captação', '#ff5c4d', 1), (aid, g_trab, 'Edição', '#5b9cff', 2), (aid, g_trab, 'Arte', '#4cd49a', 3), (aid, g_trab, 'Copy', '#ffb547', 4), (aid, g_trab, 'Reunião', '#b48cff', 5),
    (aid, g_orig, 'Cronograma', '#9b948b', 0), (aid, g_orig, 'Avulsa', '#9b948b', 1), (aid, g_orig, 'Ajuste do cliente', '#ffb547', 2);
end $$;
revoke execute on function public.seed_task_defaults(int) from public, anon, authenticated;

select public.seed_task_defaults(id) from public.agency;

create or replace function public.agency_seed_tasks() returns trigger
language plpgsql security definer set search_path = public
as $$ begin perform public.seed_task_defaults(new.id); return new; end $$;
drop trigger if exists agency_seed_tasks on public.agency;
create trigger agency_seed_tasks after insert on public.agency for each row execute function public.agency_seed_tasks();

-- 8. Tempo real: kanban e sino atualizam sozinhos
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.tasks; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
  end if;
end $$;

-- 9. Funções de gatilho não ficam expostas pela API
revoke execute on function public.task_touch(), public.task_created(), public.task_assigned(), public.task_commented(), public.agency_seed_tasks() from public, anon, authenticated;

-- 10. Cores só no formato #rrggbb (vão direto para o estilo da tela)
alter table public.task_columns add constraint task_columns_color_hex check (color ~ '^#[0-9a-fA-F]{6}$');
alter table public.labels add constraint labels_color_hex check (color ~ '^#[0-9a-fA-F]{6}$');
