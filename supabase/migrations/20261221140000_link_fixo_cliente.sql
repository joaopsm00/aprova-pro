-- Link fixo do cliente: aprovapost.app/<slug>
-- Cada cliente ganha um slug único (o mesmo sempre). Ele é gerado do @ do Instagram
-- (ou do nome) quando o cliente é criado e só muda se a equipe editar.
-- Os links antigos /p/<token> de cada entrega continuam funcionando.

alter table public.clients add column if not exists slug text;

-- nomes que já são páginas do app não podem virar slug
create or replace function public.slug_reserved(s text) returns boolean
language sql immutable set search_path = public
as $$
  select s = any (array[
    'api','p','clientes','conectar','demandas','entregas','equipe','login','privacidade','termos',
    'exclusao-de-dados','icon.svg','favicon.ico','robots.txt','sitemap.xml','_next','app','www',
    'admin','painel','cliente','novo','config','configuracoes','ajuda','suporte','aprovapost'
  ])
$$;

-- "Empório Country" -> "emporiocountry"; mantém hífens que a equipe digitar
create or replace function public.slugify(src text) returns text
language sql immutable set search_path = public
as $$
  select trim(both '-' from regexp_replace(regexp_replace(
    translate(lower(coalesce(src, '')),
      'áàâãäåéèêëíìîïóòôõöúùûüçñý', 'aaaaaaeeeeiiiiooooouuuucny'),
    '[^a-z0-9-]+', '', 'g'), '-{2,}', '-', 'g'))
$$;

-- slug livre a partir de uma base: base, base-2, base-3...
create or replace function public.free_client_slug(base text, cid uuid) returns text
language plpgsql stable security definer set search_path = public
as $$
declare b text := left(public.slugify(base), 60); s text; n int := 1;
begin
  if b = '' then b := 'cliente'; end if;
  if public.slug_reserved(b) then b := b || '-cliente'; end if;
  s := b;
  while exists (select 1 from public.clients c where c.slug = s and c.id <> cid) loop
    n := n + 1; s := b || '-' || n;
  end loop;
  return s;
end $$;

create or replace function public.clients_slug_trg() returns trigger
language plpgsql set search_path = public
as $$
begin
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := public.free_client_slug(coalesce(nullif(new.handle, ''), new.name), new.id);
  else
    new.slug := public.slugify(new.slug);
    if new.slug = '' or public.slug_reserved(new.slug) then
      raise exception 'slug_reservado' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists clients_slug on public.clients;
create trigger clients_slug before insert or update of slug on public.clients
  for each row execute function public.clients_slug_trg();

-- preenche os clientes que já existem (mais antigos ficam com o nome sem número)
do $$
declare r record;
begin
  for r in select id, name, handle from public.clients where slug is null order by created_at loop
    update public.clients set slug = public.free_client_slug(coalesce(nullif(r.handle, ''), r.name), r.id) where id = r.id;
  end loop;
end $$;

alter table public.clients alter column slug set not null;
create unique index if not exists clients_slug_key on public.clients (slug);
alter table public.clients drop constraint if exists clients_slug_format;
alter table public.clients add constraint clients_slug_format check (slug ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$');

-- Página pública do link fixo: dados do cliente e as entregas já enviadas (nunca rascunhos,
-- a não ser para a equipe da agência logada). Cada entrega abre pelo token dela, então
-- aprovar, ajustar e o simulador seguem usando as funções que já existem.
create or replace function public.get_client_portal(slug text) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'client', jsonb_build_object('name', c.name, 'handle', c.handle, 'color', c.color, 'avatar_url', c.avatar_url),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object(
        'token', d.public_token, 'title', d.title, 'status', d.status, 'sent_at', d.sent_at)
        order by d.created_at desc)
      from public.deliveries d
      where d.client_id = c.id and (d.status <> 'rascunho' or public.owns_client(c.id))), '[]'::jsonb)
  )
  from public.clients c
  where c.slug = lower(get_client_portal.slug)
$$;

revoke all on function public.get_client_portal(text) from public;
grant execute on function public.get_client_portal(text) to anon, authenticated;
revoke all on function public.free_client_slug(text, uuid) from public, anon;
