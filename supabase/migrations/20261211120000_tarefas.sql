-- Central de tarefas (Fase 2 do documento de arquitetura, seção 6)
-- Tarefas da agência, ligadas ou não a cliente/entrega/post, com participantes por papel,
-- subtarefas, checklist, dependências, categorias e tipos configuráveis e histórico.
-- Tudo isolado por agência (RLS com public.my_agency()).

-- 0. Apoio: a pessoa é da mesma agência de quem está logado?
create or replace function public.is_agency_member(uid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.members m where m.user_id = uid and m.agency_id = public.my_agency()) $$;
revoke execute on function public.is_agency_member(uuid) from public, anon;
grant execute on function public.is_agency_member(uuid) to authenticated;

-- 1. Categorias (área de atuação) e tipos de material, por agência
create table if not exists public.task_categories (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  color text not null default '#9b948b',
  position int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists task_categories_name_uq on public.task_categories(agency_id, lower(name));

create table if not exists public.task_types (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  category_id uuid references public.task_categories(id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists task_types_name_uq on public.task_types(agency_id, category_id, lower(name));

alter table public.task_categories enable row level security;
alter table public.task_types enable row level security;
create policy agencia_tudo on public.task_categories for all to authenticated
  using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());
create policy agencia_tudo on public.task_types for all to authenticated
  using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());

-- categorias e tipos iniciais sugeridos no documento
create or replace function public.seed_task_catalog(aid int) returns void
language plpgsql security definer set search_path = public
as $$
declare cid uuid; cat record; t text;
begin
  if exists (select 1 from public.task_categories where agency_id = aid) then return; end if;
  for cat in select * from (values
    (1, 'Audiovisual', '#ff7a00', array['Reels','Stories','TikTok','Shorts','Captação','Edição','Motion design']),
    (2, 'Design', '#7c5cff', array['Post estático','Carrossel','Capa','Identidade visual','Peça gráfica']),
    (3, 'Texto', '#2bb3a3', array['Copy','Legenda','Roteiro','Artigo','Revisão']),
    (4, 'Estratégia', '#3b82f6', array['Planejamento','Pesquisa','Briefing','Análise','Calendário editorial']),
    (5, 'Tráfego pago', '#e5484d', array[]::text[]),
    (6, 'Gestão de redes sociais', '#d946ef', array[]::text[]),
    (7, 'Web', '#14b8a6', array[]::text[]),
    (8, 'Outros', '#9b948b', array[]::text[])
  ) as v(pos, name, color, types) loop
    insert into public.task_categories(agency_id, name, color, position) values (aid, cat.name, cat.color, cat.pos) returning id into cid;
    foreach t in array cat.types loop
      insert into public.task_types(agency_id, category_id, name) values (aid, cid, t);
    end loop;
  end loop;
end $$;
revoke execute on function public.seed_task_catalog(int) from public, anon, authenticated;

select public.seed_task_catalog(id) from public.agency;

create or replace function public.agency_seed_tasks() returns trigger
language plpgsql security definer set search_path = public
as $$ begin perform public.seed_task_catalog(new.id); return new; end $$;
drop trigger if exists agency_seed_tasks on public.agency;
create trigger agency_seed_tasks after insert on public.agency for each row execute function public.agency_seed_tasks();

-- 2. Tarefas
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  delivery_id uuid references public.deliveries(id) on delete set null,
  post_id uuid references public.posts(id) on delete set null,
  parent_id uuid references public.tasks(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  category_id uuid references public.task_categories(id) on delete set null,
  type_id uuid references public.task_types(id) on delete set null,
  due_at timestamptz,
  priority text not null default 'media' check (priority in ('baixa','media','alta','urgente')),
  status text not null default 'a_fazer' check (status in ('a_fazer','em_andamento','em_revisao','concluida','cancelada')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (parent_id is null or parent_id <> id)
);
create index if not exists tasks_agency_idx on public.tasks(agency_id, status, due_at);
create index if not exists tasks_client_idx on public.tasks(client_id);
create index if not exists tasks_parent_idx on public.tasks(parent_id);
create index if not exists tasks_post_idx on public.tasks(post_id);

-- Participantes: muitos-para-muitos com papel. No máximo um responsável principal.
create table if not exists public.task_members (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('responsavel','colaborador','observador')),
  added_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create unique index if not exists task_members_one_owner on public.task_members(task_id) where role = 'responsavel';
create index if not exists task_members_user_idx on public.task_members(user_id, role);

create table if not exists public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  text text not null check (length(trim(text)) > 0),
  done boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists task_checklist_task_idx on public.task_checklist_items(task_id, position);

create table if not exists public.task_dependencies (
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on uuid not null references public.tasks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on),
  check (task_id <> depends_on)
);

-- Histórico (só o banco escreve, pelos gatilhos abaixo)
create table if not exists public.task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  actor uuid default auth.uid(),
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists task_events_task_idx on public.task_events(task_id, created_at);

-- 3. Regras de acesso
create or replace function public.owns_task(tid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.tasks t where t.id = tid and t.agency_id = public.my_agency()) $$;
revoke execute on function public.owns_task(uuid) from public, anon;
grant execute on function public.owns_task(uuid) to authenticated;

alter table public.tasks enable row level security;
alter table public.task_members enable row level security;
alter table public.task_checklist_items enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.task_events enable row level security;

-- vínculos (cliente, entrega, post, tarefa-mãe, categoria, tipo) precisam ser da mesma agência
create policy agencia_tudo on public.tasks for all to authenticated
  using (agency_id = public.my_agency())
  with check (
    agency_id = public.my_agency()
    and (client_id is null or public.owns_client(client_id))
    and (delivery_id is null or exists (select 1 from public.deliveries d where d.id = delivery_id and public.owns_client(d.client_id)))
    and (post_id is null or exists (select 1 from public.posts p where p.id = post_id and public.owns_client(p.client_id)))
    and (parent_id is null or public.owns_task(parent_id))
    and (category_id is null or exists (select 1 from public.task_categories c where c.id = category_id and c.agency_id = public.my_agency()))
    and (type_id is null or exists (select 1 from public.task_types y where y.id = type_id and y.agency_id = public.my_agency()))
  );

create policy agencia_tudo on public.task_members for all to authenticated
  using (public.owns_task(task_id))
  with check (public.owns_task(task_id) and public.is_agency_member(user_id));

create policy agencia_tudo on public.task_checklist_items for all to authenticated
  using (public.owns_task(task_id)) with check (public.owns_task(task_id));

create policy agencia_tudo on public.task_dependencies for all to authenticated
  using (public.owns_task(task_id)) with check (public.owns_task(task_id) and public.owns_task(depends_on));

create policy agencia_le on public.task_events for select to authenticated using (public.owns_task(task_id));

-- 4. Regras de negócio no banco
-- updated_at / completed_at e bloqueio por dependência
create or replace function public.tasks_before() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.updated_at := now();
  if new.status = 'concluida' and (tg_op = 'INSERT' or old.status <> 'concluida') then
    if exists (select 1 from public.task_dependencies dep join public.tasks t on t.id = dep.depends_on
               where dep.task_id = new.id and t.status not in ('concluida','cancelada')) then
      raise exception 'Esta tarefa depende de outra que ainda não foi concluída.' using errcode = 'P0001';
    end if;
    new.completed_at := now();
  elsif new.status <> 'concluida' then
    new.completed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_before on public.tasks;
create trigger tasks_before before insert or update on public.tasks for each row execute function public.tasks_before();

-- dependência sem ciclo (A depende de B que depende de A)
create or replace function public.task_dependencies_no_cycle() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if exists (
    with recursive chain(id) as (
      select new.depends_on
      union
      select d.depends_on from public.task_dependencies d join chain c on d.task_id = c.id
    ) select 1 from chain where id = new.task_id
  ) then
    raise exception 'Essa dependência criaria um ciclo entre tarefas.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists task_dependencies_no_cycle on public.task_dependencies;
create trigger task_dependencies_no_cycle before insert or update on public.task_dependencies for each row execute function public.task_dependencies_no_cycle();

-- histórico automático
create or replace function public.tasks_log() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_events(task_id, kind, detail) values (new.id, 'created', jsonb_build_object('title', new.title));
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.task_events(task_id, kind, detail) values (new.id, 'status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.due_at is distinct from old.due_at then
    insert into public.task_events(task_id, kind, detail) values (new.id, 'due', jsonb_build_object('from', old.due_at, 'to', new.due_at));
  end if;
  if new.priority is distinct from old.priority then
    insert into public.task_events(task_id, kind, detail) values (new.id, 'priority', jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.title is distinct from old.title then
    insert into public.task_events(task_id, kind, detail) values (new.id, 'title', jsonb_build_object('from', old.title, 'to', new.title));
  end if;
  return new;
end $$;
drop trigger if exists tasks_log on public.tasks;
create trigger tasks_log after insert or update on public.tasks for each row execute function public.tasks_log();

create or replace function public.task_members_log() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- tarefa sendo apagada inteira: não registra
    if not exists (select 1 from public.tasks where id = old.task_id) then return old; end if;
    insert into public.task_events(task_id, kind, detail) values (old.task_id, 'member_removed', jsonb_build_object('user_id', old.user_id, 'role', old.role));
    return old;
  end if;
  if tg_op = 'UPDATE' and new.role = old.role then return new; end if;
  insert into public.task_events(task_id, kind, detail) values (new.task_id, 'member', jsonb_build_object('user_id', new.user_id, 'role', new.role));
  return new;
end $$;
drop trigger if exists task_members_log on public.task_members;
create trigger task_members_log after insert or update or delete on public.task_members for each row execute function public.task_members_log();

revoke execute on function public.tasks_before(), public.task_dependencies_no_cycle(), public.tasks_log(),
  public.task_members_log(), public.agency_seed_tasks() from public, anon, authenticated;
