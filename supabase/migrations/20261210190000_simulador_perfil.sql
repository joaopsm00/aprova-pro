-- Simulador de Perfil: cabeçalho do Instagram preenchido à mão e ordem visual da grade.
-- A ordem visual é só da prévia: não altera scheduled_at, agendamentos nem nada da publicação.
-- Só adiciona uma coluna; o RLS de clients (agencia_tudo) já protege o acesso.
alter table public.clients add column if not exists profile_sim jsonb not null default '{}'::jsonb;

comment on column public.clients.profile_sim is
  'Simulador de Perfil: {name, photo, category, bio, link, order[]}. order = ids dos posts na ordem visual (não muda datas).';
