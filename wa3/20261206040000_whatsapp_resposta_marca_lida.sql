-- WhatsApp: respondeu de verdade (pelo celular ou pelo painel) = conversa vista no painel.
-- Mensagens automáticas (saudação do celular, menu do painel, modelos) não contam. Já aplicada em 06/12/2026.
create or replace function public.whatsapp_resposta_humana(m whatsapp_mensagens) returns boolean language sql immutable as $$
  select m.direcao = 'saida'
     and coalesce(m.tipo, 'text') not in ('interactive', 'template')
     and coalesce(m.texto, '') not ilike 'Bem-vindo(a) à Conecta Ativos%'
     and coalesce(m.texto, '') not ilike 'Olá! Aqui é a % Conecta Ativos%'
$$;

create or replace function public.whatsapp_resposta_marca_lida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if whatsapp_resposta_humana(new) and new.em is not null then
    insert into whatsapp_lidas (telefone, lida_em) values (new.telefone, new.em)
    on conflict (telefone) do update set lida_em = greatest(whatsapp_lidas.lida_em, excluded.lida_em);
  end if;
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists whatsapp_resposta_marca_lida on public.whatsapp_mensagens;
create trigger whatsapp_resposta_marca_lida after insert on public.whatsapp_mensagens
  for each row execute function public.whatsapp_resposta_marca_lida();

insert into whatsapp_lidas (telefone, lida_em)
select telefone, max(em) from whatsapp_mensagens m where whatsapp_resposta_humana(m) group by telefone
on conflict (telefone) do update set lida_em = greatest(whatsapp_lidas.lida_em, excluded.lida_em);
