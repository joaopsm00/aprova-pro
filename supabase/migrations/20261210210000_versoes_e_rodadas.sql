-- Versões e rodadas de ajuste (módulo 2 do plano).
-- Cada decisão sobre um post (cronograma ou aprovação final) vira uma linha de histórico
-- com a foto do conteúdo naquele momento: quem decidiu, rodada, comentário e versão analisada.
-- Não mexe nas funções do link do cliente: o histórico nasce de gatilhos em posts,
-- e o nome de quem decidiu vem do client_events gravado na mesma transação.

-- limite de rodadas: agência define o padrão, cliente pode sobrescrever (vazio = sem limite)
alter table public.agency add column if not exists max_rounds int check (max_rounds is null or max_rounds between 1 and 20);
alter table public.clients add column if not exists max_rounds int check (max_rounds is null or max_rounds between 1 and 20);

-- post aprovado que mudou depois (legenda, arte, vídeo, roteiro): a aprovação era de outra versão
alter table public.posts add column if not exists changed_after_approval boolean not null default false;

create table if not exists public.post_reviews (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  stage text not null check (stage in ('plano', 'final')),
  decision text not null check (decision in ('aprovado', 'ajuste', 'pendente', 'reenviado')),
  note text,
  round int not null default 1,
  who text,
  by_team boolean not null default false,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists post_reviews_post on public.post_reviews(post_id, created_at);
create index if not exists post_reviews_delivery on public.post_reviews(delivery_id, created_at);
alter table public.post_reviews enable row level security;
drop policy if exists agencia_le on public.post_reviews;
create policy agencia_le on public.post_reviews for select to authenticated using (public.owns_client(client_id));
revoke insert, update, delete on public.post_reviews from anon, authenticated;

create or replace function public.post_snapshot(p public.posts) returns jsonb
language sql immutable as $$
  select jsonb_build_object('title', p.title, 'caption', p.caption, 'script', p.script, 'scheduled_at', p.scheduled_at,
    'cover_id', p.cover_id, 'video_id', p.video_id, 'media', p.media)
$$;

-- marca "mudou depois de aprovado" quando a equipe altera o conteúdo de um post aprovado
create or replace function public.posts_mark_changed() returns trigger
language plpgsql as $$
begin
  if new.approval is distinct from old.approval then
    new.changed_after_approval := false;
  elsif old.approval = 'aprovado' and current_user = 'authenticated' and (
      new.caption is distinct from old.caption or new.script is distinct from old.script
      or new.cover_id is distinct from old.cover_id or new.video_id is distinct from old.video_id
      or new.media is distinct from old.media) then
    new.changed_after_approval := true;
  end if;
  return new;
end $$;
drop trigger if exists posts_mark_changed on public.posts;
create trigger posts_mark_changed before update on public.posts for each row execute function public.posts_mark_changed();

-- grava o histórico a cada decisão
create or replace function public.posts_log_review() returns trigger
language plpgsql security definer set search_path = public
as $$
declare team boolean := auth.uid() is not null; me text; dec text; r int;
begin
  if team then select email into me from public.members where user_id = auth.uid(); end if;
  if new.approval is distinct from old.approval then
    dec := case when team and new.approval = 'pendente' and old.approval = 'ajuste' then 'reenviado' else new.approval end;
    r := new.adjust_count + case when new.approval = 'ajuste' then 0 else 1 end;
    insert into public.post_reviews(post_id, delivery_id, client_id, stage, decision, note, round, who, by_team, snapshot)
    values (new.id, new.delivery_id, new.client_id, 'final', dec, case when new.approval = 'ajuste' then new.approval_note end,
      greatest(r, 1), me, team, public.post_snapshot(new));
  end if;
  if new.plan_approval is distinct from old.plan_approval then
    dec := case when team and new.plan_approval = 'pendente' and old.plan_approval = 'ajuste' then 'reenviado' else new.plan_approval end;
    -- rodada = pedidos de ajuste anteriores no cronograma + 1
    select count(*) + 1 into r from public.post_reviews where post_id = new.id and stage = 'plano' and decision = 'ajuste';
    insert into public.post_reviews(post_id, delivery_id, client_id, stage, decision, note, round, who, by_team, snapshot)
    values (new.id, new.delivery_id, new.client_id, 'plano', dec, case when new.plan_approval = 'ajuste' then new.plan_note end,
      greatest(r, 1), me, team, public.post_snapshot(new));
  end if;
  return new;
end $$;
drop trigger if exists posts_log_review on public.posts;
create trigger posts_log_review after update on public.posts for each row execute function public.posts_log_review();

-- o link do cliente grava o nome em client_events logo depois: copia para o histórico da mesma transação
create or replace function public.client_events_name_review() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.name is not null then
    update public.post_reviews set who = new.name
    where delivery_id = new.delivery_id and who is null and not by_team and created_at = now();
  end if;
  return new;
end $$;
drop trigger if exists client_events_name_review on public.client_events;
create trigger client_events_name_review after insert on public.client_events for each row execute function public.client_events_name_review();
