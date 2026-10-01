# De cada 10 retornos, 8 trocam de serviço — e o Corte é o maior ponto de partida

Para qual serviço o mesmo cliente vai na visita seguinte, em qualquer unidade.

**Como ler.** Cada seta vai do serviço de uma visita para o serviço da visita
seguinte do mesmo cliente. Tamanho do nó = atendimentos do serviço; espessura da
seta = quantas vezes a troca aconteceu; cor = família (Cabelo, Unhas, Barba).
**Clique num serviço** para isolar as trocas dele; o painel mostra os números e
quanto o serviço é repetido.

**Observado.** Os 390 clientes com mais de uma visita somam 948 retornos; em 769
(81%) o serviço seguinte é outro. Dessas 769 trocas, 180 (23%) começam num Corte,
o serviço mais feito da rede (345 de 1.338 atendimentos, 26%). As trocas mais
comuns são Corte → Manicure (49), Escova → Corte (47) e Corte → Coloração (43).

**Hipótese.** Nesta rede fictícia, cada serviço manda trocas para os outros mais
ou menos na proporção do volume deles: nenhuma ligação se destaca muito acima do
esperado.

**Implicação.** Num dado real, o que pede ação é a troca muito acima do volume — um
serviço que "puxa" outro sugere pacote ou agenda casada entre os dois.

## Do Corte saem 180 das 769 trocas de serviço; a mais comum é Corte → Manicure (49)

<!-- viewblock v1 {"v":1,"id":"vb_jornada_grafo","source":{"kind":"semantic","name":"jornada"},"catalogHash":"3635a338","queries":[{"name":"vb_jornada_grafo","sql":null}],"dims":[{"dim":"origem","alias":"origem","column":"origem","table":"jornada_servicos","label":"Serviço de antes","node":{"label":"origem","group":"origem_familia","value":"origem_atendimentos","detail":"origem_detalhe"}},{"dim":"destino","alias":"destino","column":"destino","table":"jornada_servicos","label":"Serviço seguinte","node":{"label":"destino","group":"destino_familia","value":"destino_atendimentos","detail":"destino_detalhe"}}],"metrics":[{"name":"retornos","alias":"retornos","label":"Trocas de serviço","fmt":"num0"}],"filters":[],"limit":1000,"params":[],"style":"graph.network","children":[]} -->

```sql vb_jornada_grafo
-- semantic: jornada@3635a338
with base as (
  select "origem", "origem_familia", "origem_atendimentos", "origem_detalhe", "destino", "destino_familia", "destino_atendimentos", "destino_detalhe", sum("retornos") as "retornos"
  from "jornada_servicos"
  group by 1, 2, 3, 4, 5, 6, 7, 8
)
select "origem", "origem_familia", "origem_atendimentos", "origem_detalhe", "destino", "destino_familia", "destino_atendimentos", "destino_detalhe", "retornos"
from base
order by "retornos" desc
limit 1000
```

<RelationGraph data={vb_jornada_grafo} source=origem target=destino edgeValue=retornos sourceLabel=origem sourceGroup=origem_familia sourceValue=origem_atendimentos sourceDetail=origem_detalhe targetLabel=destino targetGroup=destino_familia targetValue=destino_atendimentos targetDetail=destino_detalhe fmt=num0/>

<!-- /viewblock -->

## Todas as trocas de serviço, da mais frequente para a menos

<!-- viewblock v1 {"v":1,"id":"vb_jornada_ligacoes","source":{"kind":"semantic","name":"jornada"},"catalogHash":"3635a338","queries":[{"name":"vb_jornada_ligacoes","sql":null}],"dims":[{"dim":"origem","alias":"origem","column":"origem","table":"jornada_servicos","label":"Serviço de antes","extras":[{"column":"origem_familia","title":"Família"}]},{"dim":"destino","alias":"destino","column":"destino","table":"jornada_servicos","label":"Serviço seguinte","extras":[{"column":"destino_familia","title":"Família"}]}],"metrics":[{"name":"retornos","alias":"retornos","label":"Trocas de serviço","fmt":"num0"}],"filters":[],"limit":1000,"params":[],"style":"tabular","table":{"search":true,"rows":15},"children":[]} -->

```sql vb_jornada_ligacoes
-- semantic: jornada@3635a338
with base as (
  select "origem", "origem_familia", "origem_atendimentos", "origem_detalhe", "destino", "destino_familia", "destino_atendimentos", "destino_detalhe", sum("retornos") as "retornos"
  from "jornada_servicos"
  group by 1, 2, 3, 4, 5, 6, 7, 8
)
select "origem", "origem_familia", "origem_atendimentos", "origem_detalhe", "destino", "destino_familia", "destino_atendimentos", "destino_detalhe", "retornos"
from base
order by "retornos" desc
limit 1000
```

<DataTable data={vb_jornada_ligacoes} search=true rows=15>
  <Column id=origem title="Serviço de antes"/>
  <Column id=origem_familia title="Família"/>
  <Column id=destino title="Serviço seguinte"/>
  <Column id=destino_familia title="Família"/>
  <Column id=retornos title="Trocas de serviço" fmt=num0/>
</DataTable>

<!-- /viewblock -->
