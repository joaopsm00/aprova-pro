-- Demandas não carregava: com tasks.stage_post_id também apontando para posts, a busca
-- "post:posts(...)" ficou ambígua (duas ligações tasks→posts). Tira a chave estrangeira
-- de stage_post_id e mantém o "apagar junto" com um gatilho.
alter table public.tasks drop constraint if exists tasks_stage_post_id_fkey;

create or replace function public.posts_delete_stage_tasks() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.tasks where stage_post_id = old.id;
  return old;
end $$;
revoke all on function public.posts_delete_stage_tasks() from public, anon, authenticated;
drop trigger if exists posts_delete_stage_tasks on public.posts;
create trigger posts_delete_stage_tasks before delete on public.posts
  for each row execute function public.posts_delete_stage_tasks();
