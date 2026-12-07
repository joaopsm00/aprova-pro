-- Plano novo, fase 1: o roteiro é aprovado item por item e cada item anda sozinho.
--
-- 1) posts.slides: texto de cada lâmina do carrossel (o cliente vê no roteiro).
-- 2) Link do cliente no modo roteiro mostra as lâminas.
-- 3) Roteiro aprovado cria o card de produção daquele item na hora, sem esperar o mês inteiro.
-- 4) Aprovação presa à versão: se a equipe muda o texto de um roteiro já aprovado,
--    o item volta para "pendente" e o cliente aprova de novo.

alter table public.posts add column if not exists slides jsonb;
alter table public.posts drop constraint if exists posts_slides_check;
alter table public.posts add constraint posts_slides_check
  check (slides is null or (jsonb_typeof(slides) = 'array' and jsonb_array_length(slides) <= 20 and octet_length(slides::text) <= 20000));

-- ——— 2) link do cliente ———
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
         'script', case when d.status = 'rascunho' then p.script else null end,
         'slides', case when d.status = 'rascunho' then p.slides else null end,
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

-- ——— 3) cada item anda sozinho ———
create or replace function public.post_create_task(p public.posts) returns uuid
language plpgsql security definer set search_path = public
as $$
declare aid int; col uuid; tid uuid; ps text;
begin
  if exists (select 1 from public.tasks where post_id = p.id) then return null; end if;
  select plan_status into ps from public.deliveries where id = p.delivery_id;
  -- roteiro ainda não aprovado: o item não entra na produção
  if ps in ('rascunho', 'enviado') and p.plan_approval is distinct from 'aprovado' then return null; end if;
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
revoke execute on function public.post_create_task(public.posts) from public, anon, authenticated;

create or replace function public.posts_plan_sync() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks;
begin
  if new.plan_approval is not distinct from old.plan_approval then return new; end if;
  -- roteiro aprovado: o item já vai para a produção
  if new.plan_approval = 'aprovado' then
    perform public.post_create_task(new);
  end if;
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
    if (select plan_status from public.deliveries where id = new.delivery_id) = 'enviado' then
      perform public.move_plan_card(new.delivery_id, 'cliente');
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.posts_plan_sync() from public, anon, authenticated;

-- ——— 4) aprovação presa à versão ———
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
    -- a equipe mudou o texto de um roteiro já aprovado: volta para o cliente aprovar de novo
    if old.plan_approval = 'aprovado'
       and (new.script, new.caption, new.slides, new.title, new.kind)
           is distinct from (old.script, old.caption, old.slides, old.title, old.kind) then
      new.plan_approval := 'pendente';
      new.plan_note := null;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.posts_guard_plan() from public, anon, authenticated;

-- o mês volta para "com o cliente" quando um item aprovado é editado
create or replace function public.posts_plan_reopen() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if old.plan_approval = 'aprovado' and new.plan_approval = 'pendente' then
    update public.deliveries set plan_status = 'enviado', plan_approved_at = null, plan_approved_by = null
    where id = new.delivery_id and plan_status = 'aprovado';
  end if;
  return new;
end $$;
revoke execute on function public.posts_plan_reopen() from public, anon, authenticated;
drop trigger if exists posts_plan_reopen on public.posts;
create trigger posts_plan_reopen after update on public.posts for each row
  when (old.plan_approval = 'aprovado' and new.plan_approval = 'pendente')
  execute function public.posts_plan_reopen();
