-- Conecta Ativos · Equipe de inventário (quem coleta pelo app sem ser vendedora)
-- Rodar depois do 0021_inventario.sql. Seguro para rodar de novo.

create table if not exists public.inventario_equipe (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  email text not null,
  telefone text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.inventario_equipe enable row level security;
-- Sem políticas: só o servidor (service role) lê e grava.

-- Quem da equipe pode coletar em cada inventário (administradora e vendedoras veem todos).
alter table public.inventarios add column if not exists equipe uuid[] not null default '{}';
create index if not exists inventarios_equipe_idx on public.inventarios using gin (equipe);
