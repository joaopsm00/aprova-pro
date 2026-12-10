-- Notificações completas (módulo 4 do plano).
-- 1. Decisões do cliente pelo link viram aviso no sininho (não só o balão da tela aberta).
-- 2. Resultado da publicação no Instagram (publicado ou falhou) vira aviso.
-- 3. Cada pessoa escolhe o que não quer receber (preferências), num filtro único na entrada dos avisos.

alter table public.members add column if not exists notify_muted text[] not null default '{client_view}'; -- "abriu o link" vem desligado (é muito frequente)

-- a pessoa só muda as próprias preferências
create or replace function public.set_notify_muted(kinds text[]) returns void
language sql security definer set search_path = public
as $$ update public.members set notify_muted = coalesce(kinds, '{}') where user_id = auth.uid() $$;
revoke execute on function public.set_notify_muted(text[]) from public, anon;
grant execute on function public.set_notify_muted(text[]) to authenticated;

-- filtro: aviso de um tipo que a pessoa desligou não é gravado
create or replace function public.notifications_filter() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.members where user_id = new.user_id and new.kind = any(notify_muted)) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists notifications_filter on public.notifications;
create trigger notifications_filter before insert on public.notifications for each row execute function public.notifications_filter();

-- quem acompanha uma entrega: quem criou e quem está no card do cronograma
create or replace function public.delivery_watchers(did uuid) returns setof uuid
language sql stable security definer set search_path = public
as $$
  select d.created_by from public.deliveries d where d.id = did and d.created_by is not null
  union
  select a.user_id from public.task_assignees a join public.tasks t on t.id = a.task_id where t.delivery_id = did
$$;
revoke execute on function public.delivery_watchers(uuid) from public, anon, authenticated;

-- decisões do cliente pelo link (o ajuste no cronograma já avisa por outro gatilho)
create or replace function public.client_events_notify() returns trigger
language plpgsql security definer set search_path = public
as $$
declare k text; t text; c text; d text; who text := coalesce(nullif(new.name, ''), 'O cliente');
begin
  k := case new.kind
    when 'view' then 'client_view'
    when 'approve' then 'client_approve' when 'approve_all' then 'client_approve'
    when 'plan_approve' then 'client_approve' when 'plan_approve_all' then 'client_approve'
    when 'adjust' then 'client_adjust'
    else null end;
  if k is null then return new; end if;
  select name into c from public.clients where id = new.client_id;
  select title into d from public.deliveries where id = new.delivery_id;
  t := case new.kind
    when 'view' then who || ' abriu ' || coalesce(d, 'a entrega')
    when 'approve_all' then who || ' aprovou a entrega'
    when 'plan_approve_all' then who || ' aprovou o cronograma'
    when 'plan_approve' then who || ' aprovou no cronograma'
    when 'approve' then who || ' aprovou um post'
    else who || ' pediu ajuste' end;
  insert into public.notifications(user_id, kind, title, body, href)
  select u, k, t, left(coalesce(c, '') || coalesce(' · ' || new.detail, ''), 140), '/entregas/' || new.delivery_id
  from public.delivery_watchers(new.delivery_id) u;
  return new;
end $$;
drop trigger if exists client_events_notify on public.client_events;
create trigger client_events_notify after insert on public.client_events for each row execute function public.client_events_notify();

-- resultado da publicação: avisa quem está no card do post e quem criou a entrega
create or replace function public.posts_publish_notify() returns trigger
language plpgsql security definer set search_path = public
as $$
declare k text; t text; tid uuid; label text;
begin
  if new.ig_media_id is not null and old.ig_media_id is null then k := 'published';
  elsif new.publish_error is not null and new.publish_error is distinct from old.publish_error then k := 'publish_failed';
  else return new; end if;
  select id into tid from public.tasks where post_id = new.id limit 1;
  label := public.kind_label(new.kind) || ' ' || new.number || ' · ' || coalesce((select name from public.clients where id = new.client_id), '');
  t := case k when 'published' then 'Publicado no Instagram: ' else 'Falhou ao publicar: ' end || label;
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select distinct u, k, t, case when k = 'publish_failed' then left(new.publish_error, 140) end,
    '/entregas/' || new.delivery_id || '#post-' || new.id, tid
  from (
    select a.user_id u from public.task_assignees a where tid is not null and a.task_id = tid
    union select public.delivery_watchers(new.delivery_id)
  ) x where u is not null;
  return new;
end $$;
drop trigger if exists posts_publish_notify on public.posts;
create trigger posts_publish_notify after update on public.posts for each row execute function public.posts_publish_notify();
