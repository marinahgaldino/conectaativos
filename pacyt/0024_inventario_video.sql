-- Vídeo do item do inventário (vai para o canal do YouTube da Conecta Ativos)
alter table public.inventario_itens
  add column if not exists video_path text,
  add column if not exists video_status text,
  add column if not exists video_youtube_id text,
  add column if not exists video_sessao text,
  add column if not exists video_erro text,
  add column if not exists video_tentar_em timestamptz,
  add column if not exists video_inicio timestamptz;
