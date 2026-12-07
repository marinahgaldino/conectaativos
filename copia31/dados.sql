with d(id, fab, modelo, ano, setor, preco, cliente, tec, descr) as (values
('318f012a-5ba1-40d9-bcf4-7ecc576bb784'::uuid, 'Delgo', 'DG 2000', 2022, 'Envase e Embalagem', 198000, 180000,
 '{"Módulo de ar limpo":"Fan Filter Unit (FFU) Linter, filtro EPA/HEPA, ventilação ajustável de 0 a 100% e iluminação integrada","Fabricação":"03/2022","Alimentação":"Trifásico 220 V; comando 24 V / 220 V","Potência":"1,3 kW","Pneumática":"7 bar; consumo de ar 30 PCM","Automação":"Painel com CLP e IHM WEG; chave geral Schneider","Peso aproximado":"250 kg"}'::jsonb,
 $t$Envasadora e seladora automática Delgo DG 2000 com módulo de fluxo laminar (Fan Filter Unit Linter) integrado, para envase em atmosfera limpa.

Carrossel rotativo multiestágio com funil dosador e acionamento pneumático. Cabine com proteção em acrílico, de fácil higienização. Indicada para alimentos, cosméticos, farmacêuticos e químicos que exigem atmosfera controlada.

Fabricada em 03/2022, completa e em funcionamento. Retirada e transporte por conta do comprador.$t$),
('348085ae-9288-4935-9af2-a0d41e5f85aa'::uuid, null, null, null, 'Tanques e Equipamentos de Processo', 33000, 30000,
 '{"Capacidade útil":"220 L","Material":"Aço inox sanitário polido","Agitação":"Pá raspadora de parede dupla e haste central misturadora","Acionamento":"Motoredutor trifásico superior","Camisa":"Encamisado para aquecimento, resfriamento indireto e fermentação","Painel":"Controladores digitais de temperatura e temporizador, botão de emergência"}'::jsonb,
 $t$Tanque misturador homogeneizador encamisado de 220 L em aço inox sanitário, com pá raspadora, haste central, motoredutor e painel elétrico com controle de temperatura e tempo.

Indicado para fermentação de iogurtes e laticínios, molhos, bebidas e processos da indústria alimentícia.

Seminovo, em excelente estado, limpo e higienizado. Retirada e transporte por conta do comprador.$t$),
('08a49c33-42c5-4d03-bb0a-d7f87b2ad3d4'::uuid, 'Roboqbo', 'Qbo 15-4', 2021, 'Tanques e Equipamentos de Processo', 374000, 340000,
 '{"Origem":"Itália","Capacidade útil":"Aprox. 15 L","Alimentação":"380 V / 60 Hz, trifásico","Potência":"20 kW","Corrente nominal":"50 A","Rotação":"50 a 3.000 rpm (variável)","Proteção":"IP55","Certificação":"CE","Funções":"Corte, mistura, cozimento, vácuo, emulsão e resfriamento"}'::jsonb,
 $t$Processador cutter industrial Roboqbo Qbo 15-4, fabricado na Itália em 2021. Corta, mistura, cozinha, concentra a vácuo e resfria no mesmo ciclo, com painel touch screen.

Motor de 20 kW com rotação variável de 50 a 3.000 rpm, construção sanitária em aço inox e proteção IP55. Indicado para molhos, pastas, confeitaria, laticínios e gastronomia industrial.

Retirada e transporte por conta do comprador.$t$),
('0f84521e-6af8-413d-809c-4c5056264a64'::uuid, 'SolidSteel', 'SSRF-40L', null, 'Outros equipamentos', 1760, 1600,
 '{"Tipo":"Incubadora refrigerada (BOD)","Tensão":"220 V","Potência":"600 W","Controle":"Controlador digital microprocessado com display LED","Câmara":"Prateleiras aramadas e ventilação forçada"}'::jsonb,
 $t$Incubadora refrigerada de laboratório (BOD) SolidSteel SSRF-40L, com controlador digital de temperatura e circulação de ar forçada.

Indicada para testes de BOD, microbiologia, incubação de amostras e análises de controle de qualidade.

Testada, higienizada e em funcionamento. Retirada e transporte por conta do comprador.$t$)
),
upd as (
  update equipments e set fabricante = d.fab, modelo = d.modelo, ano = d.ano, novo = false, setores = array[d.setor], categoria = 'outro',
    modo_preco = 'preco', preco_min = d.preco, sob_consulta = false, negociavel = true, tecnicos = d.tec, descricao = d.descr,
    cidade = null, estado = 'SP', updated_at = now()
  from d where e.id = d.id returning e.id
),
prec as (
  insert into equipment_precificacao (equipment_id, valor_cliente, updated_at)
  select id, cliente, now() from d
  on conflict (equipment_id) do update set valor_cliente = excluded.valor_cliente, updated_at = now()
  returning equipment_id
),
col as (
  insert into colecoes (nome, slug, descricao, ativa, mostrar_na_home, ordem, estado)
  values ('Equipamentos de indústria de iogurte – SP', 'equipamentos-industria-iogurte-sp',
    'Equipamentos de indústria de iogurte e laticínios em São Paulo: envasadora com fluxo laminar, tanque homogeneizador encamisado, processador cutter Roboqbo e incubadora BOD.',
    false, false, 0, 'SP')
  returning id
),
cc as (insert into cliente_colecoes (cliente_id, colecao_id) select '3c72449c-0518-4e18-be36-d4bb09ed59be'::uuid, id from col returning colecao_id),
ce as (insert into colecao_equipments (colecao_id, equipment_id) select col.id, d.id from col, d returning equipment_id)
select (select count(*) from upd) as anuncios, (select count(*) from prec) as valores, (select count(*) from cc) as projeto, (select count(*) from ce) as itens_no_projeto;
