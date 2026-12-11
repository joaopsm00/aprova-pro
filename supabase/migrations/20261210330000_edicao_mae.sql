-- Edição no mesmo formato da gravação: uma demanda mãe "Edição · <mês>" com um item por reels.
-- Fluxo do reels: item na Gravação -> marcado -> item na Edição -> marcado -> vira tarefa própria em Revisão interna
-- (daí segue o caminho de sempre: com o cliente, ajuste, concluído).

alter table public.tasks add column if not exists edit_delivery_id uuid;
create unique index if not exists tasks_edit_delivery on public.tasks(edit_delivery_id) where edit_delivery_id is not null;
-- o mesmo post agora tem um item na Gravação e outro na Edição
drop index if exists public.task_checklist_post;
create unique index if not exists task_checklist_task_post on public.task_checklist(task_id, post_id) where post_id is not null;

-- card de edição da entrega (cria se não existir)
create or replace function public.edit_card(did uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; aid int; d public.deliveries; col uuid;
begin
  select id into tid from public.tasks where edit_delivery_id = did;
  if found then return tid; end if;
  select * into d from public.deliveries where id = did;
  select agency_id into aid from public.clients where id = d.client_id;
  if aid is null then return null; end if;
  col := coalesce(public.column_named(aid, 'Edição'), public.column_for(aid, null));
  if col is null then return null; end if;
  insert into public.tasks(agency_id, column_id, client_id, edit_delivery_id, parent_id, title, position, created_by)
  values (aid, col, d.client_id, did, public.delivery_card(did), left('Edição · ' || d.title, 200),
    coalesce((select max(position) from public.tasks where column_id = col), 0) + 1000, null)
  returning id into tid;
  insert into public.task_labels(task_id, label_id)
  select tid, x from unnest(array[public.label_named(aid, 'Trabalho', 'Edição'), public.label_named(aid, 'Formato', 'Reels'),
    public.label_named(aid, 'Origem', 'Cronograma')]) x where x is not null
  on conflict do nothing;
  insert into public.task_assignees(task_id, user_id)
  select tid, c.editor_id from public.clients c
   where c.id = d.client_id and c.editor_id is not null and exists (select 1 from public.members m where m.user_id = c.editor_id and m.agency_id = aid)
  on conflict do nothing;
  return tid;
end $$;

create or replace function public.edit_item(p public.posts) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; due timestamptz;
begin
  tid := public.edit_card(p.delivery_id);
  if tid is null or exists (select 1 from public.task_checklist where task_id = tid and post_id = p.id) then return; end if;
  insert into public.task_checklist(task_id, text, done, position, post_id)
  values (tid, public.post_task_title(p), false, p.number, p.id);
  -- reabre o card se ele já estava concluído
  update public.tasks t set column_id = coalesce(public.column_named(t.agency_id, 'Edição'), t.column_id)
   where t.id = tid and exists (select 1 from public.task_columns c where c.id = t.column_id and c.role = 'concluido');
  due := public.post_task_due(p);
  if due is not null then
    update public.tasks set due_at = due, due_has_time = false where id = tid and (due_at is null or due_at > due);
  end if;
end $$;

-- item da gravação: só procura na checklist do card de gravação
create or replace function public.recording_item(p public.posts) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; due timestamptz;
begin
  tid := public.recording_card(p.delivery_id);
  if tid is null or exists (select 1 from public.task_checklist where task_id = tid and post_id = p.id) then return; end if;
  insert into public.task_checklist(task_id, text, done, position, post_id)
  values (tid, public.post_task_title(p), false, p.number, p.id);
  if not exists (select 1 from public.recording_slots where delivery_id = p.delivery_id and status = 'confirmado') then
    due := public.post_task_due(p) - interval '3 days';
    if due is not null then
      update public.tasks set due_at = due, due_has_time = false
       where id = tid and (due_at is null or due_at > due);
    end if;
  end if;
end $$;

create or replace function public.post_step_done(p uuid, card_col text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.task_checklist k join public.tasks t on t.id = k.task_id
    where k.post_id = p and k.done
      and ((card_col = 'gravacao' and t.recording_delivery_id is not null) or (card_col = 'edicao' and t.edit_delivery_id is not null)))
$$;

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
    -- vídeo pronto no Drive pula gravação e edição
    if p.video_id is null then
      if not public.post_step_done(p.id, 'gravacao') then perform public.recording_item(p); return null; end if;
      if not public.post_step_done(p.id, 'edicao') then perform public.edit_item(p); return null; end if;
    end if;
    col := coalesce(public.column_named(aid, 'Revisão interna'), col);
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
  -- artes já nascem com o designer do cliente (reels passaram pelo editor no card de Edição)
  if p.kind <> 'reels' then
    insert into public.task_assignees(task_id, user_id)
    select tid, c.designer_id from public.clients c
     where c.id = p.client_id and c.designer_id is not null and exists (select 1 from public.members m where m.user_id = c.designer_id and m.agency_id = aid)
    on conflict do nothing;
  end if;
  return tid;
end $function$;

-- item marcado: o reels anda para a próxima etapa
create or replace function public.checklist_recorded() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.post_id is not null and new.done and (tg_op = 'INSERT' or not old.done) and not public.in_trash(new.post_id) then
    perform public.post_create_task(p) from public.posts p where p.id = new.post_id;
  end if;
  return new;
end $$;

-- card mãe (gravação ou edição) concluído: marca todos os itens
create or replace function public.recording_card_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.recording_delivery_id is not null or new.edit_delivery_id is not null) and new.column_id is distinct from old.column_id
     and exists (select 1 from public.task_columns where id = new.column_id and role = 'concluido') then
    update public.task_checklist set done = true where task_id = new.id and not done;
  end if;
  return new;
end $$;

-- vídeo chegou do Drive: gravação e edição feitas
create or replace function public.posts_recording_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.video_id is not null and old.video_id is null then
    update public.task_checklist set done = true where post_id = new.id and not done;
    perform public.post_create_task(new);
  end if;
  if public.post_task_title(new) is distinct from public.post_task_title(old) then
    update public.task_checklist set text = public.post_task_title(new) where post_id = new.id;
  end if;
  return new;
end $$;

create or replace function public.deliveries_delete_recording_card() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from public.tasks where recording_delivery_id = old.id or edit_delivery_id = old.id; return old; end $$;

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
     where client_id = p_id or delivery_id = any(dels) or recording_delivery_id = any(dels) or edit_delivery_id = any(dels) or post_id = any(pos) or stage_post_id = any(pos);
  elsif p_kind = 'delivery' then
    select d.title, c.name into lbl, det from public.deliveries d join public.clients c on c.id = d.client_id
     where d.id = p_id and c.agency_id = aid and public.delivery_visible(d.id);
    if lbl is null then raise exception 'não encontrado'; end if;
    dels := array[p_id];
    select coalesce(array_agg(id), '{}') into pos from public.posts where delivery_id = p_id;
    select coalesce(array_agg(id), '{}') into tks from public.tasks
     where delivery_id = p_id or recording_delivery_id = p_id or edit_delivery_id = p_id or post_id = any(pos) or stage_post_id = any(pos);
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


-- dados atuais: reels já gravados (item marcado) que estão sem tarefa entram na Edição
do $$
declare p public.posts;
begin
  for p in select po.* from public.posts po where po.kind = 'reels' and po.approval = 'pendente'
     and public.post_step_done(po.id, 'gravacao') and not exists (select 1 from public.tasks where post_id = po.id) loop
    perform public.edit_item(p);
  end loop;
end $$;
