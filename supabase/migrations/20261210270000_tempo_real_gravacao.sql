-- Agenda de gravação ao vivo: reservas e confirmações aparecem sem recarregar a página.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'recording_slots') then
    alter publication supabase_realtime add table public.recording_slots;
  end if;
end $$;
