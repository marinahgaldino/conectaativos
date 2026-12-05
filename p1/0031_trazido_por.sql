-- Quem trouxe o cliente (comissão: 38% vendeu · 45% trouxe e vendeu · 7% trouxe, outra vendeu; teto 45%).
alter table public.clientes
  add column if not exists trazido_por text references public.vendedoras(slug) on delete set null;

-- Repasses fixos antigos (ex.: 40%) guardados antes de passar para a regra nova.
create table if not exists public.prospeccao_repasse_antigo as
  select equipment_id, repasse_pct, now() as guardado_em from public.prospeccao_anuncios where repasse_pct is not null;
alter table public.prospeccao_repasse_antigo enable row level security;
drop policy if exists "admin repasse antigo" on public.prospeccao_repasse_antigo;
create policy "admin repasse antigo" on public.prospeccao_repasse_antigo for all to authenticated
  using (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false))
  with check (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false));
update public.prospeccao_anuncios set repasse_pct = null where repasse_pct is not null;

-- Luciano (Ferramentaria Caxambu) veio pela Fabia.
update public.clientes set trazido_por = 'fabia' where nome ilike '%caxambu%';
select nome, trazido_por from public.clientes where trazido_por is not null;
