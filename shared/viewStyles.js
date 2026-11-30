// Registro de ESTILOS do View Block (spec §5 Passo 4) + compilador.
// Cada estilo declara contrato (requires) e compilação (compile) — a galeria
// do wizard habilita/desabilita pelo contrato e "trocar o estilo recompila só
// o bloco". Vive em shared/ porque o fluxo do agente (server) e o wizard (web)
// caem no MESMO compilador: SQL nunca vem da IA.
//
// Convenções (casadas com web/src/builder/sqlgen.ts):
//   alias de métrica  = `${agg}_${column}`   (count_distinct_doi)
//   alias de dimensão = column
// Forma canônica de emissão: segmentos separados por LINHA EM BRANCO
// (contrato do notebook M4 — round-trip byte a byte das células).
import { serializeVbMeta } from './viewblock.js';
import { escapeSqlValue } from './templating.js';

const q = (id) => '"' + String(id).replace(/"/g, '') + '"';
const attrEsc = (s) => String(s).replace(/"/g, '&quot;');

// Fonte semântica traz alias pronto (= nome da métrica/nível do catálogo);
// o shape F2 (agg+column) continua como fallback.
export const metricAlias = (m) => m.alias || m.agg + '_' + m.column;
export const dimAlias = (d) => d.alias || d.column;

const TEMPORAL_NAME = /(^|_)(ano|year|data|date|mes|month|dia|day|trimestre|quarter)$/i;
const TEMPORAL_TYPE = /DATE|TIMESTAMP/i;

/** Dimensão com cara de tempo (por nome, ou por tipo na fonte). */
export function isTemporalDim(dim, source) {
  if (TEMPORAL_NAME.test(dim.column)) return true;
  const col = (source?.columns || []).find((c) => c.name === dim.column);
  return !!col && TEMPORAL_TYPE.test(String(col.type));
}

const need = (ok, reason) => (ok ? { ok: true } : { ok: false, reason });

/**
 * A coluna serve de chave para os mapas por UF (areamap/pointmap)? Critério
 * ÚNICO: o validador do estilo e o resumo de catálogo do agente (mapa_uf) usam
 * o mesmo — antes o agente não tinha como saber, e mandava `regiao` para o mapa.
 */
export function isUfColumn(column) {
  return /(^|_)(uf|sigla)$/i.test(String(column || ''));
}
// Contrato dos mapas por UF — é também o texto que o agente lê no menu de estilos.
const GEO_REASON = 'precisa de 1 dimensão com coluna de UF (uf/sigla — marcada mapa_uf no catálogo; região, município ou país NÃO servem) e ≥1 métrica';

/**
 * Predicado SQL de um argumento declarado, por tipo (Passo 3 — o tipo determina
 * o input E o predicado). Sintaxe canônica Evidence por componente:
 *   enum → Dropdown  ${inputs.x.value} · text → TextInput  ${inputs.x}
 *   number → Slider  ${inputs.x} (limiar mínimo) · date → DateRange  .start/.end
 */
export function paramPredicate(p, colExpr) {
  const t = p.type || 'enum';
  if (t === 'enum') return 'cast(' + colExpr + " as varchar) like '${inputs." + p.name + ".value}'";
  if (t === 'text') return 'cast(' + colExpr + " as varchar) like '${inputs." + p.name + "}'";
  if (t === 'number') return 'cast(' + colExpr + ' as double) >= ${inputs.' + p.name + '}';
  if (t === 'date') return 'cast(' + colExpr + " as date) between '${inputs." + p.name + ".start}' and '${inputs." + p.name + ".end}'";
  throw new Error('Tipo de argumento desconhecido: ' + t);
}

// Predicados dos argumentos declarados para estilos que montam o PRÓPRIO SQL
// (papéis/pivot) — coluna direta, sem alias de tabela.
function paramPreds(vb) {
  return (vb.params || []).map((p) => paramPredicate(p, q(p.from)));
}
/**
 * Tabela do FROM para os estilos que montam o PRÓPRIO SQL (pivot,
 * connectionmap, collabgraph).
 *
 * `vb.source.name` é o nome da FONTE — e num bloco SEMÂNTICO isso é o MODELO
 * (`catalog.model`), não a tabela. Onde os dois diferem (`producao` vs
 * `producao_ies_2021_2025`) o SQL saía apontando para uma tabela que não
 * existe; no `exemplo` model e fact coincidem, o que mascarava o defeito.
 *
 * Fora do caminho semântico o nome da fonte continua valendo — é ele que nomeia
 * a CTE quando a fonte é query/model (`ctePrefix`), e trocá-lo ali quebraria a
 * referência.
 */
const fromTable = (vb, ctx) =>
  vb.source && vb.source.kind === 'semantic' && ctx && ctx.source && ctx.source.name ? ctx.source.name : vb.source.name;

// Os FILTROS do bloco chegam já compilados em ctx.filterPreds: no marcador eles
// são referência semântica ({dim, level?, values[]}) e só o catálogo sabe virar
// coluna. Sem isso, um estilo que monta o próprio SQL exibia linhas que o bloco
// declarou excluir — filtro declarado e não aplicado.
//
// Os ARGUMENTOS seguem a mesma regra quando o bloco é semântico: ctx.paramPreds
// chega traduzido pelo catálogo (e com os argumentos silenciosos da página).
// Fora do caminho semântico, `from` é coluna da fonte e vale direto.
const whereOf = (vb, ctx) => {
  const pp = ctx && ctx.paramPreds ? ctx.paramPreds : paramPreds(vb);
  const preds = [...pp, ...((ctx && ctx.filterPreds) || [])];
  return preds.length ? '\nwhere ' + preds.join('\n  and ') : '';
};

/** Papéis obrigatórios mapeados e existentes na fonte? (needsRoles guia a UI) */
function checkRoles(vb, source, required, optional = []) {
  const r = vb.roles || {};
  const missing = required.filter((k) => !r[k]);
  if (missing.length) return { ok: false, needsRoles: true, reason: 'mapeie os papéis: ' + missing.join(', ') };
  // Fonte SEM colunas conhecidas (validação estrutural da spec, que não abre o
  // banco) não prova que a coluna não existe: a conferência fica para quem
  // conhece o fato — o build/apply valida de novo com as colunas reais.
  if (!(source?.columns || []).length) return { ok: true };
  const cols = new Set(source.columns.map((c) => c.name));
  const bad = [...required, ...optional].filter((k) => r[k] && !cols.has(r[k]));
  if (bad.length) return { ok: false, needsRoles: true, reason: 'colunas inexistentes na fonte: ' + bad.map((k) => r[k]).join(', ') };
  return { ok: true };
}

// body helpers -------------------------------------------------------------

function dataTableBody(vb, qname) {
  // `table` (opcional) é a configuração de LEITURA da tabela — busca e tamanho
  // de página. O renderer já honra os dois atributos nos 3 ambientes; sem a
  // chave, a saída é byte-idêntica à de antes.
  const t = vb.table || {};
  const attrs = [`data={${qname}}`];
  if (t.search) attrs.push('search=true');
  if (t.rows) attrs.push(`rows=${t.rows}`);
  const abre = `<DataTable ${attrs.join(' ')}`;
  const hasMeta = (vb.metrics || []).some((m) => m.label || m.fmt) || (vb.dims || []).some((d) => d.label);
  if (!hasMeta) return `${abre}/>`;
  const cols = [
    // `extras`: colunas descritivas de uma dimensão columns+key (nome ao lado
    // do código), logo depois da chave.
    ...(vb.dims || []).flatMap((d) => [
      `  <Column id=${dimAlias(d)}${d.label ? ` title="${attrEsc(d.label)}"` : ''}/>`,
      ...(d.extras || []).map((x) => `  <Column id=${x.column}${x.title ? ` title="${attrEsc(x.title)}"` : ''}/>`),
    ]),
    ...(vb.metrics || []).map(
      (m) => `  <Column id=${metricAlias(m)}${m.label ? ` title="${attrEsc(m.label)}"` : ''}${m.fmt ? ` fmt=${m.fmt}` : ''}/>`
    ),
  ];
  return `${abre}>\n${cols.join('\n')}\n</DataTable>`;
}

/**
 * <RelationGraph> de uma query só: as pontas e seus atributos de nó vêm na
 * própria linha da aresta (vb.dims[i].node, preenchido pelo catálogo). Sem
 * `node`, o rótulo do nó é a chave da dimensão.
 */
function relationGraphBody(vb, qname) {
  const [o, d] = vb.dims || [];
  const m = (vb.metrics || [])[0];
  const attrs = [`data={${qname}}`, `source=${dimAlias(o)}`, `target=${dimAlias(d)}`, `edgeValue=${metricAlias(m)}`];
  // relação sem direção (catálogo: relation.directed: false) — sem seta, e o
  // valor do nó sem atributo próprio passa a ser a soma das ligações dele
  if (vb.directed === false) attrs.push('directed=false');
  const ATR = { label: 'Label', group: 'Group', layer: 'Layer', value: 'Value', detail: 'Detail' };
  for (const [dim, lado] of [[o, 'source'], [d, 'target']])
    for (const [k, suf] of Object.entries(ATR)) if (dim.node && dim.node[k]) attrs.push(`${lado}${suf}=${dim.node[k]}`);
  // código simples (num1, pct0) sai sem aspas, como nos outros estilos; formato
  // Excel ("R$#,##0.0") leva aspas — `$`, `#` e `,` não são seguros sem elas.
  if (m.fmt) attrs.push(/^\w+$/.test(m.fmt) ? `fmt=${m.fmt}` : `fmt="${attrEsc(m.fmt)}"`);
  return `<RelationGraph ${attrs.join(' ')}/>`;
}

/** Estilos que desenham uma <DataTable> e por isso aceitam `table`. */
export const TABLE_STYLES = ['tabular', 'group'];

/**
 * Estilos que IGNORAM `order`: pivot e graph.histogram montam o próprio SQL, e
 * graph.line reordena por fora (o eixo de tempo tem de sair cronológico). Aceitar
 * `order` neles seria silêncio — o autor declara uma ordem que não acontece.
 */
export const ORDER_IGNORED_STYLES = ['pivot', 'graph.histogram', 'graph.density', 'graph.line', 'graph.network'];

/** Estilos que desenham linha de referência (`reference`). */
// graph.bump entrou em 28/10/2026: o ano de quebra de carga (2025 do capes-bi) precisa
// aparecer marcado também no gráfico de posições — só literal em x, sem `from`.
// nested idem: a mesma marca em TODOS os painéis (literal; `from` leria uma métrica por grupo).
export const REFERENCE_STYLES = ['graph.bar', 'graph.line', 'graph.bubble', 'graph.range', 'graph.heatmap', 'graph.bump', 'nested'];
/**
 * Onde `from` (ler o valor de uma coluna) é aceito: só nos estilos cujo corpo
 * filtra a métrica de referência para fora das séries. Em bubble e range a
 * posição da métrica na lista É o papel dela (x, y, tamanho; mín, centro, máx),
 * então uma métrica a mais mudaria o gráfico — ali a referência é literal.
 */
export const REFERENCE_FROM_STYLES = ['graph.bar', 'graph.line'];

/**
 * Estilos que aceitam `orientation`. A marca deitada só faz sentido onde o eixo
 * de categoria carrega RÓTULO LONGO ou MUITAS categorias: barra e histograma.
 * Fora dali a horizontal atrapalha — numa série temporal o tempo lê da esquerda
 * para a direita, e em bolha/intervalo a posição da métrica na lista é o papel
 * dela. `buildRangeOption` sequer monta eixo trocado (swap fixo em false).
 */
export const ORIENTATION_STYLES = ['graph.bar', 'graph.histogram'];

/**
 * Estilos que aceitam `axisTitles`: os que têm eixo de categoria e eixo de valor
 * (ou dois de categoria, no mapa de calor) e não nomeavam nenhum. Bolha, bump e
 * histograma já nomeiam os seus sem pedir — ali o eixo sem nome não se lê.
 * No `group` a opção só age no cruzamento que vira gráfico; na tabela o
 * cabeçalho da coluna já é o rótulo.
 */
export const AXIS_TITLE_STYLES = ['graph.bar', 'graph.line', 'graph.range', 'graph.heatmap', 'graph.dumbbell', 'group'];

/**
 * Opções de bloco que ATRAVESSAM estilos. Ficam aqui, e não no prompt, pelo
 * mesmo motivo de `question`/`breaks`/`planHint`: escritas à mão no prompt elas
 * drifitam, e quem planeja um relatório sem vê-las produz sempre a mesma página.
 * `onde(ids)` recebe os ids QUE ESTÃO NO CARDÁPIO e é derivado das listas
 * fechadas acima — uma fonte só, e nunca cita estilo que o agente não pode propor.
 */
export const BLOCK_OPTIONS = [
  {
    chave: 'order: [{by, dir}]',
    onde: (ids) => ids.filter((i) => !ORDER_IGNORED_STYLES.includes(i)).join(' | '),
    oQue: 'o padrão é ordenar pela 1ª métrica DESC (top-N). "by" é uma métrica OU dimensão do próprio bloco. É o que faz um ranking sair crescente e um eixo categórico sair na ordem natural em vez da ordem da contagem.',
  },
  {
    chave: 'orientation: horizontal',
    onde: (ids) => ids.filter((i) => ORIENTATION_STYLES.includes(i)).join(' | '),
    oQue: 'deita a marca. Use com rótulo de categoria LONGO (nome de instituição, periódico, editora, área) ou mais de ~12 categorias; num histograma, com mais de ~15 faixas.',
  },
  {
    chave: 'axisTitles: true',
    onde: (ids) => ids.filter((i) => AXIS_TITLE_STYLES.includes(i)).join(' | '),
    oQue: 'escreve nos eixos os rótulos do catálogo: o da dimensão no eixo de categoria e o da métrica no eixo de valor (no mapa de calor, os das duas dimensões). Com 2+ métricas o eixo de valor fica sem nome: a legenda já nomeia cada série.',
  },
  {
    chave: 'reference: [{value|from, axis?, label?}]',
    onde: (ids) => ids.filter((i) => REFERENCE_STYLES.includes(i)).join(' | '),
    oQue:
      'linha de corte ou FAIXA. Escalar vira linha; PAR vira faixa sombreada — value: [início, fim] ' +
      'ou from: [métrica, métrica]. O par são DOIS VALORES DIFERENTES que delimitam um trecho do eixo: ' +
      '[2024, 2026] marca três anos, [2025, 2025] não marca nada e é recusado. Para destacar UM ponto ' +
      'use o escalar. E o par só existe no eixo que o bloco realmente tem: num eixo mensal, 2025 não é ' +
      'uma posição. É assim que se marca um período (axis: x, value: [2024, 2026]) ou ' +
      'uma banda de normalidade. "value" é literal; "from" nomeia DUAS métricas do bloco e lê o valor na 1ª ' +
      'linha, que é como uma mediana vira marca sem ninguém digitá-la ("from" só em ' +
      REFERENCE_FROM_STYLES.join(' | ') +
      '). NUNCA INVENTE O VALOR: um literal só vale se for constante conhecida e verificável — 0, 1,0 ' +
      '(média mundial de FWCI), 80%, o teto legal. Meta, orçamento ou limiar que não está no dado nem ' +
      'foi dito no pedido NÃO vira linha: vai para warnings dizendo que não há meta declarada. ' +
      'E toda referência precisa de "label": linha tracejada sem dono é pior que referência ausente.',
  },
  {
    chave: 'stack: total | percent',
    onde: (ids) => (ids.includes('group') ? 'group (com 2 dimensões e 1 métrica)' : ''),
    oQue: 'como a pilha divide a coluna. "percent" normaliza cada coluna a 100%: é a forma da COMPOSIÇÃO, quando os totais das categorias são incomparáveis e o título afirma uma proporção. O padrão "total" preserva a magnitude.',
  },
  {
    chave: 'table: {search?, rows?}',
    onde: (ids) => ids.filter((i) => TABLE_STYLES.includes(i)).join(' | '),
    oQue: 'busca client-side e tamanho da página. Obrigatório em tabela longa que o leitor vai consultar por nome.',
  },
];

/** Atributo `swapXY` a partir de `vb.orientation` (vertical é o padrão). */
const swapAttr = (vb) => (vb.orientation === 'horizontal' ? ' swapXY=true' : '');

/**
 * Atributo `refLine` a partir de `vb.reference`. As referências que leem uma
 * coluna (`from`) exigem a métrica na query — mas ela NÃO vira série: seria uma
 * barra a mais no gráfico, no lugar de uma linha de corte.
 */
function refAttr(vb) {
  const refs = vb.reference || [];
  return refs.length ? ` refLine={${JSON.stringify(refs)}}` : '';
}
// `from` pode ser uma métrica (linha) ou DUAS (faixa) — nos dois casos elas
// entram na query mas NÃO viram série: seriam barras a mais no lugar da marca.
const refMetricNames = (vb) =>
  new Set((vb.reference || []).flatMap((r) => (Array.isArray(r.from) ? r.from : [r.from])).filter(Boolean));

/**
 * O cruzamento que uma barra empilhada carrega: 2 dimensões, 1 métrica. Com 3
 * dimensões ou 2 métricas não há eixo para tudo, e o `group` volta a ser tabela.
 */
function ehCruzamentoSimples(vb) {
  return (vb.dims || []).length === 2 && (vb.metrics || []).length === 1;
}

/**
 * O bloco desenha uma <DataTable> pelo dataTableBody? `tabular` sempre; `group`
 * só fora do cruzamento simples (que vira barra empilhada). Quem anexa colunas
 * de leitura à dimensão (extras) pergunta aqui, para não mexer no marcador dos
 * blocos que são gráfico.
 */
export function drawsDataTable(vb) {
  return vb.style === 'tabular' || (vb.style === 'group' && !ehCruzamentoSimples(vb));
}

/**
 * Barra empilhada do `group`. Convenção de ordem, como no bubble e no range:
 *   dimensão 1 = eixo · dimensão 2 = séries (a pilha) · métrica = altura.
 * `stack: percent` normaliza cada coluna a 100% — a forma da COMPOSIÇÃO, quando
 * os totais das categorias são incomparáveis (há 100 federais e 8 municipais).
 */
function grupoEmpilhado(vb, qname) {
  const m = (vb.metrics || [])[0];
  const tipo = vb.stack === 'percent' ? 'stacked100' : 'stacked';
  // Em 100% o eixo é porcentagem calculada no cliente, não a unidade da métrica.
  const yFmt = vb.stack !== 'percent' && m.fmt ? ` yFmt=${m.fmt}` : '';
  // ...e o nome do eixo diz isso: "Acessos (%)", e não "Acessos".
  const nomeY = m.label ? (vb.stack === 'percent' ? `${m.label} (%)` : m.label) : '';
  const eixos = axisTitleAttrs(vb, vb.dims[0]?.label, nomeY);
  return `<BarChart data={${qname}} x=${dimAlias(vb.dims[0])} y=${metricAlias(m)} series=${dimAlias(vb.dims[1])} type=${tipo}${yFmt}${eixos}/>`;
}

/**
 * Atributos `xAxisTitle`/`yAxisTitle` a partir de `vb.axisTitles`. Como no
 * Evidence, "x" é o eixo da coluna `x` do componente (a categoria) e "y" o da
 * coluna `y` (o valor), também quando a marca está deitada: quem troca os eixos
 * de lugar é o motor. Rótulo ausente no catálogo não vira atributo — eixo com o
 * nome cru da coluna é pior do que eixo sem nome.
 */
function axisTitleAttrs(vb, xLabel, yLabel) {
  if (vb.axisTitles !== true) return '';
  return (xLabel ? ` xAxisTitle="${attrEsc(xLabel)}"` : '') + (yLabel ? ` yAxisTitle="${attrEsc(yLabel)}"` : '');
}

function chartBody(tag, vb, qname) {
  const x = dimAlias(vb.dims[0]);
  const soRef = refMetricNames(vb);
  const ms = (vb.metrics || []).filter((m) => !soRef.has(metricAlias(m)));
  const ys = ms.map(metricAlias);
  const y = ys.length === 1 ? ys[0] : `{${JSON.stringify(ys)}}`;
  // Paridade com <Column>/<BigValue>: fmt e label da métrica chegam ao gráfico.
  // yFmt só quando TODAS as métricas compartilham o fmt (um eixo, um formato);
  // seriesLabels quando alguma métrica tem label (legenda legível, não o alias).
  const fmts = [...new Set(ms.map((m) => m.fmt || ''))];
  const yFmt = fmts.length === 1 && fmts[0] ? ` yFmt=${fmts[0]}` : '';
  const labels = ms.some((m) => m.label) ? ` seriesLabels={${JSON.stringify(ms.map((m) => m.label || metricAlias(m)))}}` : '';
  // Eixo de valor: só com UMA métrica há um nome para ele. Com várias, cada
  // série tem o seu na legenda, e escolher um deles para o eixo seria errado.
  const eixos = axisTitleAttrs(vb, vb.dims[0]?.label, ms.length === 1 ? ms[0].label : '');
  return `<${tag} data={${qname}} x=${x} y=${y}${yFmt}${labels}${eixos}${swapAttr(vb)}${refAttr(vb)}/>`;
}

// recusas de princípio ------------------------------------------------------
// Formatos que o ECharts e/ou o Evidence oferecem e que este registro NÃO
// porta — por decisão, não por falta de tempo. A ausência sozinha é ambígua
// (pode ser "ainda não" ou "nunca"); esta lista torna a segunda categoria
// visível, com o motivo, e travada por teste: ninguém adiciona um destes ids a
// STYLES sem remover a entrada correspondente primeiro — reverter a decisão
// vira um ato consciente, não um esquecimento.
//
// Só entra aqui o que é MAL LIDO por construção — geometria de percepção que
// nenhum dado novo resolve. Formato que falta por AUSÊNCIA DE CASO DE USO
// (funil, candlestick) não entra: essa é uma lacuna comum, não uma recusa, e
// não deveria custar o mesmo checkpoint para preencher.
export const NAO_PORTADOS = [
  {
    id: 'pie',
    motivo:
      'comparação por ângulo é a leitura mais fraca da percepção humana — a fonte (data-to-viz) documenta isso com medição, não preferência. Fallback: graph.bar.',
  },
  {
    id: 'donut',
    motivo: 'mesmo problema do pie — o arco ajuda pouco. Fallback: graph.bar ou graph.treemap.',
  },
  {
    id: 'radar',
    motivo:
      'a ÁREA cresce com a ORDEM ARBITRÁRIA dos eixos: o mesmo dado parece maior ou menor dependendo de qual atributo entra primeiro — enganoso por construção, não por má execução. Fallback: nested (pequenos múltiplos) para comparar perfis.',
  },
  {
    id: 'polar',
    motivo: 'herda o problema de percepção do radar, sem a vantagem de comparação de perfil que justificaria o custo. Fallback: graph.bar.',
  },
];

// `breaks` VERIFICADOS (SPEC_breaks_verificados.md). Todo break tem `check` OU
// `naoVerificavel` (motivo) — nunca nenhum dos dois: a falta de verificação é
// decisão escrita, como em NAO_PORTADOS. O `~N` do `quando` é o `limite` do
// check (travado por teste). Quem avalia é shared/breakChecks.js; o menu do
// prompt (styleMenuLines) ignora os dois campos.
//   check: { classe: 'estatico' | 'dado',
//            medir: 'metricasPlotadas' | 'agregacao' | 'natureza' | 'distinct' | 'min' | 'interseccao',
//            de?: 'metricasPlotadas' | 'metric0' | 'dim0' | 'dim1' | 'dimTemporal' | 'dimCategoria' | 'nestedParent' | 'totalObs' | [dims],
//            op: '>' | '<' | '=' | 'em' | 'naoVazia', limite?, so?: 'cruzamentoSimples' }

// registro ------------------------------------------------------------------

export const STYLES = [
  {
    id: 'tabular',
    label: 'Tabular',
    question: 'detalhe/listagem para consulta, valor a valor',
    breaks: [
      {
        quando: 'a pergunta é comparação, não consulta — a tabela esconde a forma',
        use: 'graph.bar',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
    ],
    queryCount: 1,
    requires: (vb) => need((vb.dims || []).length >= 1 && (vb.metrics || []).length >= 1, 'precisa de ≥1 dimensão e ≥1 métrica'),
    compile: (ctx) => oneQuery(ctx, (vb, qn) => dataTableBody(vb, qn)),
  },
  {
    id: 'graph.bar',
    label: 'Graph · barras',
    question: 'ranking / comparação entre categorias',
    breaks: [
      {
        quando: 'há VÁRIAS observações por grupo — a barra, mesmo com barra de erro, esconde a dispersão',
        use: 'graph.range',
        // média/mediana por grupo = há várias observações por trás de cada barra
        check: { classe: 'estatico', medir: 'agregacao', de: 'metricasPlotadas', op: 'em', limite: ['avg', 'median'] },
      },
      {
        quando: 'passa de ~40 categorias E a pergunta é composição (quanto cada parte é do todo)',
        use: 'graph.treemap',
        check: { classe: 'dado', medir: 'distinct', de: 'dim0', op: '>', limite: 40 },
      },
      {
        quando: 'passa de ~40 categorias e a comparação precisa ser precisa',
        use: 'tabular',
        check: { classe: 'dado', medir: 'distinct', de: 'dim0', op: '>', limite: 40 },
      },
    ],
    fallback: 'tabular',
    planHint:
      'orientation: horizontal quando o rótulo da categoria é TEXTO LONGO (nome de instituição, periódico, editora, área) ou passa de ~12 categorias — em pé o rótulo inclina 30° e o eixo corta. Vertical (padrão) para poucas categorias curtas e para qualquer coisa ordenada no tempo.',
    queryCount: 1,
    requires: (vb) => need((vb.dims || []).length === 1 && (vb.metrics || []).length >= 1, 'precisa de exatamente 1 dimensão e ≥1 métrica'),
    compile: (ctx) => oneQuery(ctx, (vb, qn) => chartBody('BarChart', vb, qn)),
  },
  {
    id: 'graph.line',
    label: 'Graph · linha (tempo)',
    question: 'evolução ao longo do tempo',
    breaks: [
      {
        quando: 'passa de ~5 séries — vira espaguete e nenhuma fica legível',
        use: 'nested',
        check: { classe: 'estatico', medir: 'metricasPlotadas', op: '>', limite: 5 },
      },
    ],
    fallback: 'tabular',
    queryCount: 1,
    requires: (vb, source) =>
      need(
        (vb.dims || []).length === 1 && (vb.metrics || []).length >= 1 && isTemporalDim(vb.dims[0], source),
        'precisa de 1 dimensão TEMPORAL (ano/data/mês) e ≥1 métrica'
      ),
    // O SQL da fonte ordena por MÉTRICA desc (top-N). Num eixo de tempo isso
    // embaralha a série: o eixo X é categórico e segue a ordem das linhas.
    // Reordena CRONOLOGICAMENTE por fora — o recorte (filtros/limit) fica
    // intacto na subquery, só a apresentação muda.
    compile: (ctx) => {
      const vb = ctx.vb;
      const name = vb.queries?.[0]?.name || vb.id;
      const base = String(ctx.baseSql).trim();
      const indent = base.split('\n').map((l) => '  ' + l).join('\n');
      const sql = `select * from (\n${indent}\n) t\norder by ${q(dimAlias(vb.dims[0]))}`;
      return { queries: [{ name, sql }], body: chartBody('LineChart', vb, name) };
    },
  },
  {
    // Dispersão/bolhas: o plano cartesiano de DUAS métricas — a forma de
    // leitura de painéis de posicionamento (especialização × participação,
    // risco × retorno). Convenção da seleção, sem papéis:
    //   métrica 1 = eixo X · métrica 2 = eixo Y · métrica 3 (opcional) = tamanho
    //   dimensão 1 = rótulo do ponto · dimensão 2 (opcional) = série (cor)
    id: 'graph.bubble',
    label: 'Graph · bolhas (dispersão)',
    question: 'posição em DUAS medidas (ex.: volume × eficiência)',
    breaks: [
      {
        quando: 'a 3ª métrica precisa ser LIDA com precisão — área é mal percebida, ela só ordena',
        use: 'tabular',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
      {
        quando: 'passa de ~500 pontos — eles se sobrepõem e a concentração some debaixo da mancha',
        use: 'graph.density',
        check: { classe: 'dado', medir: 'distinct', de: 'dim0', op: '>', limite: 500 },
      },
    ],
    fallback: 'tabular',
    queryCount: 1,
    requires: (vb) =>
      need(
        (vb.dims || []).length >= 1 && (vb.metrics || []).length >= 2,
        'precisa de ≥1 dimensão (rótulo) e ≥2 métricas (X e Y; a 3ª vira o tamanho da bolha)'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const mets = vb.metrics || [];
        const ms = mets.map(metricAlias);
        const attrs = [`data={${qn}}`, `x=${ms[0]}`, `y=${ms[1]}`];
        if (ms[2]) attrs.push(`size=${ms[2]}`);
        attrs.push(`label=${dimAlias(vb.dims[0])}`);
        if (vb.dims[1]) attrs.push(`series=${dimAlias(vb.dims[1])}`);
        // Paridade com as barras: fmt e label de CADA métrica chegam ao eixo
        // que ela ocupa (x, y) e ao tooltip do tamanho. Sem isso os eixos saíam
        // crus (0,1…0,7, sem nome) enquanto a legenda já trazia o rótulo.
        const [mx, my, mz] = mets;
        if (mx?.fmt) attrs.push(`xFmt=${mx.fmt}`);
        if (my?.fmt) attrs.push(`yFmt=${my.fmt}`);
        if (mx?.label) attrs.push(`xAxisTitle="${attrEsc(mx.label)}"`);
        if (my?.label) attrs.push(`yAxisTitle="${attrEsc(my.label)}"`);
        if (mz?.fmt) attrs.push(`sizeFmt=${mz.fmt}`);
        if (mz?.label) attrs.push(`sizeLabel="${attrEsc(mz.label)}"`);
        return `<BubbleChart ${attrs.join(' ')}${refAttr(vb)}/>`;
      }),
  },
  {
    id: 'group',
    label: 'Group (cruzamento de 2 dimensões: barra empilhada; tabela acima disso)',
    question: 'cruzamento de 2+ dimensões',
    // O caso EXATO de 2 dimensões e 1 métrica é uma barra empilhada: a 1ª
    // dimensão no eixo, a 2ª nas séries, a métrica na altura. Fora dele — 3+
    // dimensões ou 2+ métricas — nenhuma barra carrega a seleção, e o estilo
    // continua sendo a tabela ordenada que sempre foi.
    breaks: [
      {
        quando: 'passa de ~8 categorias na 2ª dimensão — a pilha vira faixa ilegível',
        use: 'tabular',
        // só no cruzamento simples: fora dele o group já é tabela, não pilha
        check: { classe: 'dado', medir: 'distinct', de: 'dim1', op: '>', limite: 8, so: 'cruzamentoSimples' },
      },
      {
        quando: 'a pergunta é a magnitude de UMA série, não a composição',
        use: 'graph.bar',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
    ],
    fallback: 'tabular',
    queryCount: 1,
    requires: (vb) => need((vb.dims || []).length >= 2, 'precisa de ≥2 dimensões'),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => (ehCruzamentoSimples(vb) ? grupoEmpilhado(vb, qn) : dataTableBody(vb, qn))),
  },
  {
    id: 'freeform',
    label: 'Freeform (BigValues)',
    question: 'número de cabeçalho, sem recorte',
    queryCount: 1,
    requires: (vb) => need((vb.metrics || []).length >= 1, 'precisa de ≥1 métrica'),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) =>
        (vb.metrics || [])
          .map(
            (m) =>
              `<BigValue data={${qn}} value=${metricAlias(m)} title="${attrEsc(m.label || metricAlias(m))}"${m.fmt ? ` fmt=${m.fmt}` : ''}/>`
          )
          .join('\n')
      ),
  },
  {
    // Estilo por PAPÉIS: ignora a seleção do canvas — o SQL projeta as colunas
    // mapeadas (papel→coluna) direto da fonte.
    id: 'connectionmap',
    label: 'ConnectionMap (arcos geográficos)',
    question: 'origem → destino geográfico',
    queryCount: 1,
    roles: [
      { key: 'fromName', label: 'origem — nome', accepts: 'string' },
      { key: 'fromLat', label: 'origem — latitude', accepts: 'number' },
      { key: 'fromLon', label: 'origem — longitude', accepts: 'number' },
      { key: 'toName', label: 'destino — nome', accepts: 'string' },
      { key: 'toLat', label: 'destino — latitude', accepts: 'number' },
      { key: 'toLon', label: 'destino — longitude', accepts: 'number' },
      { key: 'weight', label: 'peso (largura do arco)', accepts: 'number', optional: true },
    ],
    requires: (vb, source) => checkRoles(vb, source, ['fromName', 'fromLat', 'fromLon', 'toName', 'toLat', 'toLon'], ['weight']),
    compile: (ctx) => {
      const vb = ctx.vb;
      const r = vb.roles || {};
      const name = vb.queries?.[0]?.name || vb.id;
      const keys = ['fromName', 'fromLat', 'fromLon', 'toName', 'toLat', 'toLon', ...(r.weight ? ['weight'] : [])];
      const cols = [...new Set(keys.map((k) => r[k]))];
      // `limit` (bloco semântico) corta as ligações FRACAS antes de desenhar:
      // com o peso mapeado, ficam as N mais pesadas. Sem limit (bloco cru), a
      // saída é a de sempre.
      const corte = vb.limit ? (r.weight ? '\norder by ' + q(r.weight) + ' desc' : '') + '\nlimit ' + Number(vb.limit) : '';
      const sql = (ctx.ctePrefix || '') + 'select ' + cols.map(q).join(', ') + '\nfrom ' + q(fromTable(vb, ctx)) + whereOf(vb, ctx) + corte;
      const attrs = keys.map((k) => `${k}=${r[k]}`).join(' ');
      const map = r.map === 'brazil' ? 'brazil' : 'world';
      return { queries: [{ name, sql }], body: `<ConnectionMap data={${name}} map=${map} ${attrs}/>` };
    },
  },
  {
    // MULTI-QUERY (spec §4): nodes derivados dos dois lados das arestas + edges
    // no contrato do componente (source_id/target_id/target_name[/weight]).
    id: 'collabgraph',
    label: 'CollaborationGraph (rede, 2 queries)',
    question: 'rede de conexões entre nós',
    queryCount: 2,
    roles: [
      { key: 'source', label: 'aresta — origem (id)', accepts: 'string' },
      { key: 'target', label: 'aresta — destino (id)', accepts: 'string' },
      { key: 'label', label: 'rótulo do destino', accepts: 'string', optional: true },
      { key: 'weight', label: 'peso da aresta', accepts: 'number', optional: true },
    ],
    requires: (vb, source) => checkRoles(vb, source, ['source', 'target'], ['label', 'weight']),
    compile: (ctx) => {
      const vb = ctx.vb;
      const r = vb.roles || {};
      const pre = ctx.ctePrefix || '';
      const src = q(fromTable(vb, ctx));
      const W = whereOf(vb, ctx);
      const lbl = q(r.label || r.target);
      const nodesName = vb.id + '_nodes';
      const edgesName = vb.id + '_edges';
      const nodes =
        pre +
        `select distinct ${q(r.source)} as id, ${q(r.source)} as label from ${src}${W}\n` +
        `union\nselect distinct ${q(r.target)} as id, ${lbl} as label from ${src}${W}`;
      const edges =
        pre +
        `select ${q(r.source)} as source_id, ${q(r.target)} as target_id, ${lbl} as target_name` +
        (r.weight ? `, ${q(r.weight)} as weight` : '') +
        `\nfrom ${src}${W}`;
      const tag =
        // query entre chaves: no Evidence, sem elas o componente recebe o TEXTO
        // do nome; o parser do console aceita as duas formas.
        `<CollaborationGraph nodes={${nodesName}} edges={${edgesName}} nodeId=id nodeLabel=label` +
        (r.weight ? ' edgeWeight=weight' : '') +
        ' layout="force-directed"/>';
      return { queries: [{ name: nodesName, sql: nodes }, { name: edgesName, sql: edges }], body: tag };
    },
  },
  {
    id: 'areamap',
    label: 'Mapa (Brasil por UF)',
    question: 'distribuição geográfica por UF',
    breaks: [
      {
        quando: 'a métrica é CONTAGEM ABSOLUTA — o coroplético colore população e tamanho da UF, não a taxa',
        use: 'pointmap',
        check: { classe: 'estatico', medir: 'natureza', de: 'metric0', op: '=', limite: 'extensiva' },
      },
    ],
    fallback: 'graph.bar',
    queryCount: 1,
    requires: (vb) => {
      const d = (vb.dims || [])[0];
      return need((vb.dims || []).length === 1 && (vb.metrics || []).length >= 1 && !!d && isUfColumn(d.column), GEO_REASON);
    },
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        // fmt da métrica, como o yFmt dos gráficos: sem ele o mapa mostra a
        // taxa crua ("0,539") no rótulo, na legenda e no tooltip.
        const fmt = (vb.metrics || [])[0]?.fmt;
        return `<AreaMap data={${qn}} areaCol=${dimAlias(vb.dims[0])} value=${metricAlias(vb.metrics[0])} geoId=sigla${fmt ? ` fmt=${fmt}` : ''}/>`;
      }),
  },
  {
    // INTERVALO: a forma que consome a dispersão do catálogo (p25/mediana/p75).
    // Convenção de ordem, como no graph.bubble — sem papéis a configurar:
    //   métrica 1 = mínimo · métrica 2 = centro · métrica 3 = máximo
    // Três barras lado a lado mostram três números; uma haste mostra a FAIXA.
    id: 'graph.treemap',
    label: 'Graph · treemap (composição)',
    question: 'composição: quanto cada parte representa do todo',
    breaks: [
      {
        quando: 'a métrica pode ser NEGATIVA — área não representa sinal, e o valor some do gráfico',
        use: 'graph.bar',
        check: { classe: 'dado', medir: 'min', de: 'metric0', op: '<', limite: 0 },
      },
      {
        quando: 'a comparação entre partes precisa ser lida com precisão — área é mal percebida',
        use: 'tabular',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
    ],
    fallback: 'graph.bar',
    queryCount: 1,
    // 2ª dimensão = aninhamento. Mais de dois níveis exigiria navegação por
    // clique, que num relatório é estado escondido: quem lê o snapshot impresso
    // não vê o mesmo que quem clicou.
    requires: (vb) =>
      need(
        (vb.dims || []).length >= 1 && (vb.dims || []).length <= 2 && (vb.metrics || []).length === 1,
        'precisa de 1 ou 2 dimensões (a 2ª aninha dentro da 1ª) e EXATAMENTE 1 métrica'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const m = (vb.metrics || [])[0];
        const dentro = (vb.dims || [])[1] ? ` inner=${dimAlias(vb.dims[1])}` : '';
        const fmt = m.fmt ? ` yFmt=${m.fmt}` : '';
        return `<Treemap data={${qn}} x=${dimAlias(vb.dims[0])}${dentro} y=${metricAlias(m)}${fmt}/>`;
      }),
  },
  {
    id: 'graph.sankey',
    label: 'Graph · sankey (fluxo)',
    question: 'para onde vai / de onde vem — fluxo entre dois conjuntos',
    breaks: [
      {
        quando: 'origem e destino são o MESMO conjunto e o fluxo volta — o sankey empilha o nó nos dois lados e a leitura se perde',
        use: 'graph.network',
        check: { classe: 'dado', medir: 'interseccao', de: ['dim0', 'dim1'], op: 'naoVazia' },
      },
      {
        quando: 'passa de ~15 nós de cada lado',
        use: 'tabular',
        // o maior dos dois lados
        check: { classe: 'dado', medir: 'distinct', de: ['dim0', 'dim1'], op: '>', limite: 15 },
      },
    ],
    fallback: 'tabular',
    queryCount: 1,
    // SEM papéis: a ORDEM das dimensões é o papel delas, como em graph.range
    // (mínimo · centro · máximo). Papéis validam contra COLUNAS CRUAS, que não
    // existem no vocabulário do catálogo, e prenderiam o estilo ao wizard.
    requires: (vb) =>
      need(
        (vb.dims || []).length === 2 && (vb.metrics || []).length === 1,
        'precisa de EXATAMENTE 2 dimensões, na ordem ORIGEM · DESTINO, e 1 métrica (a largura do fluxo)'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const m = (vb.metrics || [])[0];
        const fmt = m.fmt ? ` yFmt=${m.fmt}` : '';
        return `<SankeyDiagram data={${qn}} x=${dimAlias(vb.dims[0])} inner=${dimAlias(vb.dims[1])} y=${metricAlias(m)}${fmt}/>`;
      }),
  },
  {
    // REDE DE RELAÇÕES: quem se liga a quem. Mesma convenção de ordem do sankey
    // (dimensão 1 = ORIGEM, dimensão 2 = DESTINO, métrica = peso da ligação),
    // mas sem a premissa de fluxo conservado — e com nós que aparecem dos dois
    // lados. Os atributos do nó (rótulo, grupo, camada, valor, descrição) vêm
    // do CATÁLOGO (`node:` na dimensão), via compileSemanticBlock → vb.dims[i].node.
    id: 'graph.network',
    label: 'Graph · rede de relações',
    question: 'quem se liga a quem, e com que peso — rede de relações',
    breaks: [
      {
        quando: 'as ligações são um fluxo que se conserva de etapa em etapa — o que sai de cada nó soma o que entra',
        use: 'graph.sankey',
        naoVerificavel: 'depende do que a ligação significa (o mesmo valor passando adiante ou só uma relação), não do dado',
      },
      {
        quando: 'passa de ~60 nós de um mesmo lado (origem ou destino) — o grafo vira novelo e nenhum rótulo se lê',
        use: 'tabular',
        check: { classe: 'dado', medir: 'distinct', de: ['dim0', 'dim1'], op: '>', limite: 60 },
      },
    ],
    fallback: 'tabular',
    queryCount: 1,
    requires: (vb) =>
      need(
        (vb.dims || []).length === 2 && (vb.metrics || []).length === 1,
        'precisa de EXATAMENTE 2 dimensões, na ordem ORIGEM · DESTINO, e 1 métrica (o peso da ligação)'
      ),
    compile: (ctx) => oneQuery(ctx, (vb, qn) => relationGraphBody(vb, qn)),
  },
  {
    id: 'pointmap',
    label: 'Mapa de símbolo (Brasil por UF)',
    question: 'onde está o VOLUME — contagem absoluta no mapa',
    breaks: [
      {
        quando: 'a métrica é taxa ou percentual — aí a cor da área lê melhor que o tamanho',
        use: 'areamap',
        check: { classe: 'estatico', medir: 'natureza', de: 'metric0', op: '=', limite: 'intensiva' },
      },
      {
        quando: 'são poucos lugares e a comparação precisa ser precisa',
        use: 'graph.bar',
        naoVerificavel: 'depende da pergunta do leitor ("poucos" não tem número na fonte)',
      },
    ],
    fallback: 'graph.bar',
    queryCount: 1,
    // Mesmo contrato geográfico do areamap (isUfColumn), para que trocar de um
    // para o outro seja só trocar o `style`.
    requires: (vb) => {
      const d = (vb.dims || [])[0];
      return need((vb.dims || []).length === 1 && (vb.metrics || []).length >= 1 && !!d && isUfColumn(d.column), GEO_REASON);
    },
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const m = (vb.metrics || [])[0];
        const fmt = m.fmt ? ` fmt=${m.fmt}` : '';
        return `<PointMap data={${qn}} areaCol=${dimAlias(vb.dims[0])} value=${metricAlias(m)}${fmt} showLabels=true/>`;
      }),
  },
  {
    // MAPA DE CALOR: a matriz linhas × colunas lida pela COR. Convenção de ordem,
    // como no graph.sankey: dimensão 1 = linhas, dimensão 2 = colunas, métrica =
    // cor. A escala vem da `reference` (valor = centro divergente; par = domínio
    // da cor) — ver buildHeatmapOption. Compila para o <Heatmap> do Evidence core.
    id: 'graph.heatmap',
    label: 'Graph · mapa de calor (matriz)',
    question: 'onde a intensidade se concentra numa matriz linhas × colunas',
    breaks: [
      {
        quando: 'passa de ~60 linhas — os rótulos não se leem e cada linha vira um fio',
        use: 'tabular',
        check: { classe: 'dado', medir: 'distinct', de: 'dim0', op: '>', limite: 60 },
      },
      {
        quando: 'a métrica é CONTAGEM ABSOLUTA — a cor mostra o tamanho de cada linha, não o perfil; use uma taxa (%, quociente locacional)',
        use: 'group',
        check: { classe: 'estatico', medir: 'natureza', de: 'metric0', op: '=', limite: 'extensiva' },
      },
    ],
    fallback: 'tabular',
    planHint:
      '2 dimensões — 1ª = LINHAS, 2ª = COLUNAS — e 1 métrica (a cor), de preferência uma marcada taxa: true no catálogo. Uma 2ª métrica, opcional, desenha BARRAS NAS MARGENS: o total de cada coluna em cima e o de cada linha à direita — o TAMANHO que a taxa esconde. As barras somam as células, então a 2ª métrica TEM de ser uma marcada somável: true; sem nenhuma somável, use 1 métrica só. Para taxa com ponto neutro (quociente locacional, razão), reference: [{value: 1, label: "média"}, {value: [0, 3], label: "satura em 3"}] — valor único = centro da escala divergente, par = domínio da cor. Sem reference, a escala é sequencial. As colunas saem em diagonal (cada uma na linha do seu máximo), salvo se a dimensão das colunas for temporal ou o bloco ordenar por ela.',
    queryCount: 1,
    // 2ª métrica (opcional) = as barras das margens. A ORDEM é o papel, como no
    // graph.range: a 1ª é a cor, a 2ª o total. Que ela seja aditiva, quem confere
    // é o reportPlan (o vbDraft do requires() não carrega a agregação).
    requires: (vb) =>
      need(
        (vb.dims || []).length === 2 && [1, 2].includes((vb.metrics || []).length),
        'precisa de EXATAMENTE 2 dimensões, na ordem LINHAS · COLUNAS, e 1 métrica (a cor) — mais uma, opcional, para as barras de total nas margens'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const m = (vb.metrics || [])[0] || {};
        const [linha, coluna] = vb.dims;
        const nomesColuna = [dimAlias(coluna), coluna.dim, coluna.column].filter(Boolean);
        // Colunas em diagonal, a não ser que tenham ordem própria: o tempo, ou a
        // que o bloco pediu. Sem isso a ordem seria a do SQL (métrica desc), que
        // não quer dizer nada no eixo.
        const ordemPropria = isTemporalDim(coluna, ctx.source) || (vb.order || []).some((o) => nomesColuna.includes(o.by));
        const attrs = [`data={${qn}}`, `x=${dimAlias(coluna)}`, `y=${dimAlias(linha)}`, `value=${metricAlias(m)}`];
        if (m.fmt) attrs.push(`valueFmt=${m.fmt}`);
        if (!ordemPropria) attrs.push('xSort=diagonal');
        const marg = (vb.metrics || [])[1];
        if (marg) {
          attrs.push(`margin=${metricAlias(marg)}`);
          if (marg.fmt) attrs.push(`marginFmt=${marg.fmt}`);
          if (marg.label) attrs.push(`marginLabel="${attrEsc(marg.label)}"`);
        }
        // No mapa de calor os dois eixos são dimensões: colunas no x, linhas no y.
        return `<Heatmap ${attrs.join(' ')}${axisTitleAttrs(vb, coluna.label, linha.label)}${refAttr(vb)}/>`;
      }),
  },
  {
    id: 'graph.range',
    label: 'Graph · intervalo (faixa + centro)',
    question: 'a FAIXA onde os valores caem, não só a média',
    breaks: [
      {
        quando: 'a pergunta é a FORMA da distribuição (bimodal? cauda?) — três números não a mostram',
        use: 'graph.histogram',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
    ],
    fallback: 'tabular',
    queryCount: 1,
    requires: (vb) =>
      need(
        (vb.dims || []).length === 1 && (vb.metrics || []).length === 3,
        'precisa de 1 dimensão e EXATAMENTE 3 métricas, na ordem mínimo · centro · máximo (ex.: p25, mediana, p75)'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const [lo, mid, hi] = (vb.metrics || []).map(metricAlias);
        const fmt = (vb.metrics || [])[1]?.fmt;
        // O eixo de valor leva o nome do CENTRO: é a medida que a faixa cerca.
        const eixos = axisTitleAttrs(vb, vb.dims[0]?.label, (vb.metrics || [])[1]?.label);
        return `<RangeChart data={${qn}} x=${dimAlias(vb.dims[0])} low=${lo} mid=${mid} high=${hi}${fmt ? ` yFmt=${fmt}` : ''}${eixos}${refAttr(vb)}/>`;
      }),
  },
  {
    id: 'graph.bump',
    label: 'Graph · posição no ranking (bump)',
    question: 'quem SUBIU e quem CAIU no ranking entre períodos',
    breaks: [
      {
        quando: 'só há UM período no recorte — sem comparação não há movimento',
        use: 'graph.bar',
        check: { classe: 'dado', medir: 'distinct', de: 'dimTemporal', op: '=', limite: 1 },
      },
    ],
    fallback: 'tabular',
    planHint: '2 dimensões — uma TEMPORAL (eixo) e a entidade rankeada (uma linha cada) — e 1 métrica que seja uma POSIÇÃO declarada no catálogo (derivada posicao(m, nível)). Se o catálogo não tiver nenhuma, NÃO use este estilo e diga isso em warnings. Use bump: {top: 10} para cortar o topo.',
    queryCount: 1,
    // 2 dimensões: o tempo (eixo) e a entidade rankeada (uma linha cada).
    // 1 métrica: a POSIÇÃO. Não é "faturamento ao longo do tempo" com outro
    // eixo — é outra pergunta, e a métrica precisa ser uma posicao() do catálogo
    // (quem verifica isso é quem tem o catálogo: reportPlan e o funil).
    requires: (vb, source) => {
      const ds = vb.dims || [];
      const temporal = ds.filter((d) => isTemporalDim(d, source));
      return need(
        ds.length === 2 && temporal.length >= 1 && (vb.metrics || []).length === 1,
        'precisa de 2 dimensões (uma TEMPORAL = eixo, outra = quem é rankeado) e 1 métrica de POSIÇÃO (posicao(...) do catálogo)'
      );
    },
    compile: (ctx) => {
      const vb = ctx.vb;
      const name = vb.queries?.[0]?.name || vb.id;
      const tempo = (vb.dims || []).find((d) => isTemporalDim(d, ctx.source)) || vb.dims[0];
      const ent = (vb.dims || []).find((d) => d !== tempo);
      const x = dimAlias(tempo);
      const m = (vb.metrics || [])[0] || {};
      // Mesma razão do graph.line: o SQL da fonte ordena por métrica desc, e num
      // eixo de tempo isso embaralha a série. Reordena CRONOLOGICAMENTE por fora.
      const sql = `select * from (\n${ctx.baseSql}\n) t\norder by ${q(x)}`;
      return {
        queries: [{ name, sql }],
        body: `<LineChart data={${name}} x=${x} y=${metricAlias(m)} series=${dimAlias(ent)} yInverted=true yAxisTitle="${attrEsc(m.label || 'Posição')}"${refAttr(vb)}/>`,
      };
    },
  },
  {
    // HALTERES (SPEC_halteres.md): quanto cada um mudou entre DOIS pontos. Duas
    // formas, uma marca — A: 1 dimensão + 2 métricas (a ORDEM é o papel: início ·
    // fim, como no graph.range); B: 2 dimensões, uma TEMPORAL, + 1 métrica (o
    // menor período é o início, o maior é o fim; o pivô é no componente). Que as
    // duas métricas da forma A tenham a mesma unidade, quem confere é o
    // reportPlan: o vbDraft do requires() não carrega `fmt`.
    id: 'graph.dumbbell',
    label: 'Graph · halteres (antes × depois)',
    question: 'quanto cada um MUDOU entre dois pontos (antes × depois, previsto × realizado)',
    breaks: [
      {
        quando: 'passa de ~30 linhas — os halteres viram um pente',
        use: 'tabular',
        check: { classe: 'dado', medir: 'distinct', de: 'dimCategoria', op: '>', limite: 30 },
      },
      {
        quando: 'há MAIS DE DOIS períodos no recorte — o halteres liga só o primeiro ao último e o meio do caminho some',
        use: 'graph.line',
        check: { classe: 'dado', medir: 'distinct', de: 'dimTemporal', op: '>', limite: 2, so: 'cruzamentoSimples' },
      },
      {
        quando: 'há UM SÓ período no recorte — sem dois pontos não há mudança',
        use: 'graph.bar',
        check: { classe: 'dado', medir: 'distinct', de: 'dimTemporal', op: '=', limite: 1, so: 'cruzamentoSimples' },
      },
      {
        quando: 'a pergunta é a POSIÇÃO no ranking, não o valor',
        use: 'graph.bump',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
    ],
    fallback: 'graph.bar',
    planHint:
      'Duas formas. (A) 1 dimensão + EXATAMENTE 2 métricas da MESMA unidade, na ordem INÍCIO · FIM (dotação · pago, previsto · realizado). (B) 2 dimensões — uma TEMPORAL e a entidade — + 1 métrica, com um FILTRO que deixe só os DOIS períodos comparados (ex.: ano em [2024, 2025]); o menor vira o início e o maior, o fim. As linhas saem ordenadas pela variação (maior ganho no topo); order pela dimensão mantém a ordem dela. Até ~30 entidades.',
    queryCount: 1,
    requires: (vb, source) => {
      const ds = vb.dims || [];
      const ms = vb.metrics || [];
      const formaA = ds.length === 1 && ms.length === 2;
      const formaB = ds.length === 2 && ms.length === 1 && ds.some((d) => isTemporalDim(d, source));
      return need(
        formaA || formaB,
        'precisa de 1 dimensão + 2 métricas da mesma unidade (na ordem INÍCIO · FIM) OU de 2 dimensões (uma TEMPORAL: o menor e o maior período são início e fim) + 1 métrica'
      );
    },
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const ds = vb.dims || [];
        const ms = vb.metrics || [];
        const attrs = [`data={${qn}}`];
        let ent;
        let valorLabel;
        if (ds.length === 2) {
          const tempo = ds.find((d) => isTemporalDim(d, ctx.source)) || ds[0];
          ent = ds.find((d) => d !== tempo);
          const m = ms[0] || {};
          attrs.push(`x=${dimAlias(ent)}`, `y=${metricAlias(m)}`, `series=${dimAlias(tempo)}`);
          if (m.fmt) attrs.push(`yFmt=${m.fmt}`);
          valorLabel = m.label;
        } else {
          ent = ds[0];
          const [ini, fim] = ms;
          attrs.push(`x=${dimAlias(ent)}`, `start=${metricAlias(ini)}`, `end=${metricAlias(fim)}`);
          if (ini.label) attrs.push(`startLabel="${attrEsc(ini.label)}"`);
          if (fim.label) attrs.push(`endLabel="${attrEsc(fim.label)}"`);
          // um eixo, um formato: só quando as duas pontas o compartilham
          if (ini.fmt && ini.fmt === fim.fmt) attrs.push(`yFmt=${ini.fmt}`);
          // com 2 métricas o eixo de valor fica sem nome: a legenda nomeia as pontas
        }
        // Ordem própria só quando o bloco ordena pela ENTIDADE; senão, pela variação.
        const nomesEnt = [dimAlias(ent), ent.dim, ent.column].filter(Boolean);
        if ((vb.order || []).some((o) => nomesEnt.includes(o.by))) attrs.push('sort=query');
        return `<DumbbellChart ${attrs.join(' ')}${axisTitleAttrs(vb, ent.label, valorLabel)}/>`;
      }),
  },
  {
    id: 'graph.histogram',
    label: 'Graph · distribuição (histograma)',
    question: 'a FORMA da distribuição de uma medida (onde os valores se concentram)',
    breaks: [
      {
        quando: 'a comparação é ENTRE grupos — vários histogramas não cabem num eixo só',
        use: 'graph.range',
        naoVerificavel: 'depende da pergunta do leitor (e requires() já proíbe dimensão)',
      },
    ],
    fallback: 'graph.range',
    planHint: 'UMA única métrica. NÃO acrescente p25/mediana/p75 ao lado: a forma já mostra isso, e o bloco com 2+ métricas é RECUSADO. A métrica só NOMEIA A COLUNA a observar; a agregação dela não é aplicada — o histograma conta as LINHAS DO FATO uma a uma, pelo valor BRUTO da coluna, não por médias nem totais. Portanto NÃO escreva ressalvas dizendo que ele reflete valores agregados: ele não reflete. Use uma métrica sum/avg/min/max da medida (nunca contagem, nunca derivada) e distribution: {bins: N}, N de 5 a 100 (~24). Com mais de ~15 faixas use orientation: horizontal — o eixo contíguo NÃO inclina rótulo (inclinar sugeriria categorias independentes), então em pé o ECharts começa a pular rótulo sim, rótulo não.',
    queryCount: 1,
    // 1 métrica: é o PONTEIRO para a coluna observada, não uma série.
    // 0 dimensões: comparar distribuições entre grupos é pequenos múltiplos,
    // não um eixo com grupo×faixa (5 regiões × 24 faixas = 120 barras ilegíveis).
    requires: (vb) =>
      need(
        (vb.metrics || []).length === 1 && !(vb.dims || []).length,
        'precisa de EXATAMENTE 1 métrica (a medida observada) e NENHUMA dimensão — as faixas já são o eixo'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const m = (vb.metrics || [])[0] || {};
        const titulo = m.label ? ` xAxisTitle="${attrEsc(m.label)}"` : '';
        // contiguous: as barras se encostam. É o que distingue, para quem lê,
        // uma escala CONTÍNUA fatiada de categorias independentes.
        return `<BarChart data={${qn}} x=faixa y=observacoes yFmt=num0 contiguous=true${titulo}${swapAttr(vb)} seriesLabels={["Observações"]}/>`;
      }),
  },
  {
    // DENSIDADE 2D: a dispersão de MUITOS pontos. O SQL não é o da base agregada
    // embrulhada — o funil (compileSemanticBlock) monta a grade no DuckDB a partir
    // da base SEM corte (compileDensitySql), e este corpo só desenha as células.
    // Mesma seleção do graph.bubble: dimensão = a observação, métricas = x e y.
    id: 'graph.density',
    label: 'Graph · dispersão com densidade (grade 2D)',
    question: 'como MUITOS pontos se distribuem em duas medidas — onde se concentram',
    breaks: [
      {
        quando: 'há poucas observações (menos de ~200) — cada ponto se lê sozinho, e a grade só esconde quem é quem',
        use: 'graph.bubble',
        check: { classe: 'dado', medir: 'min', de: 'totalObs', op: '<', limite: 200 },
      },
      {
        quando: 'a pergunta é QUEM está nos extremos — a grade conta, não nomeia',
        use: 'tabular',
        naoVerificavel: 'depende da pergunta do leitor, não do dado',
      },
    ],
    fallback: 'graph.bubble',
    planHint:
      '1 dimensão — a OBSERVAÇÃO: cada título, cada IES, cada autor (um ponto por membro) — e EXATAMENTE 2 métricas, na ordem X · Y. Para centenas ou milhares de pontos, onde as bolhas se sobreporiam. density: {bins: N} com N de 5 a 60 (~20) células por eixo; log: true quando as medidas têm cauda longa e são ≥ 0 (acessos, citações, valores) — sem log, quase tudo cai na primeira célula. A grade conta observações; quem são elas a tabela diz.',
    queryCount: 1,
    requires: (vb) =>
      need(
        (vb.dims || []).length === 1 && (vb.metrics || []).length === 2,
        'precisa de EXATAMENTE 1 dimensão (a observação: um ponto por membro) e 2 métricas, na ordem X · Y'
      ),
    compile: (ctx) =>
      oneQuery(ctx, (vb, qn) => {
        const [mx, my] = vb.metrics || [];
        const attrs = [`data={${qn}}`];
        if (mx?.fmt) attrs.push(`xFmt=${mx.fmt}`);
        if (my?.fmt) attrs.push(`yFmt=${my.fmt}`);
        if (vb.density?.log === true) attrs.push('log=true');
        // como na bolha, os eixos se nomeiam sem pedir: dois eixos de valor sem
        // nome não se leem
        if (mx?.label) attrs.push(`xAxisTitle="${attrEsc(mx.label)}"`);
        if (my?.label) attrs.push(`yAxisTitle="${attrEsc(my.label)}"`);
        return `<DensityChart ${attrs.join(' ')}/>`;
      }),
  },
  {
    // NESTED (F3 §5): grão-pai × grão-filho numa ÚNICA query particionada —
    // nunca N+1. `limit por grupo` = row_number() over (partition by pai).
    // Compila para o container <Repeat>, que particiona no cliente nos 3
    // ambientes; trocar childStyle troca SÓ a tag (recompilação mais barata).
    id: 'nested',
    label: 'Nested (pai → filhos, 1 query)',
    question: 'o MESMO recorte repetido para MUITOS grupos, lado a lado',
    breaks: [
      {
        quando: 'há menos de ~3 grupos — pequenos múltiplos não compensam',
        use: 'group',
        check: { classe: 'dado', medir: 'distinct', de: 'nestedParent', op: '<', limite: 3 },
      },
    ],
    fallback: 'group',
    planHint: 'declare AS DUAS dimensões em "dims" e repita os nomes em nested.parent (o que separa os painéis) e nested.child (o eixo dentro de cada painel). childStyle: tabular | graph.bar | graph.line. Use limitPerGroup ~6 e maxGroups ~12. Os painéis dividem a MESMA escala, então servem para comparar grupos.',
    queryCount: 1,
    requires: (vb) => {
      const n = vb.nested;
      if (!n || !(n.parent || []).length || !(n.child || []).length || !n.childStyle) {
        return { ok: false, needsRoles: true, reason: 'configure a divisão pai/filho e o estilo do filho (precisa de ≥2 dimensões e ≥1 métrica)' };
      }
      if ((vb.metrics || []).length < 1) return { ok: false, needsRoles: true, reason: 'precisa de ≥1 métrica (ordena o top-N por grupo)' };
      if (!['tabular', 'graph.bar', 'graph.line'].includes(n.childStyle))
        return { ok: false, needsRoles: true, reason: 'childStyle deve ser de query única: tabular, graph.bar ou graph.line' };
      return { ok: true };
    },
    compile: (ctx) => {
      const vb = ctx.vb;
      const n = vb.nested;
      const name = vb.queries?.[0]?.name || vb.id;
      const metric = metricAlias(vb.metrics[0]);
      const parents = n.parent.map(q).join(', ');
      const lim = Math.max(1, Number(n.limitPerGroup) || 10);
      const sql =
        `select * from (\n` +
        `  select b.*, row_number() over (partition by ${parents} order by ${q(metric)} desc) as _rn\n` +
        `  from (\n${String(ctx.baseSql).trim().split('\n').map((l) => '    ' + l).join('\n')}\n  ) b\n` +
        `) t\nwhere _rn <= ${lim}\norder by ${parents}, _rn`;
      const childX = n.child[0];
      // yFmt como nos gráficos de query única: sem ele os painéis saíam com o
      // eixo cru (0,4 em vez de 40%) — a escala é compartilhada, o formato também.
      const fmt = vb.metrics[0]?.fmt;
      const attrs = [
        `data={${name}}`,
        `by="${attrEsc(n.parent.join(','))}"`,
        `childStyle=${n.childStyle}`,
        `x=${childX}`,
        `y=${metric}`,
        `maxGroups=${Number(n.maxGroups) || 50}`,
        ...(fmt ? [`yFmt=${fmt}`] : []),
      ].join(' ');
      // Referência literal repetida em cada painel (ano de quebra, faixa nomeada).
      return { queries: [{ name, sql }], body: `<Repeat ${attrs}${refAttr(vb)}/>` };
    },
  },
  {
    // Pivot com COLUNAS CONGELADAS (spec §5): crosstab "static" da DataWindow.
    // O domínio da dimensão-coluna é congelado no marcador (frozenCols); compila
    // para agregação condicional — filtros mudam VALORES, nunca o conjunto de
    // colunas (layout estável em qualquer publish). "Outros" agrega o resto.
    id: 'pivot',
    label: 'Pivot (linhas × colunas × métrica)',
    question: 'matriz linhas × colunas com uma métrica',
    queryCount: 1,
    requires: (vb) => {
      const p = vb.pivot;
      if (!p || !(p.rows || []).length || !p.cols || !p.measure) {
        return { ok: false, needsRoles: true, reason: 'configure linhas × colunas × métrica (e congele as colunas)' };
      }
      if (!(p.frozenCols || []).length) {
        return { ok: false, needsRoles: true, reason: 'congele as colunas (↻) — o domínio vira parte do marcador' };
      }
      return { ok: true };
    },
    compile: (ctx) => {
      const vb = ctx.vb;
      const p = vb.pivot;
      const name = vb.queries?.[0]?.name || vb.id;
      const aliasQ = (v) => '"' + String(v).replace(/"/g, '""') + '"';
      const lit = (v) => "'" + escapeSqlValue(String(v)) + "'";
      const colExpr = `cast(${q(p.cols)} as varchar)`;
      const aggOf = (cond) =>
        p.measure.agg === 'count_distinct'
          ? `count(distinct case when ${cond} then ${q(p.measure.column)} end)`
          : `${p.measure.agg}(case when ${cond} then ${q(p.measure.column)} end)`;
      const frozen = p.frozenCols || [];
      const selects = [
        ...p.rows.map((r) => q(r)),
        ...frozen.map((v) => `${aggOf(`${colExpr} = ${lit(v)}`)} as ${aliasQ(v)}`),
        ...(p.others !== false ? [`${aggOf(`${colExpr} not in (${frozen.map(lit).join(', ')})`)} as ${aliasQ('Outros')}`] : []),
      ];
      const sql =
        (ctx.ctePrefix || '') +
        'select ' + selects.join(',\n       ') +
        '\nfrom ' + q(fromTable(vb, ctx)) +
        whereOf(vb, ctx) +
        '\ngroup by ' + p.rows.map((_, i) => i + 1).join(', ') +
        '\norder by ' + p.rows.map((_, i) => i + 1).join(', ');
      const cols = [
        ...p.rows.map((r) => `  <Column id=${r}/>`),
        ...frozen.map((v) => `  <Column id="${attrEsc(v)}"/>`),
        ...(p.others !== false ? ['  <Column id="Outros"/>'] : []),
      ];
      return { queries: [{ name, sql }], body: `<DataTable data={${name}}>\n${cols.join('\n')}\n</DataTable>` };
    },
  },
];

export const styleById = (id) => STYLES.find((s) => s.id === id) || null;

function oneQuery(ctx, bodyFn) {
  const vb = ctx.vb;
  const name = vb.queries?.[0]?.name || vb.id;
  return { queries: [{ name, sql: ctx.baseSql }], body: bodyFn(vb, name) };
}

// params (Passo 3) -----------------------------------------------------------
// v1: só enum. Declaração → input derivado: query de opções + <Dropdown> com
// "Todos" (%) e predicado LIKE no SQL (injetado pelo sqlgen via buildSql(..., params)).

export function paramOptsQueryName(vb, p) {
  return `${vb.id}_${p.name}_opts`;
}

/**
 * `ctePrefix`: para fontes kind query/model, o SQL da fonte vira CTE — o
 * prefixo (`with "nome" as (...)\n`) entra em TODAS as queries do bloco.
 */
export function compileParamInputs(vb, ctePrefix = '', optsSqlFor = null) {
  const segments = [];
  for (const p of vb.params || []) {
    const title = attrEsc(p.label || p.name);
    if (p.type === 'enum') {
      const optsName = paramOptsQueryName(vb, p);
      const optsSql = optsSqlFor
        ? optsSqlFor(p)
        : ctePrefix +
          `select distinct cast(${q(p.from)} as varchar) as value\nfrom ${q(fromTable(vb, null))}\nwhere ${q(p.from)} is not null\norder by 1`;
      segments.push('```sql ' + optsName + '\n' + optsSql + '\n```');
      const todos = (p.default ?? '%') === '%' ? '<DropdownOption value="%" valueLabel="Todos"/>' : '';
      // Sem "Todos", o seletor abre num valor declarado (ex.: Brasil) — sem
      // defaultValue ele abriria na 1ª opção da lista, em ordem alfabética.
      const padrao = todos ? '' : ` defaultValue="${attrEsc(p.default)}"`;
      segments.push(`<Dropdown name=${p.name} data={${optsName}} value=value title="${title}"${padrao}>${todos}</Dropdown>`);
    } else if (p.type === 'text') {
      segments.push(`<TextInput name=${p.name} title="${title}" defaultValue="${attrEsc(p.default ?? '%')}"/>`);
    } else if (p.type === 'number') {
      const min = p.min ?? 0;
      const max = p.max ?? 100;
      const step = p.step ?? 1;
      segments.push(`<Slider name=${p.name} title="${title}" min=${min} max=${max} step=${step} defaultValue=${p.default ?? min}/>`);
    } else if (p.type === 'date') {
      segments.push(`<DateRange name=${p.name} title="${title}"/>`);
    } else {
      throw new Error(`Tipo de argumento desconhecido: ${p.type}`);
    }
  }
  return segments;
}

// compilador ------------------------------------------------------------------

/**
 * Compila o View Block completo (marcador + inputs + células sql + body +
 * fechamento) na forma canônica. `ctx = { vb, source, baseSql }` — o baseSql
 * já vem com os predicados dos params (sqlgen buildSql(model, sel, params)).
 */
export function compileViewblock(vb, ctx) {
  const style = styleById(vb.style);
  if (!style) throw new Error(`Estilo desconhecido: ${vb.style}`);
  const r = style.requires(vb, ctx.source);
  // O erro aponta a SAÍDA, não só o que falta: `fallback` é o estilo mais
  // simples que sempre serve para a mesma seleção.
  if (!r.ok)
    throw new Error(
      `Seleção não atende o contrato de "${vb.style}": ${r.reason}` +
        (style.fallback ? ` — para esta seleção, use "${style.fallback}"` : '')
    );

  const paramSegments = compileParamInputs(vb, ctx.ctePrefix || '', ctx.optsSqlFor || null);
  const compiled = style.compile({ ...ctx, vb });

  // o marcador registra as queries REALMENTE emitidas (multi-query na F2/M7)
  const meta = { ...vb, queries: compiled.queries.map(({ name }) => ({ name, sql: null })) };

  const segments = [
    serializeVbMeta(meta),
    ...paramSegments,
    ...compiled.queries.map((cq) => '```sql ' + cq.name + '\n' + String(cq.sql).trim() + '\n```'),
    compiled.body,
    '<!-- /viewblock -->',
  ];
  return segments.join('\n\n');
}

// ---------------------------------------------------------------------------
// MENU DO AGENTE, GERADO DO REGISTRO.
//
// Antes, o prompt do planejador repetia à mão o que o registro já dizia em
// código: a lista de estilos, o contrato de cada um e as instruções de config.
// Toda frente nova (graph.range, graph.histogram, graph.bump) exigia editar os
// dois — e um dos dois ia ficar para trás. Agora há uma fonte só.
//
// O texto do CONTRATO é o `reason` do próprio `requires()` — a mesma string que
// o compilador devolve ao recusar. Não dá para o prompt prometer uma coisa e a
// validação cobrar outra: é o mesmo objeto.
//
// `question` diz quando escolher; `breaks` diz o que INVALIDA o estilo mesmo
// com o contrato atendido (condições que dependem do DADO, não da seleção, que
// é justamente o que requires() não alcança); `fallback` diz para onde ir.
export function styleMenuLines(ids) {
  const sel = (ids || STYLES.map((s) => s.id)).map(styleById).filter(Boolean);
  const vazio = { dims: [], metrics: [], params: [], roles: {}, source: { kind: 'semantic' } };
  const fonte = { name: '', columns: [] };
  const contratoDe = (s) => {
    try {
      const r = s.requires(vazio, fonte);
      return r.ok ? 'sem exigência de aridade' : r.reason;
    } catch {
      return 'sem exigência de aridade';
    }
  };
  // Quebra em ~105 colunas, indentando a continuação — um prompt com linhas de
  // 190 colunas fica ilegível e o modelo perde o fim da frase.
  // A PRIMEIRA linha fica rente à margem (é um marcador de primeiro nível);
  // só as continuações são indentadas.
  const envolve = (texto, indent) => {
    const linhas = [];
    let linha = '';
    for (const p of String(texto).split(' ')) {
      if (linha && (linha + ' ' + p).length > 105) {
        linhas.push((linhas.length ? indent : '') + linha);
        linha = '';
      }
      linha = linha ? linha + ' ' + p : p;
    }
    if (linha) linhas.push((linhas.length ? indent : '') + linha);
    return linhas;
  };
  // TRÊS visões, não uma. Medido: colapsar tudo num bloco indentado por estilo
  // — tudo no mesmo peso visual — fez o planejador violar contrato em 4 de 4
  // execuções e parar de escolher graph.histogram. Cada visão tem um trabalho:
  // o cardápio serve para ESCOLHER, os contratos para não violar aridade, os
  // "não use" para não errar a premissa. A fonte continua sendo uma só.
  const largura = 58;
  const out = ['- ESCOLHA O ESTILO PELA PERGUNTA, não por hábito. Tabela e barra NÃO são o padrão:'];
  for (const s of sel) {
    const q = s.question || s.label;
    out.push(`    · ${q} ${'.'.repeat(Math.max(1, largura - q.length))} ${s.id}`);
  }
  out.push(
    ...envolve(
      '- CONTRATOS (o compilador RECUSA o bloco que não atender): ' +
        sel.map((s) => `${s.id} ${contratoDe(s).replace(/^precisa de /, 'precisa de ')}`).join('; ') +
        '.',
      '  '
    )
  );
  const naoUse = sel.flatMap((s) => (s.breaks || []).map((b) => `${s.id} quando ${b.quando} → use ${b.use}`));
  if (naoUse.length) out.push(...envolve('- NÃO use: ' + naoUse.join('; ') + '.', '  '));
  for (const s of sel) if (s.planHint) out.push(...envolve(`- ${s.id}: ${s.planHint}`, '  '));
  // As opções de bloco fecham o cardápio: sem elas o planejador só escolhe
  // ENTRE estilos, e toda página sai com a ordem, a orientação e a escala
  // padrão — que é como um relatório fica previsível.
  out.push('- OPÇÕES DE BLOCO (valem junto de qualquer estilo compatível; omitidas, a saída é a padrão):');
  // `ids` (o argumento) pode vir vazio; quem manda é a seleção resolvida.
  const idsDoMenu = sel.map((s) => s.id);
  for (const o of BLOCK_OPTIONS) {
    const onde = o.onde(idsDoMenu);
    // Opção sem nenhum estilo compatível NO CARDÁPIO não entra: seria convite
    // a usar um estilo que o agente não pode propor.
    if (onde) out.push(...envolve(`    · ${o.chave} [${onde}] — ${o.oQue}`, '      '));
  }
  return out;
}
