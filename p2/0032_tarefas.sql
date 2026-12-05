-- Tarefas e follow-ups (Marina, Fabia, Gabi). Acesso pelo servidor: cada vendedora vê só as dela; a administradora vê todas.
create table if not exists public.tarefas (
  id uuid primary key default gen_random_uuid(),
  dono text not null check (dono in ('marina', 'fabia', 'gabi')),
  titulo text not null,
  data date,
  tipo text not null default 'tarefa' check (tipo in ('tarefa', 'ligar', 'whatsapp', 'email', 'visita')),
  relacionado text,
  cliente_id uuid references public.clientes(id) on delete set null,
  feito_em timestamptz,
  criado_por uuid,
  created_at timestamptz not null default now()
);
create index if not exists tarefas_dono on public.tarefas (dono, feito_em, data);
alter table public.tarefas enable row level security;
drop policy if exists "admin tarefas" on public.tarefas;
create policy "admin tarefas" on public.tarefas for all to authenticated
  using (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false))
  with check (coalesce(private.has_role(auth.uid(), 'admin'::app_role), false));
