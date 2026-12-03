-- Inventário de fábrica (03/12/2026): coleta rápida no celular (fotos + fala), IA preenche, precificação na mesa.
-- Só o servidor lê e grava (RLS ligado, sem políticas).
CREATE TABLE IF NOT EXISTS public.inventarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  empresa text,
  contato_id uuid REFERENCES public.contatos(id) ON DELETE SET NULL,
  endereco text,
  cidade text,
  estado text,
  data_visita date,
  status text NOT NULL DEFAULT 'coletando' CHECK (status IN ('coletando', 'precificando', 'concluido')),
  observacoes text,
  criado_por text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.inventarios ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.inventario_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventario_id uuid NOT NULL REFERENCES public.inventarios(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.inventario_areas ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.inventario_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventario_id uuid NOT NULL REFERENCES public.inventarios(id) ON DELETE CASCADE,
  area_id uuid REFERENCES public.inventario_areas(id) ON DELETE SET NULL,
  numero integer NOT NULL,
  status text NOT NULL DEFAULT 'processando' CHECK (status IN ('processando', 'conferir', 'pronto')),
  titulo text,
  tipo text,
  fabricante text,
  modelo text,
  numero_serie text,
  ano text,
  capacidade text,
  potencia text,
  tensao text,
  material text,
  estado text,
  condicao text,
  quantidade integer NOT NULL DEFAULT 1,
  observacoes text,
  fala text,
  audio_path text,
  fotos text[] NOT NULL DEFAULT '{}',
  conferir text[] NOT NULL DEFAULT '{}',
  ia jsonb,
  ia_erro text,
  valor_compra numeric,
  valor_venda numeric,
  fonte_preco text,
  equipment_id uuid,
  criado_por text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inventario_id, numero)
);
CREATE INDEX IF NOT EXISTS inventario_itens_inv ON public.inventario_itens (inventario_id, numero DESC);
ALTER TABLE public.inventario_itens ENABLE ROW LEVEL SECURITY;

-- Fotos e áudios do inventário: bucket privado (o painel gera links temporários).
INSERT INTO storage.buckets (id, name, public) VALUES ('inventario', 'inventario', false)
ON CONFLICT (id) DO NOTHING;

-- Segredos do painel (ex.: chave da IA). Só o servidor lê; o painel nunca mostra o valor.
CREATE TABLE IF NOT EXISTS public.config_segredos (
  chave text PRIMARY KEY,
  valor text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.config_segredos ENABLE ROW LEVEL SECURITY;

SELECT 'ok' AS resultado;
