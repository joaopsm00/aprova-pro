-- Cargos da equipe: cada pessoa tem uma função (gestor, atendimento, designer, editor, filmmaker).
-- O app abre cada um no que é dele. Só gestor (ou o dono) muda a marca da agência e os cargos.
alter table public.members add column if not exists cargo text not null default 'gestor';
alter table public.members drop constraint if exists members_cargo_check;
alter table public.members add constraint members_cargo_check
  check (cargo in ('gestor','atendimento','designer','editor','filmmaker'));

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.members where user_id = auth.uid() and (role = 'owner' or cargo = 'gestor')) $$;
revoke execute on function public.is_manager() from public, anon;
grant execute on function public.is_manager() to authenticated;

-- Nome: a própria pessoa ou o gestor. Cargo: só o gestor. O dono continua sempre gestor.
create or replace function public.set_member_profile(p_user uuid, p_name text, p_cargo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  select role into v_role from public.members where user_id = p_user and agency_id = public.my_agency();
  if v_role is null then raise exception 'Pessoa não encontrada na equipe'; end if;
  if p_user <> auth.uid() and not public.is_manager() then raise exception 'Só o gestor muda dados de outra pessoa'; end if;
  if p_cargo is not null and not public.is_manager() then raise exception 'Só o gestor muda cargos'; end if;
  if p_cargo is not null and v_role = 'owner' and p_cargo <> 'gestor' then raise exception 'O dono da conta é sempre gestor'; end if;
  update public.members
     set name = case when p_name is null then name else nullif(btrim(p_name), '') end,
         cargo = coalesce(p_cargo, cargo)
   where user_id = p_user;
end $$;
revoke execute on function public.set_member_profile(uuid, text, text) from public, anon;
grant execute on function public.set_member_profile(uuid, text, text) to authenticated;

-- Marca, lembretes e WhatsApp da agência: só gestor ou dono.
drop policy if exists agencia_edita on public.agency;
create policy agencia_edita on public.agency for update
  using (id = public.my_agency() and public.is_manager())
  with check (id = public.my_agency() and public.is_manager());
