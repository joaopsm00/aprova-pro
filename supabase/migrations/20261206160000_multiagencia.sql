-- Multiagência: cada agência vê só os próprios clientes, entregas, posts, equipe e conexões.
-- Os dados que já existem ficam com a agência 1 (ALLIANCE).

-- 1. Agências: deixa de ser linha única
alter table public.agency drop constraint if exists agency_id_check;
create sequence if not exists public.agency_id_seq owned by public.agency.id;
select setval('public.agency_id_seq', greatest((select max(id) from public.agency), 1));
alter table public.agency alter column id set default nextval('public.agency_id_seq');
alter table public.agency add column if not exists created_at timestamptz not null default now();

-- 2. Quem pertence a qual agência
alter table public.members add column if not exists agency_id int references public.agency(id) on delete cascade;
update public.members set agency_id = 1 where agency_id is null;
alter table public.members alter column agency_id set not null;

alter table public.invites add column if not exists agency_id int references public.agency(id) on delete cascade;
update public.invites set agency_id = 1 where agency_id is null;
alter table public.invites alter column agency_id set not null;

alter table public.clients add column if not exists agency_id int references public.agency(id) on delete cascade;
update public.clients set agency_id = 1 where agency_id is null;
alter table public.clients alter column agency_id set not null;
create index if not exists clients_agency_idx on public.clients(agency_id);

-- 3. Funções de apoio (security definer: leem members sem esbarrar no próprio RLS)
create or replace function public.my_agency() returns int
language sql stable security definer set search_path = public
as $$ select agency_id from public.members where user_id = auth.uid() $$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.members where user_id = auth.uid() and role = 'owner') $$;

create or replace function public.owns_client(cid uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.clients c where c.id = cid and c.agency_id = public.my_agency()) $$;

create table if not exists public.platform_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.platform_admins enable row level security;
insert into public.platform_admins(user_id) select user_id from public.members where agency_id = 1 and role = 'owner' on conflict do nothing;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

revoke execute on function public.my_agency(), public.is_owner(), public.owns_client(uuid), public.is_platform_admin() from public, anon;
grant execute on function public.my_agency(), public.is_owner(), public.owns_client(uuid), public.is_platform_admin() to authenticated;

-- inserts do app não mandam agency_id: o banco preenche com a agência de quem está logado
alter table public.clients alter column agency_id set default public.my_agency();
alter table public.invites alter column agency_id set default public.my_agency();

-- 4. Regras de acesso por agência
drop policy if exists equipe_le on public.agency;
drop policy if exists equipe_edita on public.agency;
create policy agencia_le on public.agency for select to authenticated using (id = public.my_agency());
create policy agencia_edita on public.agency for update to authenticated using (id = public.my_agency()) with check (id = public.my_agency());

drop policy if exists equipe_tudo on public.clients;
create policy agencia_tudo on public.clients for all to authenticated
  using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());

drop policy if exists equipe_tudo on public.deliveries;
create policy agencia_tudo on public.deliveries for all to authenticated
  using (public.owns_client(client_id)) with check (public.owns_client(client_id));

drop policy if exists equipe_tudo on public.posts;
create policy agencia_tudo on public.posts for all to authenticated
  using (public.owns_client(client_id)) with check (public.owns_client(client_id));

drop policy if exists equipe_le on public.client_events;
drop policy if exists equipe_apaga on public.client_events;
create policy agencia_le on public.client_events for select to authenticated using (public.owns_client(client_id));
create policy agencia_apaga on public.client_events for delete to authenticated using (public.owns_client(client_id));

drop policy if exists equipe_le on public.instagram_connections;
drop policy if exists equipe_apaga on public.instagram_connections;
drop policy if exists members_read_ig_conn on public.instagram_connections;
drop policy if exists members_del_ig_conn on public.instagram_connections;
create policy agencia_le on public.instagram_connections for select to authenticated using (public.owns_client(client_id));
create policy agencia_apaga on public.instagram_connections for delete to authenticated using (public.owns_client(client_id));

drop policy if exists equipe_le on public.members;
drop policy if exists dono_remove on public.members;
create policy agencia_le on public.members for select to authenticated using (agency_id = public.my_agency());
create policy dono_remove on public.members for delete to authenticated
  using (public.is_owner() and agency_id = public.my_agency() and user_id <> auth.uid());

drop policy if exists equipe_le on public.invites;
drop policy if exists dono_convida on public.invites;
drop policy if exists dono_edita on public.invites;
drop policy if exists dono_desconvida on public.invites;
create policy agencia_le on public.invites for select to authenticated using (agency_id = public.my_agency());
create policy dono_convida on public.invites for insert to authenticated with check (public.is_owner() and agency_id = public.my_agency());
create policy dono_edita on public.invites for update to authenticated
  using (public.is_owner() and agency_id = public.my_agency()) with check (public.is_owner() and agency_id = public.my_agency());
create policy dono_desconvida on public.invites for delete to authenticated using (public.is_owner() and agency_id = public.my_agency());

-- 5. Convite de agência nova (só o administrador da plataforma)
create table if not exists public.agency_invites (
  email text primary key,
  agency_name text not null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.agency_invites enable row level security;
create policy admin_tudo on public.agency_invites for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- 6. Portfólio Meta (BM) de cada agência: token só o servidor lê (sem política = fechado)
create table if not exists public.agency_meta (
  agency_id int primary key references public.agency(id) on delete cascade,
  business_id text,
  business_name text,
  token text not null,
  expires_at timestamptz,
  connected_at timestamptz not null default now(),
  connected_by uuid references auth.users(id) on delete set null
);
alter table public.agency_meta enable row level security;

-- status do portfólio para a tela (nunca devolve o token)
create or replace function public.agency_meta_status() returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce((select jsonb_build_object('connected', true, 'business_id', m.business_id, 'business_name', m.business_name,
    'expires_at', m.expires_at, 'connected_at', m.connected_at)
    from public.agency_meta m where m.agency_id = public.my_agency()), jsonb_build_object('connected', false))
$$;
revoke execute on function public.agency_meta_status() from public, anon;
grant execute on function public.agency_meta_status() to authenticated;

-- 7. Cadastro: convidado entra na agência do convite; convite de agência cria a agência
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
declare inv public.invites; ainv public.agency_invites; aid int;
begin
  select * into inv from public.invites where lower(email) = lower(new.email);
  if found then
    insert into public.members(user_id, email, role, agency_id) values (new.id, new.email, 'member', inv.agency_id);
    delete from public.invites where lower(email) = lower(new.email);
    return new;
  end if;
  select * into ainv from public.agency_invites where lower(email) = lower(new.email);
  if found then
    insert into public.agency(name) values (ainv.agency_name) returning id into aid;
    insert into public.members(user_id, email, role, agency_id) values (new.id, new.email, 'owner', aid);
    delete from public.agency_invites where lower(email) = lower(new.email);
  end if;
  return new;
end $$;

create or replace function public.autoconfirm_team() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.invites where lower(email) = lower(new.email))
     or exists (select 1 from public.agency_invites where lower(email) = lower(new.email)) then
    new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  end if;
  return new;
end $$;

-- 8. Link do cliente com a marca da agência certa
create or replace function public.get_public_delivery(token text) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'delivery', jsonb_build_object('id', d.id, 'title', d.title, 'status', d.status, 'reminders', coalesce(d.reminders, a.reminders), 'sent_at', d.sent_at, 'approved_at', d.approved_at, 'approved_by', d.approved_by),
    'client', jsonb_build_object('name', c.name, 'handle', c.handle, 'color', c.color, 'avatar_url', c.avatar_url),
    'agency', jsonb_build_object('name', a.name, 'logo_url', a.logo_url, 'accent', a.accent),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'kind',p.kind,'number',p.number,'title',p.title,'caption',p.caption,
         'scheduled_at',p.scheduled_at,'video_id',p.video_id,'cover_id',p.cover_id,'media',p.media,'folder_id',p.folder_id,
         'approval',p.approval,'approval_note',p.approval_note)
         order by p.scheduled_at nulls last, p.kind, p.number) from public.posts p where p.delivery_id = d.id), '[]'::jsonb)
  )
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  join public.agency a on a.id = c.agency_id
  where d.public_token = token and (d.status <> 'rascunho' or public.owns_client(c.id))
$$;

-- 9. Tabelas só do servidor: além do RLS sem política, nem permissão de acesso pela API
revoke all on public.agency_meta, public.platform_admins, public.instagram_tokens from anon, authenticated;
