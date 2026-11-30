# Componentes customizados do Studio Console para Evidence.dev

Portes Svelte dos componentes que o Studio Console tem e o Evidence core não tem.
O linter de compatibilidade do console (`shared/evidenceLint.js`) aponta para esta
pasta quando uma página usa um deles.

Alvo: o Evidence **legado** — `@evidence-dev/evidence` 40.1.8 (Svelte 4,
DuckDB-WASM), ramo `legacy` do template oficial. O Evidence Core novo (Markdoc)
não aceita componentes Svelte.

| componente | o que é | motor (de `shared/`) |
|---|---|---|
| `RelationGraph` | grafo de relações: camadas ou rede, clique isola, painel | `relationGraph.js` |
| `CollaborationGraph` | rede de colaboração — invólucro do RelationGraph | `relationGraph.js` |
| `ConnectionMap` | arcos entre pontos geográficos (mundo ou Brasil) | `mapOption.js` |
| `Treemap` | composição em retângulos, 1 ou 2 níveis | `chartOption.js` + `smallMultiples.js` |
| `RangeChart` | faixa (mínimo · centro · máximo) por categoria | `chartOption.js` + `smallMultiples.js` |
| `DumbbellChart` | halteres: quanto cada um mudou entre dois pontos | `chartOption.js` + `smallMultiples.js` |
| `DensityChart` | dispersão de muitos pontos como grade de densidade (a query é a da grade) | `chartOption.js` + `smallMultiples.js` |
| `Repeat` | pequenos múltiplos com escala comum, ou tabelas por grupo | `smallMultiples.js` + `chartOption.js` |

## Instalação

Copie para `<projeto-evidence>/components/`, todos na mesma pasta: os `.svelte`
que for usar, o helper **`studioEvidence.js`** (desta pasta) e, de `shared/`,
`format.js`, `designTokens.js` e o motor de cada componente (tabela acima).
Copiar todos os seis motores de uma vez não faz mal.

O ConnectionMap também precisa dos contornos em `<projeto-evidence>/static/maps/`:
`web/public/maps/brazil.geo.json` e `world.geo.json` (servidos em `/maps/…`; outro
caminho, use a prop `mapsBase`).

O ECharts já vem com os componentes do Evidence (5.6.0, a mesma versão do console).
Recopie os `.js` sempre que o console mudar: os portes importam o motor, não uma
cópia dele.

## Uso no markdown do Evidence

As mesmas props do console — com a query **entre chaves** (sem elas o Evidence
passa o texto do nome, não o resultado):

```markdown
<RelationGraph data={arestas} source=origem target=destino edgeValue=valor
  sourceLabel=origem sourceGroup=origem_grupo sourceLayer=origem_camada
  targetLabel=destino targetGroup=destino_grupo targetLayer=destino_camada fmt="R$#,##0.0"/>

<CollaborationGraph nodes={rede_nodes} edges={rede_edges} nodeId=id nodeLabel=label edgeWeight=weight/>

<ConnectionMap data={colab} map=brazil fromName=ies_a fromLat=lat_a fromLon=lon_a
  toName=ies_b toLat=lat_b toLon=lon_b weight=projetos title="Colaboração entre IES"/>

<Treemap data={regiao_servico} x=regiao inner=servico y=faturamento yFmt=brl/>

<RangeChart data={faixa_ticket} x=unidade low=ticket_p25 mid=ticket_mediana high=ticket_p75 yFmt=brl/>

<DumbbellChart data={dois_anos} x=unidade y=faturamento series=ano yFmt=brl/>

<DensityChart data={grade} xFmt=num0 yFmt=num0 log=true xAxisTitle="Acessos" yAxisTitle="Citações"/>

<Repeat data={multiplos} by="regiao" childStyle=graph.bar x=servico y=faturamento maxGroups=12/>
```

O `Repeat` espera a query já particionada e ordenada por grupo (`order by <grupo>,
_rn`) — é o SQL que o estilo `nested` do console compila. A paleta padrão de todos
é a do console (`chartPaletteOf()`); para outra, passe `palette={[...]}`.

## O que os portes fazem que não é óbvio

- **Query do Evidence** (`acompanha`, em `studioEvidence.js`): o resultado chega
  como `Query` (store + Proxy de array) que só carrega depois de `fetch()`. Como o
  `QueryLoad` dos componentes oficiais, o porte chama `fetch()`, assina e redesenha
  quando `dataLoaded`.
- **Props uma a uma, nunca `$$restProps`**: no Svelte 4, um `$:` que lê
  `$$restProps` roda em toda atualização — refaria o layout a cada clique e
  devolveria a seleção ao foco.
- **Tamanho real do gráfico** (grafo): o motor põe os nós em pixels para a escala
  do ECharts ficar 1:1 (senão o nó vira elipse); o porte mede ao montar e a cada
  redimensionamento.
- **ECharts só no navegador**: o gráfico nasce numa ação Svelte (`grafico`, em
  `studioEvidence.js`) ou no `onMount`; a pré-renderização do Evidence nunca o chama.

## Como foi testado

1. `tests/evidencePorts.test.js` (roda no `npx vitest run` do console): compila os
   `.svelte` com o Svelte 4 (zero avisos), monta a instalação acima num DOM (jsdom)
   e exercita cada porte — Query, clique, painel, troca de dados, adaptador, mapa,
   treemap, faixa, múltiplos com escala comum e tabelas com corte. O ECharts é
   dublê. Também exige que cada porte declare toda prop que o motor lê.
2. Projeto Evidence real, em 01/10/2026: template `legacy` (Evidence 40.1.8,
   core-components 5.4.2, Svelte 4.2.19, ECharts 5.6.0), fontes CSV exportadas do
   console, `npm run sources` + `npm run build` sem aviso, páginas conferidas no
   navegador. Grafos: nós redondos e clique de mouse abrindo o painel; mapa: 27 UFs,
   20 arcos e 14 pontos. Treemap, RangeChart e Repeat com os dados da página
   `exemplo/equipe.md`: valores, ordem das categorias, títulos dos painéis e escala
   comum **idênticos** aos do snapshot 📦 do console.

Para reproduzir o item 2: baixe o ramo `legacy` de github.com/evidence-dev/template,
deixe em `package.json`/`evidence.config.yaml` só `core-components`, `csv` e
`duckdb`, instale como acima, ponha CSVs em `sources/<nome>/` (`type: csv`) e rode
`npm install`, `npm run sources` e `npm run build` com
`SEND_ANONYMOUS_USAGE_STATS=no` (o CLI do Evidence manda telemetria anônima por
padrão). Sirva `build/` com qualquer servidor estático.
