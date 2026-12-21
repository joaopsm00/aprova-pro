-- Avisos no celular (Web Push) pelo link fixo do cliente.
-- O cliente toca em "Ativar avisos" em aprovapost.app/<slug>; o navegador guarda a inscrição aqui.
-- Quando a equipe envia uma entrega, o servidor (chave secreta) manda o aviso para essas inscrições.
create table if not exists public.client_push (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists client_push_client on public.client_push (client_id);
alter table public.client_push enable row level security;
-- sem policies: só as funções abaixo e a chave secreta do servidor mexem na tabela

create or replace function public.push_subscribe(slug text, endpoint text, p256dh text, auth text) returns boolean
language plpgsql security definer set search_path = public
as $$
declare cid uuid;
begin
  select c.id into cid from public.clients c where c.slug = lower(push_subscribe.slug);
  if cid is null or endpoint !~ '^https://' or length(endpoint) > 1000 or length(p256dh) > 200 or length(auth) > 100 then
    return false;
  end if;
  insert into public.client_push (client_id, endpoint, p256dh, auth)
  values (cid, push_subscribe.endpoint, push_subscribe.p256dh, push_subscribe.auth)
  on conflict on constraint client_push_endpoint_key do update set client_id = excluded.client_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- no máximo 50 aparelhos por cliente (os mais antigos saem)
  delete from public.client_push where id in (
    select id from public.client_push where client_id = cid order by created_at desc offset 50);
  return true;
end $$;

create or replace function public.push_unsubscribe(endpoint text) returns void
language sql security definer set search_path = public
as $$ delete from public.client_push where client_push.endpoint = push_unsubscribe.endpoint $$;

revoke all on function public.push_subscribe(text, text, text, text) from public;
revoke all on function public.push_unsubscribe(text) from public;
grant execute on function public.push_subscribe(text, text, text, text) to anon, authenticated;
grant execute on function public.push_unsubscribe(text) to anon, authenticated;
