-- Comentários nos posts e menções com @ (módulo 3 do plano).
-- Comentário do post é conversa interna da equipe (o cliente não vê).
-- Menções: o app manda a lista de quem foi marcado; o banco só avisa quem é da mesma agência.

alter table public.task_comments add column if not exists mentions uuid[] not null default '{}';

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  body text not null check (length(body) between 1 and 4000),
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post on public.post_comments(post_id, created_at);
alter table public.post_comments enable row level security;
drop policy if exists agencia_le on public.post_comments;
drop policy if exists autor_cria on public.post_comments;
drop policy if exists autor_apaga on public.post_comments;
create policy agencia_le on public.post_comments for select to authenticated using (public.owns_client(client_id));
create policy autor_cria on public.post_comments for insert to authenticated with check (user_id = auth.uid() and public.my_post(post_id));
create policy autor_apaga on public.post_comments for delete to authenticated using (user_id = auth.uid());
revoke update on public.post_comments from anon, authenticated;

-- cliente do comentário vem sempre do post (não confia no que o navegador manda)
create or replace function public.post_comments_fill() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  select client_id into new.client_id from public.posts where id = new.post_id;
  new.mentions := coalesce(new.mentions, '{}');
  return new;
end $$;
drop trigger if exists post_comments_fill on public.post_comments;
create trigger post_comments_fill before insert on public.post_comments for each row execute function public.post_comments_fill();

-- nome curto de quem escreveu
create or replace function public.member_label(uid uuid) returns text
language sql stable security definer set search_path = public
as $$ select coalesce(nullif(name, ''), split_part(email, '@', 1)) from public.members where user_id = uid $$;
revoke execute on function public.member_label(uuid) from public, anon;

-- menção em comentário de demanda: avisa quem foi marcado e ainda não recebe o aviso de "comentou"
create or replace function public.task_comment_mentions() returns trigger
language plpgsql security definer set search_path = public
as $$
declare t public.tasks;
begin
  if new.user_id is null or coalesce(array_length(new.mentions, 1), 0) = 0 then return new; end if;
  select * into t from public.tasks where id = new.task_id;
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select distinct m.user_id, 'mention', coalesce(public.member_label(new.user_id), 'Alguém') || ' mencionou você em ' || t.title,
    left(new.body, 140), '/demandas?d=' || t.id, t.id
  from public.members m
  where m.user_id = any(new.mentions) and m.agency_id = t.agency_id and m.user_id <> new.user_id
    and not exists (select 1 from public.task_assignees a where a.task_id = t.id and a.user_id = m.user_id);
  return new;
end $$;
drop trigger if exists task_comment_mentions on public.task_comments;
create trigger task_comment_mentions after insert on public.task_comments for each row execute function public.task_comment_mentions();

-- comentário no post: avisa quem foi marcado (menção) e quem está no card do post (comentário), sem repetir
create or replace function public.post_commented() returns trigger
language plpgsql security definer set search_path = public
as $$
declare p public.posts; aid int; tid uuid; who text; label text;
begin
  if new.user_id is null then return new; end if;
  select * into p from public.posts where id = new.post_id;
  select agency_id into aid from public.clients where id = p.client_id;
  select id into tid from public.tasks where post_id = p.id limit 1;
  who := coalesce(public.member_label(new.user_id), 'Alguém');
  label := public.kind_label(p.kind) || ' ' || p.number || coalesce(' · ' || nullif(p.title, ''), '');
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select u, k, case when k = 'mention' then who || ' mencionou você em ' else who || ' comentou em ' end || label,
    left(new.body, 140), '/entregas/' || p.delivery_id || '#post-' || p.id, tid
  from (
    select distinct on (u) u, k from (
      select m.user_id as u, 'mention' as k, 0 as o from public.members m
        where m.user_id = any(new.mentions) and m.agency_id = aid
      union all
      select a.user_id, 'comment', 1 from public.task_assignees a where tid is not null and a.task_id = tid
    ) x where u <> new.user_id order by u, o
  ) y;
  return new;
end $$;
drop trigger if exists post_commented on public.post_comments;
create trigger post_commented after insert on public.post_comments for each row execute function public.post_commented();
