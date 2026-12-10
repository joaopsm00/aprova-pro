-- Aprovação de primeira: quantas vezes o cliente pediu ajuste em cada post.
-- Só o banco mexe no contador (gatilho): a equipe não consegue zerar nem inflar a métrica.

alter table public.posts add column if not exists adjust_count int not null default 0;

-- 1. -- histórico: os pedidos de ajuste já registrados (detalhe "REELS 3: observação")
update public.posts p set adjust_count = s.n
from (
  select p2.id, count(*)::int as n
  from public.client_events e
  join public.posts p2 on p2.delivery_id = e.delivery_id
   and e.detail like upper(p2.kind) || ' ' || p2.number || ':%'
  where e.kind = 'adjust'
  group by p2.id
) s
where s.id = p.id;

-- 2. daqui para frente, o gatilho conta
create or replace function public.posts_count_adjust() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.adjust_count := 0;
  else
    new.adjust_count := old.adjust_count
      + case when new.approval = 'ajuste' and old.approval is distinct from 'ajuste' then 1 else 0 end;
  end if;
  return new;
end $$;
revoke execute on function public.posts_count_adjust() from public, anon, authenticated;
drop trigger if exists posts_count_adjust on public.posts;
create trigger posts_count_adjust before insert or update on public.posts for each row execute function public.posts_count_adjust();

