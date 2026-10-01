-- jornada_servicos — a jornada do cliente entre serviços: depois de cada atendimento,
-- qual serviço o MESMO cliente faz na visita seguinte (em qualquer unidade).
--
-- Uma linha por LIGAÇÃO "serviço de antes → serviço seguinte", com os atributos dos
-- dois nós (família, atendimentos, descrição): é o formato do estilo graph.network,
-- declarado no catálogo semantic/jornada.yaml (`node:` em origem e destino).
--
-- É rede DIRIGIDA entre o MESMO conjunto (serviços dos dois lados), e o que entra num
-- nó não soma o que sai (a primeira e a última visita de cada cliente não têm par):
-- por isso graph.network, não sankey. Repetir o mesmo serviço não vira ligação (o
-- grafo não desenha laço) — a taxa de repetição fica na descrição do nó.
--
-- O nome do cliente só é lido aqui dentro para encadear as visitas; a view entrega
-- apenas contagens por serviço.
CREATE OR REPLACE VIEW jornada_servicos AS
WITH visitas AS (
  SELECT servico,
         lead(servico) OVER (PARTITION BY cliente ORDER BY data, atendimento_id) AS seguinte
  FROM comissoes
),
nos AS (
  SELECT c.servico,
         CASE WHEN c.servico = 'Barba' THEN 'Barba'
              WHEN c.servico = 'Manicure' THEN 'Unhas'
              ELSE 'Cabelo' END                                   AS familia,
         count(*)                                                 AS atendimentos,
         avg(c.valor)                                             AS ticket
  FROM comissoes c
  GROUP BY 1
),
repeticao AS (
  SELECT servico,
         count(*) FILTER (WHERE seguinte = servico)               AS repete,
         count(*) FILTER (WHERE seguinte IS NOT NULL)             AS com_retorno
  FROM visitas
  GROUP BY 1
),
detalhe AS (
  SELECT n.servico, n.familia, n.atendimentos,
         n.atendimentos || ' atendimentos, ticket médio R$ '
           || translate(format('{:.2f}', n.ticket), '.', ',') || '. Dos '
           || r.com_retorno || ' retornos de quem fez ' || n.servico || ', '
           || CAST(round(100.0 * r.repete / r.com_retorno) AS INTEGER) || '% repetiram o mesmo serviço.' AS detalhe
  FROM nos n
  JOIN repeticao r USING (servico)
)
SELECT v.servico      AS origem,
       o.familia      AS origem_familia,
       o.atendimentos AS origem_atendimentos,
       o.detalhe      AS origem_detalhe,
       v.seguinte     AS destino,
       d.familia      AS destino_familia,
       d.atendimentos AS destino_atendimentos,
       d.detalhe      AS destino_detalhe,
       count(*)       AS retornos
FROM visitas v
JOIN detalhe o ON o.servico = v.servico
JOIN detalhe d ON d.servico = v.seguinte
WHERE v.seguinte IS NOT NULL AND v.seguinte <> v.servico
GROUP BY ALL;
