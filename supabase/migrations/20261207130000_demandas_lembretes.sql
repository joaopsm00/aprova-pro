-- Lembretes de prazo das demandas (roda a cada 15 min pelo pg_cron).
-- Avisa cada responsável uma vez por prazo: 24 h antes, 1 h antes (só com horário) e quando atrasa.
-- Mudou o prazo? Os avisos valem de novo para a nova data.

create index if not exists notifications_task_kind_idx on public.notifications(task_id, user_id, kind);

create or replace function public.task_reminders() returns int
language plpgsql security definer set search_path = public
as $$
declare n int := 0; k int;
begin
  -- 24 h antes
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select a.user_id, 'due_soon', 'Prazo amanhã: ' || t.title,
    'Vence ' || to_char(t.due_at at time zone 'America/Sao_Paulo', case when t.due_has_time then 'DD/MM "às" HH24:MI' else 'DD/MM' end),
    '/demandas?d=' || t.id, t.id
  from public.tasks t
  join public.task_assignees a on a.task_id = t.id
  join public.task_columns c on c.id = t.column_id
  where c.role is distinct from 'concluido'
    and t.due_at is not null
    and t.due_at > now() + interval '1 hour' and t.due_at <= now() + interval '24 hours'
    and not exists (select 1 from public.notifications x where x.task_id = t.id and x.user_id = a.user_id and x.kind = 'due_soon' and x.created_at > t.due_at - interval '2 days');
  get diagnostics k = row_count; n := n + k;

  -- 1 h antes (captação, reunião: demandas com horário)
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select a.user_id, 'due_1h', 'Daqui a pouco: ' || t.title,
    'Às ' || to_char(t.due_at at time zone 'America/Sao_Paulo', 'HH24:MI'), '/demandas?d=' || t.id, t.id
  from public.tasks t
  join public.task_assignees a on a.task_id = t.id
  join public.task_columns c on c.id = t.column_id
  where c.role is distinct from 'concluido' and t.due_has_time
    and t.due_at > now() and t.due_at <= now() + interval '1 hour'
    and not exists (select 1 from public.notifications x where x.task_id = t.id and x.user_id = a.user_id and x.kind = 'due_1h' and x.created_at > t.due_at - interval '2 hours');
  get diagnostics k = row_count; n := n + k;

  -- atrasou (sem horário: vence no fim do dia em São Paulo)
  insert into public.notifications(user_id, kind, title, body, href, task_id)
  select a.user_id, 'late', 'Atrasada: ' || t.title,
    'Venceu ' || to_char(t.due_at at time zone 'America/Sao_Paulo', case when t.due_has_time then 'DD/MM "às" HH24:MI' else 'DD/MM' end),
    '/demandas?d=' || t.id, t.id
  from public.tasks t
  join public.task_assignees a on a.task_id = t.id
  join public.task_columns c on c.id = t.column_id
  where c.role is distinct from 'concluido' and t.due_at is not null
    and case when t.due_has_time then t.due_at < now()
             else (t.due_at at time zone 'America/Sao_Paulo')::date < (now() at time zone 'America/Sao_Paulo')::date end
    and t.due_at > now() - interval '30 days'
    and not exists (select 1 from public.notifications x where x.task_id = t.id and x.user_id = a.user_id and x.kind = 'late' and x.created_at > t.due_at - interval '1 day');
  get diagnostics k = row_count; n := n + k;

  return n;
end $$;
revoke execute on function public.task_reminders() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('demandas-lembretes') where exists (select 1 from cron.job where jobname = 'demandas-lembretes');
    perform cron.schedule('demandas-lembretes', '*/15 * * * *', 'select public.task_reminders()');
  end if;
end $$;
