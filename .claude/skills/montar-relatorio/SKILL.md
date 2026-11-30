---
name: montar-relatorio
description: Montar páginas/relatórios do Studio Console (Markdown+SQL, View Blocks, fonte semântica) — dialeto, compiladores compartilhados, APIs e verificação nos 3 ambientes. Use ao criar/editar páginas .md de relatório, blocos viewblock ou páginas sobre catálogo semântico.
---

# Montar relatórios no Studio Console

Raiz do app: `studio-console/` (monorepo npm workspaces: `web/` React+Vite, `server/` Express+DuckDB, `shared/` JS puro, `tests/` vitest na RAIZ). Detalhes completos: `README.md` e os guias `GUIA_ARQUITETO.md` / `GUIA_RELATORIOS.md`. As specs normativas (`SPEC_arquitetura_informacao_viewblock.md`, `SPEC_fase3_semantica_nested.md`, `SPEC_fase4_semantica_rica.md`, `SPEC_distribuicao_histograma.md`, `SPEC_ranking_ao_longo_do_tempo.md`, `SPEC_escolha_de_grafico.md`) ficam no workspace de desenvolvimento, um nível acima — não acompanham o repositório publicado; quando não estiverem presentes, o contrato vigente é o CÓDIGO em `shared/` mais os testes.

**Modelo de pedido**: `PROMPT.md` (nesta pasta) tem o gabarito do que um pedido de
relatório precisa trazer, o que eu assumo quando falta campo, e como enunciar a
pergunta para que a escolha do gráfico saia do registro de estilos em vez de vir
pronta no pedido.

## Estrutura de um projeto

```
studio-console/projects/<proj>/
  pages/*.md        # as páginas do relatório (index.md = capa)
  queries/*.sql     # SQL externo referenciado no frontmatter
  sources/          # arquivos de dados → viram views no schema proj_<slug>
  semantic/*.yaml   # catálogos semânticos (opcional)
  project.yaml      # fontes materializadas/mounts (NUNCA segredos)
```

## Dialeto da página (compatível Evidence.dev)

````markdown
---
title: Meu Painel
queries:
  - vendas_uf: vendas_uf.sql     # de queries/
---

## Título livre em Markdown

```sql por_unidade
select unidade, count(distinct atendimento_id) as qtd
from comissoes
where cast(year(data::date) as varchar) like '${inputs.ano.value}'
group by 1 order by 2 desc
```

<Dropdown name=ano data={por_unidade_opts} value=value><DropdownOption value="%" valueLabel="Todos"/></Dropdown>
<BarChart data={por_unidade} x=unidade y=qtd title="Atendimentos por unidade"/>
<DataTable data={por_unidade}><Column id=unidade/><Column id=qtd fmt=num0/></DataTable>
<BigValue data={q} value=col fmt=brl/>
````

**Projeto de referência**: `projects/exemplo` (rede fictícia de salões, dados sintéticos)
tem tudo funcionando — páginas artesanais, catálogo `comissoes` com hierarquia/bins/map/pii
e o relatório spec-driven `reports/painel_da_rede.md`. Use-o como fonte de exemplos reais
em vez de inventar nomes.

- Inputs: `Dropdown` (`${inputs.x.value}` + LIKE), `TextInput` (LIKE plano), `Slider` (`>=`), `DateRange` (`between '${inputs.x.start}' and '${inputs.x.end}'`).
- Interpolação em texto: `{query[0].coluna}`, `{params.x}`; páginas dinâmicas: `pages/[param].md`.
- Outros componentes: LineChart, ConnectionMap, Repeat (nested), Tabs/Grid/Card/Note/LinkButton/BubbleChart.
- **Grafos**: `RelationGraph` é o motor único (`shared/relationGraph.js`, ECharts, nos 3 ambientes e no porte Svelte em `evidence-components/`, compilado com o Svelte 4 do Evidence, montado por `tests/evidencePorts.test.js` e conferido num Evidence 40.1.8 real; `ConnectionMap`, `Treemap`, `RangeChart` e `Repeat` também têm porte lá, e a conta do `Repeat` — partição, escala comum, aviso de corte — é `repeatPlan` em `shared/smallMultiples.js`): layouts determinísticos `layers` (colunas da esquerda para a direita — padrão quando algum nó tem camada), `force` (padrão sem camada), `circle`, `concentric`, `grid`; clique isola as relações do nó e abre painel com valor, descrição e vizinhos. `CollaborationGraph` (nodes/edges, focusNodeId, linkBase…) é só um adaptador de props desse motor — sem Cytoscape. Query em prop de componente vai SEMPRE entre chaves (`nodes={rede_nodes}`): o console aceita sem, mas o Evidence passaria o texto do nome. Em relatório, use o estilo **`graph.network`** (2 dimensões ORIGEM · DESTINO + 1 métrica de peso) sobre um catálogo cujas dimensões declaram `node: {label, group, layer, value, detail}`; o SQL livre que monta as ligações vai numa view de `sources/` (referência no repo: `projects/exemplo/sources/jornada_servicos.sql` + `semantic/jornada.yaml` + `reports/jornada_cliente.md` → `pages/jornada.md`; caso real: `projects/portal-periodicos/sources/70_relacoes_2026.sql` + `semantic/relacoes.yaml` + `reports/relacoes.md`). Ligação que é fluxo conservado (o que sai soma o que entra) é `graph.sankey`, não grafo.
- `AreaMap` (coroplético BR, `areaCol` + `value` + `geoId=sigla`) aceita, além do Evidence: `colorPalette={['#eee','#236aa4']}` (degradê; 3+ cores controlam os tons intermediários) e `showLabels=true`, que imprime o valor formatado pt-BR dentro da área — áreas pequenas (DF) recebem o rótulo fora, com linha-guia. Prefira métrica de rótulo CURTO (contagem) com `showLabels`: valores em moeda colidem entre UFs vizinhas.
- O linter de compatibilidade valida no editor (badge "Evidence ✓"); regra `live-scan`: **ATTACH/postgres_scan etc. são PROIBIDOS em página** (erro nos dois publishes) — banco externo entra por view materializada/mount.

## View Blocks — NUNCA escrever o marcador à mão

Bloco reeditável entre `<!-- viewblock v1 {json} -->` … `<!-- /viewblock -->`. O JSON tem forma canônica (1 linha, `>` escapado `>`, segmentos separados por linha em branco) — gerar SEMPRE pelos compiladores de `shared/`:

- Cru: `compileViewblock(vb, ctx)` de `shared/viewStyles.js` (18 estilos: tabular, graph.bar/line/bubble/**range**/**bump**/**histogram**/**treemap**/**sankey**/**network**, group, freeform, pivot, connectionmap, collabgraph, areamap, **pointmap**, nested; pie/donut/radar/polar ficam de fora por decisão, com o motivo, em `NAO_PORTADOS`). Os estilos propagam `label` e `fmt` da métrica para o componente — `tabular`/`group` em `<Column>`, `freeform` em `<BigValue>`; métrica sem `fmt` sai sem o atributo.
- Cada estilo declara, além de `requires`/`compile`: `question` (a pergunta que ele responde),
  `breaks` (`{quando, use}` — o que INVALIDA o estilo mesmo com o contrato atendido), `fallback`
  e `planHint`. O menu do prompt do planejador é **GERADO** daí por `styleMenuLines()` —
  nunca edite a lista de estilos à mão em `server/routes/agent.js`. Medido: o formato do menu
  importa tanto quanto o conteúdo (`SPEC_escolha_de_grafico.md` §3b).
- Semântico: `compileCatalogSql(...)` de `shared/semanticCompile.js` + `compileViewblock` — ou, no web, `compileSemanticFromState`/`recompileSemanticVb` de `web/src/wizard/vbState.ts`.
- Os estilos que montam o PRÓPRIO SQL (`pivot`, `connectionmap`, `collabgraph`) não embrulham
  o `baseSql` e por isso não herdam o `where` dos `filters`: recebem os predicados já traduzidos
  pelo catálogo em `ctx.filterPreds` (`compileFilterPreds`). Ao escrever um estilo novo desse
  tipo, use `whereOf(vb, ctx)` — sem o `ctx`, o bloco mostra linhas que a spec declarou excluir.
- Reedição: `spliceViewblock(md, vbId, novoBloco)` de `shared/viewblock.js` — troca só o bloco, byte-preservando o resto.

Script node para compilar fora do web (rodar com cwd = `studio-console/` para resolver `yaml`):

```js
import fs from 'node:fs';
import { parse } from 'yaml';
import { compileCatalogSql } from './shared/semanticCompile.js';
const catalog = parse(fs.readFileSync('projects/exemplo/semantic/comissoes.yaml', 'utf8'));
const sql = compileCatalogSql({ catalog, hash: 'dev', metrics: ['faturamento'], dims: [{ dim: 'unidade' }], factColumns: [...] });
```

## Fonte semântica (preferir quando o modelo existe)

`semantic/<m>.yaml`: `fact`, `dimensions` (column/columns+key/bins/map, hierarchy temporal, pii; em `columns`+`key` a tabela mostra a chave e, ao lado, as demais colunas — `titles: {col: "Título"}` dá o cabeçalho e `hidden: [col]` esconde id técnico; `node: {label, group, layer, value, detail}` diz quais colunas da dimensão descrevem o nó no `graph.network`), `metrics` (agg fechado sum/avg/min/max/count/count_distinct **+ dispersão: median/p25/p75/p90/stddev**; `filters` embutidos; `derived` com aritmética + `total(m[, scope: all])` + `lag/acum/movel` **+ `posicao(m, nível)` e `variacao_posicao(m, nível)`**; `semi_additive`), `joins` (declarados, com `cardinality`), `hierarchies` (drill ⤵/⤴ entre dims), `policies` (expose: internal), `description`/`synonyms` (grounding do agente). O SQL sai do compilador com header `-- semantic: <m>@<hash>` — **SQL nunca é escrito à mão nem vem de IA para bloco semântico**. Publish público recusa dims internas/pii (erro, use visibility internal).

## Três formas que o produto aprendeu nesta frente

- **`graph.range`** — marca de intervalo (faixa + centro). 1 dimensão e EXATAMENTE 3 métricas na
  ordem mínimo · centro · máximo (p25/mediana/p75 do catálogo). É a saída do `graph.bar` quando há
  várias observações por grupo: três barras mostram três números e escondem a faixa.
- **`graph.histogram`** — a FORMA da distribuição. 1 métrica, NENHUMA dimensão, `distribution: {bins: N}`
  no bloco (5..100). A métrica só APONTA A COLUNA: a agregação dela não é aplicada, o histograma conta
  linhas do fato pelo valor bruto. SQL vem de `compileDistributionSql` (`shared/semanticCompile.js`),
  o **segundo caminho de compilação** ao lado de `compileCatalogSql` — bifurcação em
  `compileSemanticBlock`, em lugar nenhum mais. Bordas calculadas dentro da query; cauda aparada no
  p99 com a última faixa ABERTA (`339+`), preservando o N.
- **`graph.bump`** — posição no ranking ao longo do tempo. 2 dimensões (uma temporal = eixo, outra
  rankeada) e 1 métrica `posicao(...)` do catálogo; `bump: {top: N}` recorta "esteve no top N em ALGUM
  período", preservando a trajetória inteira. `variacao_posicao` exige DOIS estágios de janela (janela
  aninhada é ilegal em SQL) — o compilador materializa a posição na CTE `posicoes`.
- **`graph.dumbbell`** (halteres, SPEC_halteres.md) — quanto cada um MUDOU entre dois pontos. Forma A:
  1 dimensão + 2 métricas da MESMA unidade, na ordem início · fim (o `reportPlan` recusa `fmt`
  diferentes). Forma B: 2 dimensões (uma temporal) + 1 métrica, com filtro deixando só os dois
  períodos — o pivô é no componente `<DumbbellChart>` (menor período = início, maior = fim). Deitado,
  ordenado pela variação; `order` pela entidade vira `sort=query`. Lado ausente é lacuna (um ponto
  só), nunca zero. Na forma B o `limit` do bloco corta linhas entidade×período, não entidades.
- **`graph.density`** (dispersão com densidade) — onde MUITOS pontos se concentram em duas medidas.
  1 dimensão = a observação (um ponto por membro: título, IES) + 2 métricas, X · Y, agregadas pelo
  catálogo como sempre. O funil monta a grade no DuckDB (`compileDensitySql`) sobre a base SEM
  corte (`compileCatalogSql` com `semCorte`) — o top-1000 apagaria a cauda. `density: {bins: 5–60,
  log?}`; `log: true` é log10(1+v), para medidas ≥ 0 de cauda longa (sem ele quase tudo cai na 1ª
  célula). Cauda além do p99 na última faixa (aberta, desenhada com a largura das outras); sem
  valor e negativas (no log) ficam fora e são contadas na nota do gráfico, junto do N.
- **`graph.heatmap` com barras nas margens** — uma 2ª métrica (opcional) vira o total de cada coluna
  (em cima) e de cada linha (à direita): a cor mostra o perfil (taxa), a margem devolve o tamanho.
  As barras SOMAM as células, então a 2ª métrica tem de ser `sum`/`count` não derivada — o `reportPlan`
  recusa média, taxa e `count_distinct`. Compila para `margin=`/`marginFmt=`/`marginLabel=`; o
  `<Heatmap>` do Evidence core não desenha as margens (o lint avisa).

Config de bloco por estilo: `pivot`, `nested`, `distribution`, `bump` — atravessam
`compileSemanticBlock` → marcador → absorção F6, todos pelo mesmo padrão.

## Cinco opções de bloco que valem em qualquer relatório

Todas opcionais; omitir mantém a saída byte-idêntica. Validadas em `shared/reportPlan.js`
contra a seleção do bloco — apontar para o que não está lá é erro, não silêncio.

- **`order: [{by, dir}]`** — o padrão é `order by <1ª métrica> desc` (top-N). `by` é uma
  métrica OU dimensão **do próprio bloco** (o SQL sai pelo alias dela); `dir` é `asc|desc`.
  É o que faz um ranking sair crescente e um eixo categórico sair na ordem natural em vez
  da ordem da contagem. Recusado em `pivot`, `graph.histogram` e `graph.line`, que definem
  a própria ordem (`ORDER_IGNORED_STYLES`).
- **`table: {search?: true, rows?: N}`** — só em `tabular` e `group` (`TABLE_STYLES`).
  `search` liga a busca client-side; `rows` é o TAMANHO DA PÁGINA (o DataTable pagina nos
  3 ambientes, padrão 50). Conjunto fechado de chaves.
- **`reference: [{value|from, axis?, label?}]`** — linha de corte em `graph.bar`, `graph.line`,
  `graph.bubble` e `graph.range` (`REFERENCE_STYLES`). `value` é um literal (limiares que são
  constantes de verdade: 0, 1,0, 80%); `from` nomeia uma **métrica do bloco** e o valor é lido
  na 1ª linha do resultado — é assim que uma mediana vira linha sem ninguém digitá-la.
  **Um PAR vira FAIXA** (`markArea`), não linha: `value: [início, fim]` ou
  `from: [métrica, métrica]`. Sem chave nova, porque `from` já significa "ler de uma métrica" —
  reusá-la como início do intervalo seria ambíguo. Os dois valores têm de ser DIFERENTES e
  delimitar um trecho do eixo que o bloco realmente tem (`[2025, 2025]` é recusado; num eixo
  mensal, 2025 não é posição). Ordem invertida é normalizada.
  `axis: y` (padrão) é o eixo de VALOR, `axis: x` é o de CATEGORIA (posiciona pelo índice da
  categoria, não pela n-ésima barra). `from` só vale em `graph.bar`/`graph.line`, onde o corpo
  filtra a métrica de referência para fora das séries; em bubble e range a POSIÇÃO da métrica
  na lista é o papel dela, então ali a referência é literal.
  **Não invente o valor**: um literal só vale se for constante conhecida e verificável. Meta,
  orçamento ou limiar que não está no dado nem foi dito no pedido vai para `warnings`, não
  para o eixo — e toda referência precisa de `label`, senão é tracejado sem dono.
- **`stack: total|percent`** — só em `group`, e só no cruzamento que vira gráfico. `percent`
  normaliza cada coluna a 100%: é a forma da COMPOSIÇÃO, para quando os totais das categorias
  são incomparáveis (533 mil artigos nas federais contra 6 mil nas municipais) e a comparação
  que o título faz é proporcional. O padrão `total` empilha o valor absoluto e preserva a
  magnitude — prefira-o, e passe a `percent` só quando o título afirmar uma proporção. Em
  `percent` o eixo e o tooltip saem em %, não no `fmt` da métrica.
- **`orientation: vertical|horizontal`** — só em `graph.bar` e `graph.histogram`
  (`ORIENTATION_STYLES`); é o único lugar do produto que emite `swapXY`. Deite quando o
  rótulo da categoria for texto longo (instituição, periódico, editora, área) ou passar de
  ~12 categorias: em pé o rótulo inclina 30° e o eixo corta. No histograma o gatilho é
  ~15 faixas, porque o eixo contíguo **não inclina rótulo** — inclinar sugeriria categorias
  independentes — e o ECharts começa a pular rótulo sim, rótulo não. Deitado, o título do
  eixo troca de lado e a altura do gráfico cresce com o nº de categorias.

As cinco vivem em `BLOCK_OPTIONS` (`shared/viewStyles.js`) e entram no cardápio do agente
a partir dali. **Opção nova se declara lá**, não no prompt: é a mesma regra de fonte única
que vale para `question`, `breaks` e `planHint`.

## `group`: cruzamento de 2 dimensões é BARRA EMPILHADA, não tabela

Com **exatamente 2 dimensões e 1 métrica**, `group` compila para
`<BarChart … series=<2ª dimensão> type=stacked>`: dimensão 1 no eixo, dimensão 2 nas séries,
métrica na altura — mesma convenção de ORDEM do `graph.bubble` e do `graph.range`. Com 3+
dimensões ou 2+ métricas nenhuma barra carrega a seleção e o estilo volta a ser a tabela
ordenada. Duas consequências ao montar:

- não acrescente uma métrica "só para conferir" a um `group` de 2 dimensões: isso o derruba
  de gráfico para tabela sem avisar. Ponha a conferência num bloco `tabular` ao lado.
- a 2ª dimensão são as séries, então mantenha-a curta (~8 categorias). Acima disso a pilha
  vira faixa ilegível e a tabela informa mais.

## Premissas de leitura que o registro não carrega

`breaks` já traz os limiares e as saídas (varredura do data-to-viz, `SPEC_escolha_de_grafico.md`
§4) e `NAO_PORTADOS` traz as recusas de princípio — não repita nada disso aqui nem no pedido.
O que segue é o que nenhum dos dois alcança: premissa que só se verifica olhando o RESULTADO,
ou de estilo que o planejador não usa. Vale ao montar à mão, ao revisar o plano do agente e ao
escrever `warnings`. Os `breaks` com número ou natureza já são VERIFICADOS: o build devolve
`avisos` (a tela do relatório lista) e `npm run audit:breaks` varre o acervo inteiro, wizard e
páginas à mão inclusive — aviso não bloqueia, mas leia antes de publicar.

- **`graph.range` esconde o n.** p25·mediana·p75 de um grupo de 20 observações e de outro de
  500 têm a mesma cara. Se os tamanhos diferem muito, ponha a contagem num `tabular` ao lado,
  ou diga em `warnings` qual grupo é pequeno demais para a faixa significar algo.
- **`graph.histogram`: o nº de faixas muda a conclusão**, não só a estética. Antes de fixar
  `bins`, rode com dois valores distantes (~12 e ~48); se a forma muda — uma corcova vira duas,
  um pico some — a manchete não pode se apoiar nela. Picos em intervalos regulares (pente)
  costumam ser arredondamento ou digitação na fonte: é achado sobre o DADO, vai para
  `warnings`, não para o título.
- **`areamap` normalizado ainda pesa pela área.** A contagem absoluta já está em `breaks`; o
  que sobra é perceptivo: AM e PA dominam o olho mesmo colorindo taxa, e DF quase some. O mapa
  responde *onde*; se o título afirma *quem* (ranking entre UFs), o bloco é `graph.bar`.
- **`graph.bubble` com muitos pontos se sobrepõe.** Acima de ~500 o build avisa e aponta
  `graph.density`, que troca os pontos por uma grade de contagem. A grade conta, não nomeia: se
  o título afirma *quem* está no extremo, os nomes vão numa tabela ao lado.
- **`collabgraph` e `connectionmap` estão fora de `PLANNABLE`**, então nenhum `breaks` os
  protege — a disciplina é de quem monta. Rede só funciona com agrupamento visível; muitas
  arestas sem padrão viram *hairball*, e espessura variável polui mais do que informa. Nos dois,
  corte as conexões fracas no SQL antes de desenhar.

## Nível obrigatório onde o valor é COMPARADO

Dimensão com `hierarchy` exige `level` em **filtro** e em **argumento** (`globalParams[].from`),
e em `parameter.level` de página parametrizada. Sem o nível, `{dim: tempo, values: ["2024"]}`
compila para `"data" = '2024'` — coluna DATE contra string, que o banco recusa; como argumento vira
um LIKE que nunca casa, errado em silêncio. Exceção: quando a COLUNA da dimensão já é um dos níveis
(`year` com `hierarchy: [year]`), o SQL sai idêntico e o nível é dispensado.

`parameter.level` acompanha o filtro injetado na rota E o índice de valores clicáveis — os dois têm
de casar, senão o índice oferece links que a página não encontra.

## APIs (server na porta 3001, `node --watch` — reinicia sozinho ao editar)

**Acesso:** a API escuta só em `127.0.0.1` e exige o cabeçalho `x-studio-token` — o
valor está em `server/.runtime/token` (muda a cada reinício do server; leia de novo se
vier 401). Pelo `http://localhost:5173/api/...` o proxy do Vite injeta sozinho.
Ex.: `curl -H "x-studio-token: $(cat server/.runtime/token)" http://127.0.0.1:3001/api/projects`.

- `GET/PUT /api/projects/:p/file {path, content}` — ler/gravar página (path relativo a pages/)
- `GET /api/projects/:p/sources/:fonte/profile` — **o jeito de conhecer uma fonte**: colunas,
  tipos, contagem, nulos e cardinalidade; amostra e mínimo/máximo SÓ das colunas `publico`
  (as restritas vêm em `withheld`, sem nenhum valor). Use isto em vez de ler o arquivo.
- `POST /api/query {sql, project}` — rodar SQL no schema do projeto (devolve LINHAS — ver LGPD abaixo)
- `GET /api/projects/:p/sources | /semantic | /models` — fontes/catálogos/models
- `GET /api/projects/:p/classification` — nível LGPD de cada fonte e coluna (e o motivo)
- `POST /api/projects/:p/publish` (📦 snapshot HTML) e `/publish-app` (☁ Parquet+WASM), body aceita `{visibility: 'public'|'internal'}`.
  O ☁ leva só as colunas que as queries usam; a resposta traz `escopo` (colunas/linhas
  por fonte) e `avisos`. Exclusões/recorte por fonte: `publish:` no `project.yaml`.
  Antes de mandar `published/` para o servidor: `npm run audit:published`.
  Nome do pacote = ROTA da página (`shared/pageRoutes.js`): `comparativo/index.md` →
  `comparativo-app` (📦 `comparativo.html`), `a/b/index.md` → `a-b-app`, `[param].md` →
  nome do diretório; índice de pasta que também tem `[param].md` → `<pasta>-index-app`.

## LGPD: dado restrito desvia a sessão para o modelo local (gatellm)

Quando o Claude Code roda atrás do gatellm (`ANTHROPIC_BASE_URL`), o gateway olha cada
requisição antes de ela sair da máquina. Se a conversa passa a conter dado de fonte
`pessoal`, `sensivel`, `estrategico`, `interno` ou não classificada, a sessão inteira é
desviada para o LLM local até o fim — e o modelo local é bem mais fraco. Para não perder
a sessão:

- **Não leia** `projects/*/sources/*`, `data/**`, `published/**` nem CSVs soltos com
  Read/cat/head/grep. Conheça a fonte por `/sources/:fonte/profile` e pelo catálogo semântico.
- **Relatório é código**: a página precisa do esquema, não dos valores. Escreva o SQL a
  partir do profile e do catálogo; deixe o editor e o publish executarem.
- `POST /api/query` em projeto não público desvia a sessão (o resultado são linhas). Em
  projeto `publico` (ex.: `transparencia`, origem TSE/IBGE) pode usar à vontade.
- O nível vem de `classification:` no `project.yaml`, de `classification`/`origem_publica`
  no `connections.yaml` e no YAML semântico, de `pii: true` e do nome da coluna. Sem nada
  declarado, a fonte é restrita. Contrato: `gatellm/docs/CONTRATO_STUDIO_CONSOLE.md`.
- Se a sessão foi desviada (aviso `[gatellm] Sessão desviada…`), termine o que der no
  local ou abra uma sessão nova — a marca não sai.

## Relatório completo planejado (F5 — o caminho PREFERIDO para multipágina)

Para gerar um relatório inteiro (várias páginas), NÃO grave página a página: use a
esteira ReportPlan — validação + lint + políticas + sample-run de TODAS as queries +
gravação em DUAS FASES (.tmp → rename; rollback de melhor esforço na promoção):

- `POST /api/projects/:p/agent/report-plan {request, catalog?, audience?, visibility?}` —
  a IA propõe um `ReportPlan` (só nomes do catálogo; contrato em `shared/reportPlan.js`);
  devolve `{plan, errors}` — erros voltam para revisão, nunca são consertados em silêncio.
- `POST /api/projects/:p/agent/report-apply {plan, overwrite?: [paths]}` — revalida,
  compila tudo em memória (`shared/reportCompiler.js` → `compileReport`), roda lint +
  políticas + amostra, devolve `{conflicts}` se páginas existem (nada gravado), grava
  em duas fases com rollback. Um plano pode ser montado À MÃO (sem LLM) e aplicado por
  aqui — é o jeito programático de gerar relatórios corretos (pipeline em
  `server/reportApply.js`, testável direto).
- UI: menu do projeto → Relatórios → "＋ Novo relatório" (Objetivo → Plano → Gerar);
  ajustes finos = reedição ▣/Σ/⚙ dos blocos gerados.
- `compileSemanticBlock` (shared/reportCompiler.js) é a ÚNICA regra de geração de bloco
  semântico — o wizard web delega para ela; nunca duplique.

### Spec-driven (F6) — a fonte da verdade é a spec do relatório

Relatório de verdade vive em `projects/<p>/reports/<slug>.md`: narrativa Markdown + UM
fence ```` ```studio-report ```` com o contrato (ReportPlan + `name` + `prose:` por
página); specs legadas com fence ```` ```yaml ```` seguem aceitas.
Regras ao trabalhar com relatórios:
- Para MUDAR um relatório spec-driven, edite a SPEC (o fence do contrato) e rode o build —
  nunca edite as páginas construídas à mão (isso gera `divergente`, que exige resolução).
- APIs: `GET/PUT /api/projects/:p/reports/:slug` (salvar valida e devolve errors),
  `POST /:slug/build` ({diverged} bloqueia sem force — spec editada passa livre),
  `POST /:slug/absorb` (página vence: blocks voltam; prose só com {prose:true} — sem isso devolve proseDiff p/ confirmação),
  `POST /reports/promote {name, pages}` (páginas com blocos semânticos → spec).
- Reedição via wizard/drill numa página possuída SINCRONIZA a spec sozinha (o PUT de
  página devolve `specSynced`); o PUT é TRANSACIONAL — sync falhou = página desfeita + erro explícito.
- Estado por relatório: ok · pendente (spec à frente — build livre) · divergente
  (página editada — Recompilar × Reabsorver) · desatualizado (catálogo mudou) · quebrado.

## Verificação (obrigatória)

1. Editor: abrir a página (localStorage `studio.file.<proj>` + `/projects/<proj>`), modo Dividido, dados renderizando, lint ✓.
2. Publicar 📦 e ☁ e conferir no navegador (as 3 execuções devem concordar).
3. `npx vitest run` **da raiz** `studio-console/` (nunca de `web/`) + `npx tsc --noEmit` em `web/` se tocou TypeScript.
3b. `npm run audit:breaks` — lista os blocos que caem num `breaks` do registro (~5 séries,
   contagem absoluta num coroplético, média em barra…). Resolva ou justifique cada aviso da
   página que você mexeu; "não verificado (amostra vazia)" em página parametrizada é esperado.
4. **Componente novo ⇒ registrar em `shared/evidenceLint.js`** (`CONSOLE_COMPONENTS` e, se não
   existir no Evidence core, `CUSTOM_NEEDS_PORT`). Sem isso o badge do editor acusa
   `unknown-component` como ERRO em toda página que o usa — foi o que aconteceu com
   `RangeChart`, despercebido por horas. `tests/lintCobertura.test.js` liga o registro de
   estilos ao linter e quebra quando um estilo emite componente não registrado.

## Armadilhas do ambiente

- `node`/`npm` fora do PATH em shell novo: prefixar `$PROGRAMFILES/nodejs` (bash) ou `$env:ProgramFiles\nodejs` (PowerShell).
- Porta 3001 ocupada = a API do preview JÁ roda com --watch — use-a, não suba outra (esperar ~1-2s após editar server/).
- Vite órfão na 5173: `taskkill` no PID e `preview_start` de novo.
- Segredos JAMAIS em yaml/página/erro de API — `.secrets.json` (write-only) e `redactSecrets`.
