-- Vendas automáticas (CRM parte 5): Negociação arrastada para "Vendido" cria a venda "a confirmar".
-- A administradora confere o valor e confirma; só então aparece nas comissões das vendedoras.
alter table public.vendas
  add column if not exists status text not null default 'confirmada' check (status in ('a_confirmar','confirmada')),
  add column if not exists trazido_por text,
  add column if not exists comissao_captacao numeric,
  add column if not exists prospeccao_id uuid references public.prospeccao(id) on delete set null;
