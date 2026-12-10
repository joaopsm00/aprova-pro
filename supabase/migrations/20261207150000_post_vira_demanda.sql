-- Um fluxo só: cada post é um card no quadro.
-- Post criado (cronograma, Drive ou à mão) → card em "A fazer".
-- Entrega enviada → cards vão para "Com o cliente".
-- Cliente pede ajuste → card vai para "Ajuste" com a observação e avisa a equipe.
-- Cliente aprova → "Concluído". Desfez → volta para "Com o cliente".
-- A aprovação continua sendo do post (só o cliente muda); o card só acompanha.

create unique index if not exists tasks_post_unique on public.tasks(post_id) where post_id is not null;

create or replace function public.kind_label(k text) returns text
language sql immutable as $$ select case k when 'reels' then 'Reels' when 'carrossel' then 'Carrossel' when 'estatico' then 'Estático' else initcap(k) end $$;

-- coluna da agência por papel; sem papel = primeira coluna ("A fazer")
create or replace function public.column_for(aid int, r text) returns uuid
language sql stable security definer set search_path = public
as $$
  select id from public.task_columns where agency_id = aid
    and (case when r is null then role is null else role = r end)
  order by position limit 1
$$;

create or replace function public.post_task_title(p public.posts) returns text
language sql immutable as $$
  select left(public.kind_label(p.kind) || ' ' || p.number || coalesce(' · ' || nullif(trim(p.title), ''), ''), 200)
$$;

-- prazo interno: 2 dias antes da publicação, ao meio-dia
create or replace function public.post_task_due(p public.posts) returns timestamptz
language sql immutable as $$
  select case when p.scheduled_at is null then null
    else (((p.scheduled_at at time zone 'America/Sao_Paulo')::date - 2)::timestamp + time '12:00') at time zone 'America/Sao_Paulo' end
$$;

-- coluna certa para o estado atual do post
create or replace function public.post_task_column(p public.posts) returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare aid int; st text;
begin
  select c.agency_id into aid from public.clients c where c.id = p.client_id;
  select status into st from public.deliveries where id = p.delivery_id;
  if p.approval = 'aprovado' then return public.column_for(aid, 'concluido'); end if;
  if p.approval = 'ajuste' then return public.column_for(aid, 'ajuste'); end if;
  if st in ('enviado', 'aprovado') then return public.column_for(aid, 'cliente'); end if;
  return public.column_for(aid, null);
end $$;

create or replace function public.post_create_task(p public.posts) returns uuid
language plpgsql security definer set search_path = public
as $$
declare aid int; col uuid; tid uuid; lb uuid;
begin
  if exists (select 1 from public.tasks where post_id = p.id) then return null; end if;
  select agency_id into aid from public.clients where id = p.client_id;
  col := public.post_task_column(p);
  if aid is null or col is null then return null; end if;
  insert into public.tasks(agency_id, column_id, client_id, post_id, title, due_at, position, created_by)
  values (aid, col, p.client_id, p.id, public.post_task_title(p), public.post_task_due(p),
    coalesce((select max(position) from public.tasks where column_id = col), 0) + 1000, null)
  returning id into tid;
  -- marcadores: Formato pelo tipo do post, Origem "Cronograma"
  insert into public.task_labels(task_id, label_id)
  select tid, l.id from public.labels l join public.label_groups g on g.id = l.group_id
  where l.agency_id = aid and (
    (lower(g.name) = 'formato' and lower(l.name) = lower(public.kind_label(p.kind)))
    or (lower(g.name) = 'origem' and lower(l.name) = 'cronograma'))
  on conflict do nothing;
  return tid;
end $$;

-- post novo → card
create or replace function public.posts_sync_task() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks; col uuid; r text; who text;
begin
  if tg_op = 'INSERT' then
    perform public.post_create_task(new);
    return new;
  end if;

  select * into t from public.tasks where post_id = new.id;
  if not found then return new; end if;

  -- título e prazo acompanham o post
  if public.post_task_title(new) is distinct from public.post_task_title(old) then
    update public.tasks set title = public.post_task_title(new) where id = t.id;
  end if;
  if new.scheduled_at is distinct from old.scheduled_at then
    update public.tasks set due_at = public.post_task_due(new), due_has_time = false where id = t.id;
  end if;

  -- resposta do cliente move o card
  if new.approval is distinct from old.approval then
    col := public.post_task_column(new);
    if col is not null and col <> t.column_id then
      update public.tasks set column_id = col,
        position = coalesce((select min(position) from public.tasks where column_id = col), 1000) - 1000
      where id = t.id;
    end if;
    if new.approval = 'ajuste' then
      insert into public.task_comments(task_id, user_id, body)
      values (t.id, null, 'Pedido de ajuste do cliente: ' || coalesce(nullif(trim(new.approval_note), ''), '(sem observação)'));
      -- avisa quem está no card; sem ninguém, quem criou a entrega
      insert into public.notifications(user_id, kind, title, body, href, task_id)
      select u, 'client_adjust', 'Cliente pediu ajuste: ' || t.title, left(coalesce(new.approval_note, ''), 140), '/demandas?d=' || t.id, t.id
      from (
        select a.user_id as u from public.task_assignees a where a.task_id = t.id
        union
        select d.created_by from public.deliveries d
        where d.id = new.delivery_id and d.created_by is not null
          and not exists (select 1 from public.task_assignees a where a.task_id = t.id)
      ) x where u is not null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists posts_sync_task on public.posts;
create trigger posts_sync_task after insert or update on public.posts for each row execute function public.posts_sync_task();

-- post apagado → card some junto
create or replace function public.posts_delete_task() returns trigger
language plpgsql security definer set search_path = public
as $$ begin delete from public.tasks where post_id = old.id; return old; end $$;
drop trigger if exists posts_delete_task on public.posts;
create trigger posts_delete_task before delete on public.posts for each row execute function public.posts_delete_task();

-- entrega enviada (ou voltou a rascunho) → cards pendentes acompanham
create or replace function public.deliveries_sync_tasks() returns trigger
language plpgsql security definer set search_path = public
as $$
declare aid int; target uuid;
begin
  if new.status is not distinct from old.status then return new; end if;
  select agency_id into aid from public.clients where id = new.client_id;
  if new.status in ('enviado', 'aprovado') and old.status = 'rascunho' then
    target := public.column_for(aid, 'cliente');
    update public.tasks t set column_id = target
    from public.posts p, public.task_columns c
    where t.post_id = p.id and p.delivery_id = new.id and p.approval = 'pendente'
      and c.id = t.column_id and c.role is null;
  elsif new.status = 'rascunho' then
    -- voltou a rascunho: sai de "Com o cliente" para a última coluna antes dela
    target := (select id from public.task_columns where agency_id = aid and role is null order by position desc limit 1);
    update public.tasks t set column_id = target
    from public.posts p, public.task_columns c
    where t.post_id = p.id and p.delivery_id = new.id and c.id = t.column_id and c.role = 'cliente';
  end if;
  return new;
end $$;
drop trigger if exists deliveries_sync_tasks on public.deliveries;
create trigger deliveries_sync_tasks after update of status on public.deliveries for each row execute function public.deliveries_sync_tasks();

revoke execute on function public.posts_sync_task(), public.posts_delete_task(), public.deliveries_sync_tasks(),
  public.post_create_task(public.posts), public.post_task_column(public.posts), public.column_for(int, text) from public, anon, authenticated;

-- posts que já existem ganham o card no estado em que estão (fora os já publicados há mais de uma semana)
select public.post_create_task(p) from public.posts p
where p.published_at is null or p.published_at > now() - interval '7 days';

-- comentário automático do cliente já gera o aviso próprio ("Cliente pediu ajuste"): não duplica
create or replace function public.task_commented() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks; who text;
begin
  if new.user_id is null then return new; end if;
  select * into t from public.tasks where id = new.task_id;
  select coalesce(nullif(name, ''), split_part(email, '@', 1)) into who from public.members where user_id = new.user_id;
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select a.user_id, 'comment', coalesce(who, 'Alguém') || ' comentou em ' || t.title, left(new.body, 140), '/demandas?d=' || t.id, t.id
  from public.task_assignees a where a.task_id = new.task_id and a.user_id is distinct from new.user_id;
  return new;
end $$;
revoke execute on function public.task_commented() from public, anon, authenticated;
