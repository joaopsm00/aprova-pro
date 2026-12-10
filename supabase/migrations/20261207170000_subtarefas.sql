-- Subtarefas: a demanda de uma etapa (gravação, edição, design, legenda) pertence ao card do post.
alter table public.tasks add column if not exists parent_id uuid references public.tasks(id) on delete cascade;
create index if not exists tasks_parent_idx on public.tasks(parent_id);
grant update (parent_id) on public.tasks to authenticated;

drop policy if exists agencia_tudo on public.tasks;
create policy agencia_tudo on public.tasks for all to authenticated
  using (agency_id = public.my_agency())
  with check (agency_id = public.my_agency() and public.my_column(column_id)
    and (client_id is null or public.owns_client(client_id))
    and (post_id is null or public.my_post(post_id))
    and (delivery_id is null or public.my_delivery(delivery_id))
    and (parent_id is null or public.owns_task(parent_id)));
