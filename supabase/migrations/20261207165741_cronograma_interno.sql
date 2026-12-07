-- Já aplicada em produção em 7/dez (registrada aqui para o histórico ficar completo).
alter table public.posts add column if not exists brief jsonb;
alter table public.posts drop constraint if exists posts_brief_check;
alter table public.posts add constraint posts_brief_check
  check (brief is null or (jsonb_typeof(brief) = 'object' and octet_length(brief::text) <= 20000));
alter table public.posts drop constraint if exists posts_script_len;
alter table public.posts add constraint posts_script_len
  check (script is null or char_length(script) <= 20000) not valid;
