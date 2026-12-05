-- Confirmação de disponibilidade pelos donos (link com token, lembrete a cada 15 dias).

alter table public.clientes
  add column if not exists lembrete_disponibilidade boolean not null default true,
  add column if not exists lembrete_desde timestamptz not null default now();

create table if not exists public.disponibilidade_pedidos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  origem text not null default 'manual',          -- manual | automatico
  enviado_em timestamptz not null default now(),
  envio_status text not null default 'pendente',   -- pendente | enviado | falhou
  envio_erro text,
  respondido_em timestamptz,
  criado_por uuid
);
create index if not exists disponibilidade_pedidos_cliente on public.disponibilidade_pedidos (cliente_id, enviado_em desc);

create table if not exists public.disponibilidade_respostas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.disponibilidade_pedidos(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  equipment_id uuid not null references public.equipments(id) on delete cascade,
  resposta text not null check (resposta in ('disponivel', 'vendido')),
  anterior jsonb,                 -- como o anúncio estava antes (para Desfazer)
  desfeito_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists disponibilidade_respostas_cliente on public.disponibilidade_respostas (cliente_id, created_at desc);
create index if not exists disponibilidade_respostas_equip on public.disponibilidade_respostas (equipment_id, created_at desc);

alter table public.disponibilidade_pedidos enable row level security;
alter table public.disponibilidade_respostas enable row level security;

drop policy if exists "admin pedidos" on public.disponibilidade_pedidos;
create policy "admin pedidos" on public.disponibilidade_pedidos for all to authenticated
  using (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false)) with check (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false));
drop policy if exists "admin respostas" on public.disponibilidade_respostas;
create policy "admin respostas" on public.disponibilidade_respostas for all to authenticated
  using (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false)) with check (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false));
