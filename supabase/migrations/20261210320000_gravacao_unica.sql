-- Gravação única por entrega: um card "Gravação · <mês>" com um item de checklist por reels.
-- O reels só vai para Edição quando o item dele é marcado (ou o vídeo chega, ou o card de gravação é concluído).
-- Funções recriadas a partir da versão de produção (pg_get_functiondef em 10/dez).

-- equipe fixa do cliente
alter table public.clients add column if not exists filmmaker_id uuid, add column if not exists editor_id uuid, add column if not exists designer_id uuid;

alter table public.tasks add column if not exists recording_delivery_id uuid;
create unique index if not exists tasks_recording_delivery on public.tasks(recording_delivery_id) where recording_delivery_id is not null;
alter table public.task_checklist add column if not exists post_id uuid;
create unique index if not exists task_checklist_post on public.task_checklist(post_id) where post_id is not null;

-- o card de gravação da entrega (cria se não existir)
create or replace function public.recording_card(did uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; aid int; d public.deliveries; col uuid; s timestamptz;
begin
  select id into tid from public.tasks where recording_delivery_id = did;
  if found then return tid; end if;
  select * into d from public.deliveries where id = did;
  select agency_id into aid from public.clients where id = d.client_id;
  if aid is null then return null; end if;
  col := coalesce(public.column_named(aid, 'Gravação'),
    (select id from public.task_columns where agency_id = aid and role is null and 'reels' = any(start_kinds) order by position limit 1),
    public.column_for(aid, null));
  if col is null then return null; end if;
  select starts_at into s from public.recording_slots where delivery_id = did and status = 'confirmado' order by starts_at limit 1;
  insert into public.tasks(agency_id, column_id, client_id, recording_delivery_id, parent_id, title, due_at, due_has_time, position, created_by)
  values (aid, col, d.client_id, did, public.delivery_card(did), left('Gravação · ' || d.title, 200), s, s is not null,
    coalesce((select max(position) from public.tasks where column_id = col), 0) + 1000, null)
  returning id into tid;
  insert into public.task_labels(task_id, label_id)
  select tid, x from unnest(array[public.label_named(aid, 'Trabalho', 'Captação'), public.label_named(aid, 'Formato', 'Reels'),
    public.label_named(aid, 'Origem', 'Cronograma')]) x where x is not null
  on conflict do nothing;
  insert into public.task_assignees(task_id, user_id)
  select tid, u from (
    select filmmaker as u from public.recording_slots where delivery_id = did and status = 'confirmado'
    union select filmmaker_id from public.clients where id = d.client_id) x
  where u is not null and exists (select 1 from public.members m where m.user_id = u and m.agency_id = aid)
  on conflict do nothing;
  return tid;
end $$;

-- põe o reels na checklist da gravação
create or replace function public.recording_item(p public.posts) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; due timestamptz;
begin
  if exists (select 1 from public.task_checklist where post_id = p.id) then return; end if;
  tid := public.recording_card(p.delivery_id);
  if tid is null then return; end if;
  insert into public.task_checklist(task_id, text, done, position, post_id)
  values (tid, public.post_task_title(p), false, p.number, p.id);
  -- sem gravação confirmada: prazo = 3 dias antes do primeiro reels
  if not exists (select 1 from public.recording_slots where delivery_id = p.delivery_id and status = 'confirmado') then
    due := public.post_task_due(p) - interval '3 days';
    if due is not null then
      update public.tasks set due_at = due, due_has_time = false
       where id = tid and (due_at is null or due_at > due);
    end if;
  end if;
end $$;

create or replace function public.post_create_task(p posts)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare aid int; col uuid; tid uuid; ps text; parent uuid;
begin
  if exists (select 1 from public.tasks where post_id = p.id) then return null; end if;
  if public.in_trash(p.id) then return null; end if;
  select plan_status into ps from public.deliveries where id = p.delivery_id;
  if ps in ('rascunho', 'enviado') then return null; end if;
  select agency_id into aid from public.clients where id = p.client_id;
  col := public.post_task_column(p);
  if aid is null or col is null then return null; end if;
  parent := public.delivery_card(p.delivery_id);

  if p.kind = 'reels' and p.approval = 'pendente' then
    -- ainda não gravado: fica só na checklist da gravação
    if p.video_id is null and not exists (select 1 from public.task_checklist where post_id = p.id and done) then
      perform public.recording_item(p);
      return null;
    end if;
    col := coalesce(public.column_named(aid, 'Edição'), col);
  end if;

  insert into public.tasks(agency_id, column_id, client_id, post_id, parent_id, title, due_at, position, created_by)
  values (aid, col, p.client_id, p.id, parent, public.post_task_title(p), public.post_task_due(p),
    coalesce((select max(position) from public.tasks where column_id = col), 0) + 1000, null)
  returning id into tid;
  insert into public.task_labels(task_id, label_id)
  select tid, x from unnest(array[
    public.label_named(aid, 'Formato', public.kind_label(p.kind)),
    public.label_named(aid, 'Origem', 'Cronograma'),
    public.label_named(aid, 'Trabalho', case when p.kind = 'reels' then 'Edição' else 'Arte' end)]) x where x is not null
  on conflict do nothing;
  -- equipe fixa do cliente: reels com o editor, artes com o designer
  insert into public.task_assignees(task_id, user_id)
  select tid, u from (select case when p.kind = 'reels' then c.editor_id else c.designer_id end as u from public.clients c where c.id = p.client_id) x
  where u is not null and exists (select 1 from public.members m where m.user_id = u and m.agency_id = aid)
  on conflict do nothing;
  return tid;
end $function$;

-- marcou o reels como gravado: ele vai para Edição
create or replace function public.checklist_recorded() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.post_id is not null and new.done and (tg_op = 'INSERT' or not old.done) and not public.in_trash(new.post_id) then
    perform public.post_create_task(p) from public.posts p where p.id = new.post_id;
  end if;
  return new;
end $$;
drop trigger if exists checklist_recorded on public.task_checklist;
create trigger checklist_recorded after insert or update of done on public.task_checklist
  for each row execute function public.checklist_recorded();

-- card de gravação concluído: tudo gravado
create or replace function public.recording_card_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.recording_delivery_id is not null and new.column_id is distinct from old.column_id
     and exists (select 1 from public.task_columns where id = new.column_id and role = 'concluido') then
    update public.task_checklist set done = true where task_id = new.id and not done;
  end if;
  return new;
end $$;
drop trigger if exists recording_card_done on public.tasks;
create trigger recording_card_done after update of column_id on public.tasks
  for each row execute function public.recording_card_done();

-- vídeo chegou do Drive: conta como gravado; título do post muda o item
create or replace function public.posts_recording_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.video_id is not null and old.video_id is null then
    update public.task_checklist set done = true where post_id = new.id and not done;
  end if;
  if public.post_task_title(new) is distinct from public.post_task_title(old) then
    update public.task_checklist set text = public.post_task_title(new) where post_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists posts_recording_item on public.posts;
create trigger posts_recording_item after update on public.posts
  for each row execute function public.posts_recording_item();

create or replace function public.posts_delete_recording_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from public.task_checklist where post_id = old.id; return old; end $$;
drop trigger if exists posts_delete_recording_item on public.posts;
create trigger posts_delete_recording_item before delete on public.posts
  for each row execute function public.posts_delete_recording_item();

create or replace function public.deliveries_delete_recording_card() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from public.tasks where recording_delivery_id = old.id; return old; end $$;
drop trigger if exists deliveries_delete_recording_card on public.deliveries;
create trigger deliveries_delete_recording_card before delete on public.deliveries
  for each row execute function public.deliveries_delete_recording_card();

-- gravação confirmada: prazo e filmmaker no card de gravação
create or replace function public.recording_sets_gravar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'confirmado' and new.delivery_id is not null
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.starts_at is distinct from new.starts_at
          or old.delivery_id is distinct from new.delivery_id or old.filmmaker is distinct from new.filmmaker) then
    update public.tasks set due_at = new.starts_at, due_has_time = true
     where recording_delivery_id = new.delivery_id and completed_at is null and due_at is distinct from new.starts_at;
    if new.filmmaker is not null then
      insert into public.task_assignees(task_id, user_id)
      select id, new.filmmaker from public.tasks where recording_delivery_id = new.delivery_id and completed_at is null
      on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists task_gravar_due on public.tasks;
drop function if exists public.task_gravar_due();

-- lixeira leva o card de gravação junto com a entrega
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
     where client_id = p_id or delivery_id = any(dels) or recording_delivery_id = any(dels) or post_id = any(pos) or stage_post_id = any(pos);
  elsif p_kind = 'delivery' then
    select d.title, c.name into lbl, det from public.deliveries d join public.clients c on c.id = d.client_id
     where d.id = p_id and c.agency_id = aid and public.delivery_visible(d.id);
    if lbl is null then raise exception 'não encontrado'; end if;
    dels := array[p_id];
    select coalesce(array_agg(id), '{}') into pos from public.posts where delivery_id = p_id;
    select coalesce(array_agg(id), '{}') into tks from public.tasks
     where delivery_id = p_id or recording_delivery_id = p_id or post_id = any(pos) or stage_post_id = any(pos);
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

  insert into public.trash(batch, agency_id, kind, row_id, root, label, detail)
  values (b, aid, p_kind, p_id, true, left(lbl, 200), left(det, 200));
  insert into public.trash(batch, agency_id, kind, row_id, token)
  select b, aid, 'delivery', d.id, d.public_token from public.deliveries d where d.id = any(dels) and d.id <> p_id
  on conflict (row_id) do nothing;
  insert into public.trash(batch, agency_id, kind, row_id) select b, aid, 'post', x from unnest(pos) x where x <> p_id on conflict (row_id) do nothing;
  insert into public.trash(batch, agency_id, kind, row_id) select b, aid, 'task', x from unnest(tks) x where x <> p_id on conflict (row_id) do nothing;

  update public.trash tr set token = d.public_token from public.deliveries d
   where tr.batch = b and tr.kind = 'delivery' and d.id = tr.row_id;
  update public.deliveries set public_token = replace(gen_random_uuid()::text, '-', '')
   where id in (select row_id from public.trash where batch = b and kind = 'delivery');
  return b;
end $$;

-- dados atuais: troca os "Gravar · Reels N" por um card de gravação por entrega
do $$
declare p public.posts; rec_done boolean;
begin
  for p in select po.* from public.posts po where exists (select 1 from public.tasks where stage_post_id = po.id) order by po.delivery_id, po.number loop
    rec_done := p.video_id is not null or exists (
      select 1 from public.tasks t join public.task_columns c on c.id = t.column_id
       where t.stage_post_id = p.id and (t.completed_at is not null or c.role = 'concluido'));
    perform public.recording_item(p);
    if rec_done then
      update public.task_checklist set done = true where post_id = p.id;
    else
      -- o reels ainda não gravado sai da Edição (só se não tiver nada anotado nele)
      delete from public.tasks t using public.task_columns c
       where t.post_id = p.id and c.id = t.column_id and c.role is null and p.approval = 'pendente'
         and not exists (select 1 from public.task_comments x where x.task_id = t.id)
         and not exists (select 1 from public.task_checklist x where x.task_id = t.id)
         and not exists (select 1 from public.task_assignees x where x.task_id = t.id);
    end if;
  end loop;
  delete from public.tasks where stage_post_id is not null;
end $$;
