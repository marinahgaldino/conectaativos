-- Negociações (CRM das vendedoras): cada empresa da Prospecção é uma negociação.
-- Etapa vazia = vem do "contatado" (a_contatar / contatado). Data de retorno vira tarefa (tarefas.prospeccao_id).
alter table public.prospeccao
  add column if not exists etapa text check (etapa in ('a_contatar','contatado','interessado','proposta','vendido','perdido')),
  add column if not exists etapa_em timestamptz,
  add column if not exists retorno_em date;

alter table public.tarefas
  add column if not exists prospeccao_id uuid references public.prospeccao(id) on delete cascade;

create unique index if not exists tarefas_prospeccao_aberta
  on public.tarefas (prospeccao_id) where prospeccao_id is not null and feito_em is null;
