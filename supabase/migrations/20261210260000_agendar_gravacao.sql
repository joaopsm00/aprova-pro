-- Agenda de gravação única da agência.
-- A equipe abre horários por filmmaker; o cliente, pelo link do cronograma aprovado,
-- escolhe um horário livre. O horário some para os outros clientes na hora e o mesmo
-- filmmaker não pode ter dois horários sobrepostos. A equipe confirma ou libera.

alter table public.agency add column if not exists whatsapp text;
alter table public.agency drop constraint if exists agency_whatsapp_check;
alter table public.agency add constraint agency_whatsapp_check check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$');

create table if not exists public.recording_slots (
  id uuid primary key default gen_random_uuid(),
  agency_id int not null default public.my_agency() references public.agency(id) on delete cascade,
  filmmaker uuid not null references public.members(user_id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  place text check (place is null or char_length(place) <= 120),
  status text not null default 'livre' check (status in ('livre', 'reservado', 'confirmado')),
  delivery_id uuid references public.deliveries(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  booked_by text check (booked_by is null or char_length(booked_by) <= 80),
  booked_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint recording_slots_range check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours')
);
create index if not exists recording_slots_agency_time on public.recording_slots(agency_id, starts_at);
create index if not exists recording_slots_delivery on public.recording_slots(delivery_id);

-- horário sem entrega é livre; o filmmaker é da mesma agência; sem sobreposição por filmmaker
create or replace function public.recording_slots_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.delivery_id is null then
    new.status := 'livre'; new.client_id := null; new.booked_by := null; new.booked_at := null; new.note := null;
  elsif new.status = 'livre' then
    new.status := 'reservado';
  end if;
  if not exists (select 1 from public.members m where m.user_id = new.filmmaker and m.agency_id = new.agency_id) then
    raise exception 'Filmmaker não é da equipe.';
  end if;
  if tg_op = 'INSERT' or new.starts_at <> old.starts_at or new.ends_at <> old.ends_at or new.filmmaker <> old.filmmaker then
    perform pg_advisory_xact_lock(hashtext('recording:' || new.filmmaker::text));
    if exists (select 1 from public.recording_slots s where s.filmmaker = new.filmmaker and s.id <> new.id
               and s.starts_at < new.ends_at and new.starts_at < s.ends_at) then
      raise exception 'Esse filmmaker já tem um horário que se sobrepõe (%).',
        to_char(new.starts_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists recording_slots_guard on public.recording_slots;
create trigger recording_slots_guard before insert or update on public.recording_slots
  for each row execute function public.recording_slots_guard();

alter table public.recording_slots enable row level security;
drop policy if exists agencia_tudo on public.recording_slots;
create policy agencia_tudo on public.recording_slots for all to authenticated
  using (agency_id = public.my_agency()) with check (agency_id = public.my_agency());
revoke all on public.recording_slots from anon, authenticated;
grant select, insert, update, delete on public.recording_slots to authenticated;

-- avisa a equipe (todos da agência) sobre uma reserva ou cancelamento feito pelo cliente
create or replace function public.recording_notify(s public.recording_slots, d public.deliveries, title text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications(user_id, kind, title, body, href)
  select m.user_id, 'recording', title,
    c.name || ' · ' || to_char(s.starts_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' com '
      || coalesce(nullif(f.name, ''), split_part(f.email, '@', 1)),
    '/gravacoes'
  from public.members m
  join public.clients c on c.id = d.client_id and c.agency_id = m.agency_id
  join public.members f on f.user_id = s.filmmaker;
$$;

-- o cliente escolhe um horário livre (troca o anterior se ainda não foi confirmado)
create or replace function public.book_recording(token text, slot uuid, note text default null, who text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.deliveries; ag int; s public.recording_slots;
begin
  select * into d from public.deliveries where public_token = token and plan_status = 'aprovado';
  if not found then raise exception 'cronograma não encontrado'; end if;
  select c.agency_id into ag from public.clients c where c.id = d.client_id;
  if exists (select 1 from public.recording_slots where delivery_id = d.id and status = 'confirmado') then
    raise exception 'a gravação já foi confirmada; fale com a equipe para mudar';
  end if;
  update public.recording_slots set delivery_id = null where delivery_id = d.id and status = 'reservado' and id <> slot;
  update public.recording_slots set delivery_id = d.id, client_id = d.client_id, status = 'reservado',
    booked_by = nullif(left(trim(who), 80), ''), booked_at = now(), note = nullif(left(trim(book_recording.note), 500), '')
  where id = slot and agency_id = ag and delivery_id is null and starts_at > now() + interval '2 hours'
  returning * into s;
  if not found then raise exception 'esse horário não está mais livre'; end if;
  perform public.recording_notify(s, d, coalesce(nullif(trim(who), ''), 'O cliente') || ' reservou um horário de gravação');
  return jsonb_build_object('ok', true);
end $$;

-- o cliente desiste do horário reservado (antes da confirmação)
create or replace function public.cancel_recording(token text, who text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.deliveries; s public.recording_slots;
begin
  select * into d from public.deliveries where public_token = token;
  if not found then raise exception 'cronograma não encontrado'; end if;
  select * into s from public.recording_slots where delivery_id = d.id and status = 'reservado' limit 1;
  if not found then raise exception 'nenhum horário reservado'; end if;
  update public.recording_slots set delivery_id = null where id = s.id;
  perform public.recording_notify(s, d, coalesce(nullif(trim(who), ''), 'O cliente') || ' cancelou o horário de gravação');
  return jsonb_build_object('ok', true);
end $$;

-- leitura pública: WhatsApp da agência, o horário desta entrega e os horários livres (sem nomes)
create or replace function public.get_public_recording(token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'whatsapp', a.whatsapp,
    'booked', (select jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'place', s.place, 'status', s.status)
               from public.recording_slots s where s.delivery_id = d.id order by s.starts_at limit 1),
    'free', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'ends_at', x.ends_at, 'place', x.place) order by x.starts_at)
               from (select distinct on (s.starts_at, s.ends_at, coalesce(s.place, '')) s.*
                     from public.recording_slots s
                     where s.agency_id = a.id and s.delivery_id is null
                       and s.starts_at > now() + interval '2 hours' and s.starts_at < now() + interval '60 days'
                     order by s.starts_at, s.ends_at, coalesce(s.place, ''), s.id) x), '[]'::jsonb))
  from public.deliveries d
  join public.clients c on c.id = d.client_id
  join public.agency a on a.id = c.agency_id
  where d.public_token = token;
$$;

revoke all on function public.recording_slots_guard() from public, anon, authenticated;
revoke all on function public.recording_notify(public.recording_slots, public.deliveries, text) from public, anon, authenticated;
revoke all on function public.book_recording(text, uuid, text, text) from public;
revoke all on function public.cancel_recording(text, text) from public;
revoke all on function public.get_public_recording(text) from public;
grant execute on function public.book_recording(text, uuid, text, text) to anon, authenticated;
grant execute on function public.cancel_recording(text, text) to anon, authenticated;
grant execute on function public.get_public_recording(text) to anon, authenticated;
