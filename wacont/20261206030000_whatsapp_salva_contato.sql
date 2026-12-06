-- WhatsApp: todo número novo que manda mensagem (ao vivo, não o histórico) entra na Base (contatos), carteira Marina.
-- Já aplicada no Supabase em 05/12/2026. Chave do telefone = DDD + 8 últimos dígitos (ignora +55 e o 9 extra).
create or replace function public.chave_telefone(t text) returns text language sql immutable as $$
  select case when length(d) >= 10 then substr(d, 1, 2) || right(d, 8) else null end
  from (select case when length(x) in (12, 13) and left(x, 2) = '55' then substr(x, 3) else x end d
        from (select regexp_replace(coalesce(t, ''), '\D', '', 'g') x) a) b
$$;

create or replace function public.whatsapp_salvar_contato() returns trigger
language plpgsql security definer set search_path = public as $$
declare d text; k text; tel text;
begin
  if new.direcao <> 'entrada' or coalesce(new.origem, '') <> 'webhook' then return new; end if;
  k := chave_telefone(new.telefone);
  if k is null then return new; end if;
  if exists (select 1 from contatos where chave_telefone(telefone) = k)
     or exists (select 1 from clientes where chave_telefone(telefone) = k) then return new; end if;
  d := regexp_replace(coalesce(new.telefone, ''), '\D', '', 'g');
  if left(d, 2) = '55' and length(d) = 12 and substr(d, 5, 1) in ('6', '7', '8', '9') then d := substr(d, 1, 4) || '9' || substr(d, 5); end if;
  if left(d, 2) = '55' and length(d) in (12, 13) then
    tel := '(' || substr(d, 3, 2) || ') ' || case when length(d) = 13 then substr(d, 5, 5) || '-' || substr(d, 10) else substr(d, 5, 4) || '-' || substr(d, 9) end;
  else
    tel := '+' || d;
  end if;
  insert into contatos (nome, telefone, carteira, observacoes)
  values (coalesce(nullif(trim(new.nome_perfil), ''), 'WhatsApp ' || tel), tel, 'marina',
          'Entrou pelo WhatsApp em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || '. Completar empresa e cidade.');
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists whatsapp_salvar_contato on public.whatsapp_mensagens;
create trigger whatsapp_salvar_contato after insert on public.whatsapp_mensagens
  for each row execute function public.whatsapp_salvar_contato();
