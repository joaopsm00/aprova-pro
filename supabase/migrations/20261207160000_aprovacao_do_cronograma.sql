-- Aprovação do cronograma: o cliente aprova o planejamento (tema, formato, data, legenda/roteiro)
-- antes da produção. Só depois disso nascem os cards de produção dos posts.
--
-- deliveries.plan_status: rascunho → enviado → aprovado (ou "dispensado" para quem não usa)
-- posts.plan_approval: pendente | aprovado | ajuste — só o cliente muda (pelo link);
-- a equipe só pode devolver "ajuste" para "pendente" depois de corrigir (reenviar).

alter table public.clients add column if not exists plan_approval boolean not null default true;

alter table public.deliveries
  add column if not exists plan_status text not null default 'rascunho',
  add column if not exists plan_sent_at timestamptz,
  add column if not exists plan_approved_at timestamptz,
  add column if not exists plan_approved_by text;
do $$ begin
  alter table public.deliveries add constraint deliveries_plan_status_check check (plan_status in ('rascunho', 'enviado', 'aprovado', 'dispensado'));
exception when duplicate_object then null; end $$;
-- entregas que já existem seguem como antes
update public.deliveries set plan_status = 'dispensado' where plan_sent_at is null and plan_status = 'rascunho';

alter table public.posts
  add column if not exists plan_approval text not null default 'pendente',
  add column if not exists plan_note text,
  add column if not exists plan_at timestamptz;
do $$ begin
  alter table public.posts add constraint posts_plan_approval_check check (plan_approval in ('pendente', 'aprovado', 'ajuste'));
exception when duplicate_object then null; end $$;

-- card do cronograma fica ligado à entrega
alter table public.tasks add column if not exists delivery_id uuid references public.deliveries(id) on delete cascade;
create unique index if not exists tasks_delivery_plan_unique on public.tasks(delivery_id) where delivery_id is not null;
drop policy if exists agencia_tudo on public.tasks;
create or replace function public.my_delivery(did uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.deliveries d where d.id = did and public.owns_client(d.client_id)) $$;
revoke execute on function public.my_delivery(uuid) from public, anon;
grant execute on function public.my_delivery(uuid) to authenticated;
create policy agencia_tudo on public.tasks for all to authenticated
  using (agency_id = public.my_agency())
  with check (agency_id = public.my_agency() and public.my_column(column_id)
    and (client_id is null or public.owns_client(client_id))
    and (post_id is null or public.my_post(post_id))
    and (delivery_id is null or public.my_delivery(delivery_id)));

-- só o cliente aprova: pelo app, a equipe só devolve um ajuste para pendente
create or replace function public.posts_guard_plan() returns trigger
language plpgsql as $$
begin
  if new.plan_approval is distinct from old.plan_approval and current_user = 'authenticated'
     and not (old.plan_approval = 'ajuste' and new.plan_approval = 'pendente') then
    raise exception 'A aprovação do cronograma é do cliente.';
  end if;
  if current_user = 'authenticated' then
    new.plan_note := case when new.plan_approval = 'pendente' then null else old.plan_note end;
    new.plan_at := old.plan_at;
  end if;
  return new;
end $$;
drop trigger if exists posts_guard_plan on public.posts;
create trigger posts_guard_plan before update on public.posts for each row execute function public.posts_guard_plan();

-- entrega nova: cliente que não aprova cronograma já nasce "dispensado"; quem aprova ganha o card do cronograma
create or replace function public.deliveries_plan_default() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not coalesce((select plan_approval from public.clients where id = new.client_id), true) then
    new.plan_status := 'dispensado';
  end if;
  return new;
end $$;
drop trigger if exists deliveries_plan_default on public.deliveries;
create trigger deliveries_plan_default before insert on public.deliveries for each row execute function public.deliveries_plan_default();

create or replace function public.delivery_plan_card() returns trigger
language plpgsql security definer set search_path = public
as $$
declare aid int; col uuid; tid uuid;
begin
  if new.plan_status <> 'rascunho' then return new; end if;
  select agency_id into aid from public.clients where id = new.client_id;
  col := public.column_for(aid, null);
  if col is null then return new; end if;
  insert into public.tasks(agency_id, column_id, client_id, delivery_id, title, position, created_by)
  values (aid, col, new.client_id, new.id, left('Cronograma · ' || new.title, 200),
    coalesce((select min(position) from public.tasks where column_id = col), 1000) - 1000, new.created_by)
  returning id into tid;
  insert into public.task_labels(task_id, label_id)
  select tid, l.id from public.labels l join public.label_groups g on g.id = l.group_id
  where l.agency_id = aid and lower(g.name) = 'trabalho' and lower(l.name) = 'cronograma'
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists delivery_plan_card on public.deliveries;
create trigger delivery_plan_card after insert on public.deliveries for each row execute function public.delivery_plan_card();

-- card do post só nasce com o cronograma aprovado (ou dispensado)
create or replace function public.post_create_task(p public.posts) returns uuid
language plpgsql security definer set search_path = public
as $$
declare aid int; col uuid; tid uuid; ps text;
begin
  if exists (select 1 from public.tasks where post_id = p.id) then return null; end if;
  select plan_status into ps from public.deliveries where id = p.delivery_id;
  if ps in ('rascunho', 'enviado') then return null; end if;
  select agency_id into aid from public.clients where id = p.client_id;
  col := public.post_task_column(p);
  if aid is null or col is null then return null; end if;
  insert into public.tasks(agency_id, column_id, client_id, post_id, title, due_at, position, created_by)
  values (aid, col, p.client_id, p.id, public.post_task_title(p), public.post_task_due(p),
    coalesce((select max(position) from public.tasks where column_id = col), 0) + 1000, null)
  returning id into tid;
  insert into public.task_labels(task_id, label_id)
  select tid, l.id from public.labels l join public.label_groups g on g.id = l.group_id
  where l.agency_id = aid and (
    (lower(g.name) = 'formato' and lower(l.name) = lower(public.kind_label(p.kind)))
    or (lower(g.name) = 'origem' and lower(l.name) = 'cronograma'))
  on conflict do nothing;
  return tid;
end $$;

-- move o card do cronograma para a coluna de um papel (ou volta para a última coluna livre)
create or replace function public.move_plan_card(did uuid, r text) returns void
language plpgsql security definer set search_path = public
as $$
declare aid int; col uuid;
begin
  select c.agency_id into aid from public.deliveries d join public.clients c on c.id = d.client_id where d.id = did;
  col := case when r = 'livre' then (select id from public.task_columns where agency_id = aid and role is null order by position desc limit 1)
              else public.column_for(aid, r) end;
  if col is not null then update public.tasks set column_id = col where delivery_id = did and column_id <> col; end if;
end $$;

-- mudança no estado do cronograma da entrega
create or replace function public.deliveries_plan_sync() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.plan_status is not distinct from old.plan_status then return new; end if;
  if new.plan_status = 'enviado' then
    perform public.move_plan_card(new.id, 'cliente');
  elsif new.plan_status = 'aprovado' then
    perform public.move_plan_card(new.id, 'concluido');
  elsif new.plan_status = 'rascunho' then
    perform public.move_plan_card(new.id, 'livre');
  end if;
  if new.plan_status in ('aprovado', 'dispensado') then
    perform public.post_create_task(p) from public.posts p where p.delivery_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists deliveries_plan_sync on public.deliveries;
create trigger deliveries_plan_sync after update of plan_status on public.deliveries for each row execute function public.deliveries_plan_sync();

-- ajuste no cronograma: card do cronograma vai para "Ajuste", leva a observação e avisa
create or replace function public.posts_plan_sync() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks;
begin
  if new.plan_approval is not distinct from old.plan_approval then return new; end if;
  select * into t from public.tasks where delivery_id = new.delivery_id;
  if not found then return new; end if;
  if new.plan_approval = 'ajuste' then
    perform public.move_plan_card(new.delivery_id, 'ajuste');
    insert into public.task_comments(task_id, user_id, body)
    values (t.id, null, 'Ajuste no cronograma · ' || public.post_task_title(new) || ': ' || coalesce(nullif(trim(new.plan_note), ''), '(sem observação)'));
    insert into public.notifications(user_id, kind, title, body, href, task_id)
    select u, 'plan_adjust', 'Ajuste no cronograma: ' || public.post_task_title(new), left(coalesce(new.plan_note, ''), 140), '/entregas/' || new.delivery_id, t.id
    from (
      select a.user_id as u from public.task_assignees a where a.task_id = t.id
      union
      select d.created_by from public.deliveries d
      where d.id = new.delivery_id and d.created_by is not null
        and not exists (select 1 from public.task_assignees a where a.task_id = t.id)
    ) x where u is not null;
  elsif old.plan_approval = 'ajuste' and not exists (select 1 from public.posts where delivery_id = new.delivery_id and plan_approval = 'ajuste') then
    -- todos os ajustes corrigidos e reenviados: volta para o cliente
    if (select plan_status from public.deliveries where id = new.delivery_id) = 'enviado' then
      perform public.move_plan_card(new.delivery_id, 'cliente');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists posts_plan_sync on public.posts;
create trigger posts_plan_sync after update of plan_approval on public.posts for each row execute function public.posts_plan_sync();

-- ——— Link do cliente ———
-- No modo cronograma (entrega ainda em rascunho) o cliente vê só o texto: nada de arquivo.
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

create or replace function public.review_plan(token text, post uuid, decision text, note text default null, who text default null) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare d public.deliveries; p public.posts; prev text;
begin
  if decision not in ('aprovado', 'ajuste', 'pendente') then raise exception 'decisão inválida'; end if;
  if decision = 'ajuste' and coalesce(trim(note), '') = '' then raise exception 'escreva o que ajustar'; end if;
  select * into d from public.deliveries where public_token = token and plan_status in ('enviado', 'aprovado');
  if not found then raise exception 'cronograma não encontrado'; end if;
  select plan_approval into prev from public.posts where id = post and delivery_id = d.id;
  if not found then raise exception 'post não encontrado'; end if;
  update public.posts set plan_approval = decision,
    plan_note = case when decision = 'ajuste' then left(note, 2000) else null end, plan_at = now()
  where id = post and delivery_id = d.id returning * into p;
  if decision <> 'pendente' or prev <> 'pendente' then
    insert into public.client_events(delivery_id, client_id, kind, name, detail)
    values (d.id, d.client_id, case decision when 'ajuste' then 'plan_adjust' when 'aprovado' then 'plan_approve' else 'plan_undo' end,
      nullif(left(trim(who), 80), ''),
      upper(p.kind) || ' ' || p.number || case when decision = 'ajuste' then ': ' || left(note, 200) else '' end);
  end if;
  if not exists (select 1 from public.posts where delivery_id = d.id and plan_approval <> 'aprovado') then
    update public.deliveries set plan_status = 'aprovado', plan_approved_at = now(), plan_approved_by = left(trim(who), 120) where id = d.id;
  elsif d.plan_status = 'aprovado' then
    update public.deliveries set plan_status = 'enviado', plan_approved_at = null where id = d.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.approve_plan(token text, who text default null) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare d public.deliveries; n int;
begin
  select * into d from public.deliveries where public_token = token and plan_status = 'enviado';
  if not found then raise exception 'cronograma não encontrado'; end if;
  update public.posts set plan_approval = 'aprovado', plan_note = null, plan_at = now()
  where delivery_id = d.id and plan_approval = 'pendente';
  get diagnostics n = row_count;
  insert into public.client_events(delivery_id, client_id, kind, name, detail)
  values (d.id, d.client_id, 'plan_approve_all', nullif(left(trim(who), 80), ''), n || ' itens do cronograma aprovados');
  if not exists (select 1 from public.posts where delivery_id = d.id and plan_approval = 'ajuste') then
    update public.deliveries set plan_status = 'aprovado', plan_approved_at = now(), plan_approved_by = left(trim(who), 120) where id = d.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- entrega final continua exigindo cronograma resolvido? Não: a equipe decide quando enviar a final.

revoke execute on function public.posts_guard_plan(), public.deliveries_plan_default(), public.delivery_plan_card(),
  public.deliveries_plan_sync(), public.posts_plan_sync(), public.move_plan_card(uuid, text) from public, anon, authenticated;
grant execute on function public.review_plan(text, uuid, text, text, text), public.approve_plan(text, text) to anon, authenticated;

-- ——— Etapas de produção como colunas ———
-- Cada coluna pode ser o ponto de partida de formatos (ex.: Gravação ← reels; Design ← carrossel, estático).
alter table public.task_columns add column if not exists start_kinds text[] not null default '{}';
grant update (start_kinds) on public.task_columns to authenticated;

-- quadro padrão ganha Gravação, Edição e Design no lugar de "Produção" (só se ninguém mexeu nas colunas)
do $$
declare a record; prod uuid;
begin
  for a in select id from public.agency loop
    select id into prod from public.task_columns where agency_id = a.id and name = 'Produção' and role is null;
    if prod is not null and (select count(*) from public.task_columns where agency_id = a.id) = 6 then
      update public.task_columns set position = position + 2 where agency_id = a.id and position >= 2;
      update public.task_columns set name = 'Gravação', color = '#ff5c4d', start_kinds = '{reels}' where id = prod;
      insert into public.task_columns(agency_id, name, color, position, start_kinds) values
        (a.id, 'Edição', '#5b9cff', 2, '{}'), (a.id, 'Design', '#4cd49a', 3, '{carrossel,estatico}');
    end if;
  end loop;
end $$;

create or replace function public.seed_task_defaults(aid int) returns void
language plpgsql security definer set search_path = public
as $$
declare g_fmt uuid; g_trab uuid; g_orig uuid;
begin
  if exists (select 1 from public.task_columns where agency_id = aid) then return; end if;
  insert into public.task_columns(agency_id, name, color, position, role, start_kinds) values
    (aid, 'A fazer', '#9b948b', 0, null, '{}'),
    (aid, 'Gravação', '#ff5c4d', 1, null, '{reels}'),
    (aid, 'Edição', '#5b9cff', 2, null, '{}'),
    (aid, 'Design', '#4cd49a', 3, null, '{carrossel,estatico}'),
    (aid, 'Revisão interna', '#b48cff', 4, null, '{}'),
    (aid, 'Com o cliente', '#ff7a00', 5, 'cliente', '{}'),
    (aid, 'Ajuste', '#ffb547', 6, 'ajuste', '{}'),
    (aid, 'Concluído', '#4cd49a', 7, 'concluido', '{}');
  insert into public.label_groups(agency_id, name, position, exclusive) values (aid, 'Formato', 0, true) returning id into g_fmt;
  insert into public.label_groups(agency_id, name, position, exclusive) values (aid, 'Trabalho', 1, false) returning id into g_trab;
  insert into public.label_groups(agency_id, name, position, exclusive) values (aid, 'Origem', 2, true) returning id into g_orig;
  insert into public.labels(agency_id, group_id, name, color, position) values
    (aid, g_fmt, 'Reels', '#ff5c8a', 0), (aid, g_fmt, 'Carrossel', '#5b9cff', 1), (aid, g_fmt, 'Estático', '#4cc9d4', 2), (aid, g_fmt, 'Stories', '#b48cff', 3),
    (aid, g_trab, 'Cronograma', '#ff7a00', 0), (aid, g_trab, 'Captação', '#ff5c4d', 1), (aid, g_trab, 'Edição', '#5b9cff', 2), (aid, g_trab, 'Arte', '#4cd49a', 3), (aid, g_trab, 'Copy', '#ffb547', 4), (aid, g_trab, 'Reunião', '#b48cff', 5),
    (aid, g_orig, 'Cronograma', '#9b948b', 0), (aid, g_orig, 'Avulsa', '#9b948b', 1), (aid, g_orig, 'Ajuste do cliente', '#ffb547', 2);
end $$;
revoke execute on function public.seed_task_defaults(int) from public, anon, authenticated;

-- coluna certa para o post: estado da aprovação manda; senão, a coluna onde o formato começa
create or replace function public.post_task_column(p public.posts) returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare aid int; st text; col uuid;
begin
  select c.agency_id into aid from public.clients c where c.id = p.client_id;
  select status into st from public.deliveries where id = p.delivery_id;
  if p.approval = 'aprovado' then return public.column_for(aid, 'concluido'); end if;
  if p.approval = 'ajuste' then return public.column_for(aid, 'ajuste'); end if;
  if st in ('enviado', 'aprovado') then return public.column_for(aid, 'cliente'); end if;
  select id into col from public.task_columns where agency_id = aid and role is null and p.kind = any(start_kinds) order by position limit 1;
  return coalesce(col, public.column_for(aid, null));
end $$;
revoke execute on function public.post_task_column(public.posts) from public, anon, authenticated;
