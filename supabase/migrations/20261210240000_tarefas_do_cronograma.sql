-- Tarefas de cada post dentro do card do cronograma (pedido do Jp, 10/dez).
-- Quando o cronograma é aprovado (ou pulado), cada post vira tarefas por etapa, todas dentro do card da entrega:
--   Reels:              "Gravar · Reels 1"  (coluna Gravação, prazo 5 dias antes)  +  "Reels 1" para editar (coluna Edição, 2 dias antes)
--   Carrossel/Estático: "Carrossel 2"       (coluna Design, 2 dias antes)
-- O card principal do post (o que vai para o cliente) continua sendo um só por post.
-- Entregas sem aprovação de cronograma ganham um card "Produção · <entrega>" para agrupar.

-- tarefa de etapa que pertence a um post sem ser o card principal dele (ex.: Gravar)
alter table public.tasks add column if not exists stage_post_id uuid references public.posts(id) on delete cascade;
create index if not exists tasks_stage_post_idx on public.tasks(stage_post_id);

-- coluna pelo nome (as agências podem renomear; sem achar, usa a de início do post)
create or replace function public.column_named(aid int, n text) returns uuid
language sql stable security definer set search_path = public
as $$ select id from public.task_columns where agency_id = aid and lower(name) = lower(n) and role is null order by position limit 1 $$;

create or replace function public.label_named(aid int, grp text, n text) returns uuid
language sql stable security definer set search_path = public
as $$ select l.id from public.labels l join public.label_groups g on g.id = l.group_id
      where l.agency_id = aid and lower(g.name) = lower(grp) and lower(l.name) = lower(n) limit 1 $$;

-- card da entrega (o do cronograma; se não existir, cria "Produção · <entrega>")
create or replace function public.delivery_card(did uuid) returns uuid
language plpgsql security definer set search_path = public
as $$
declare tid uuid; aid int; d public.deliveries; col uuid;
begin
  select id into tid from public.tasks where delivery_id = did;
  if found then return tid; end if;
  select * into d from public.deliveries where id = did;
  select agency_id into aid from public.clients where id = d.client_id;
  col := public.column_for(aid, null);
  if aid is null or col is null then return null; end if;
  insert into public.tasks(agency_id, column_id, client_id, delivery_id, title, position, created_by)
  values (aid, col, d.client_id, did, left('Produção · ' || d.title, 200),
    coalesce((select min(position) from public.tasks where column_id = col), 1000) - 1000, d.created_by)
  returning id into tid;
  return tid;
end $$;

-- card do post só nasce com o cronograma aprovado (ou dispensado); agora dentro do card da entrega e com as etapas
create or replace function public.post_create_task(p public.posts) returns uuid
language plpgsql security definer set search_path = public
as $$
declare aid int; col uuid; tid uuid; ps text; parent uuid; rec uuid;
begin
  if exists (select 1 from public.tasks where post_id = p.id) then return null; end if;
  select plan_status into ps from public.deliveries where id = p.delivery_id;
  if ps in ('rascunho', 'enviado') then return null; end if;
  select agency_id into aid from public.clients where id = p.client_id;
  col := public.post_task_column(p);
  if aid is null or col is null then return null; end if;
  parent := public.delivery_card(p.delivery_id);

  -- reels: gravação é uma tarefa à parte; o card do post começa na edição
  if p.kind = 'reels' and p.approval = 'pendente' then
    rec := col;
    col := coalesce(public.column_named(aid, 'Edição'), col);
    if not exists (select 1 from public.tasks where stage_post_id = p.id) then
      insert into public.tasks(agency_id, column_id, client_id, stage_post_id, parent_id, title, due_at, position, created_by)
      values (aid, rec, p.client_id, p.id, parent, left('Gravar · ' || public.post_task_title(p), 200),
        public.post_task_due(p) - interval '3 days',
        coalesce((select max(position) from public.tasks where column_id = rec), 0) + 1000, null)
      returning id into tid;
      insert into public.task_labels(task_id, label_id)
      select tid, x from unnest(array[public.label_named(aid, 'Trabalho', 'Captação'), public.label_named(aid, 'Formato', 'Reels'),
        public.label_named(aid, 'Origem', 'Cronograma')]) x where x is not null
      on conflict do nothing;
    end if;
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
  return tid;
end $$;

-- título e prazo da tarefa de gravação acompanham o post
create or replace function public.posts_sync_stage() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if public.post_task_title(new) is distinct from public.post_task_title(old) then
    update public.tasks set title = left('Gravar · ' || public.post_task_title(new), 200) where stage_post_id = new.id;
  end if;
  if new.scheduled_at is distinct from old.scheduled_at then
    update public.tasks set due_at = public.post_task_due(new) - interval '3 days', due_has_time = false where stage_post_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists posts_sync_stage on public.posts;
create trigger posts_sync_stage after update on public.posts for each row execute function public.posts_sync_stage();
