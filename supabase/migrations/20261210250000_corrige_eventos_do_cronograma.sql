-- O link do cliente não conseguia aprovar nem pedir ajuste no cronograma:
-- review_plan/approve_plan gravam client_events com kind plan_*, mas a checagem
-- da tabela só aceitava os tipos da aprovação final. Amplia a lista.
alter table public.client_events drop constraint if exists client_events_kind_check;
alter table public.client_events add constraint client_events_kind_check
  check (kind in ('view', 'approve', 'approve_all', 'adjust', 'undo',
                  'plan_approve', 'plan_approve_all', 'plan_adjust', 'plan_undo'));
