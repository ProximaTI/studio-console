// Linter de compatibilidade Evidence.dev.
// A console é para PROTOTIPAR; o deploy final é um Evidence on-premise, onde a
// sintaxe Evidence é canônica. Este módulo avisa, ainda no editor, o que vai
// quebrar ou renderizar diferente no deploy — antes da surpresa.
//
// Níveis:
//   error — vai quebrar no Evidence (ou em ambos)
//   warn  — exige ação antes do deploy (sintaxe/componente a ajustar)
//   info  — funciona, mas com diferença ou atenção necessária
//
// As tabelas de componentes são CURADAS (Evidence core-components ~v40); ajuste
// aqui quando a versão-alvo do Evidence mudar.
import { parseBlocks, parseFrontmatter } from './parser.js';

// Componentes que a console renderiza (registry de web/src/render/markdown.tsx
// + shared/publishRender.js). Manter em sincronia ao adicionar componentes.
const CONSOLE_COMPONENTS = new Set([
  'BigValue', 'BarChart', 'LineChart', 'BubbleChart', 'DataTable', 'Column',
  'Dropdown', 'DropdownOption', 'ConnectionMap', 'CollaborationGraph',
  'Note', 'LinkButton', 'Grid', 'Card', 'CardTitle', 'CardBody',
  'Tabs', 'Tab', 'Details', 'Value', 'AreaMap', 'div',
  'TextInput', 'Slider', 'DateRange', 'Repeat', 'RangeChart', 'PointMap', 'Treemap', 'SankeyDiagram',
  'RelationGraph', 'Heatmap', 'DumbbellChart', 'DensityChart',
]);

// Componentes do Evidence core (docs.evidence.dev). Lista curada.
const EVIDENCE_COMPONENTS = new Set([
  'Accordion', 'AccordionItem', 'Alert', 'AreaChart', 'AreaMap', 'BarChart',
  'BigLink', 'BigValue', 'BoxPlot', 'BubbleChart', 'BubbleMap', 'ButtonGroup',
  'ButtonGroupItem', 'CalendarHeatmap', 'Checkbox', 'Column', 'DataTable',
  'DateRange', 'Delta', 'Details', 'DimensionGrid', 'Dropdown', 'DropdownOption',
  'ECharts', 'Embed', 'FunnelChart', 'Grid', 'Heatmap', 'Histogram', 'Info',
  'LastRefreshed', 'LineBreak', 'LineChart', 'LinkButton', 'Modal', 'Note',
  'PointMap', 'SankeyDiagram', 'ScatterPlot', 'Slider', 'Sparkline',
  'Tab', 'Tabs', 'TextInput', 'Value',
]);

// Custom na console: no Evidence exigem um componente Svelte instalado no projeto.
const CUSTOM_NEEDS_PORT = {
  CollaborationGraph:
    'grafo de rede da console (mesmo motor do RelationGraph) — no deploy Evidence, copie para components/ os portes de evidence-components/ (CollaborationGraph.svelte e RelationGraph.svelte), o helper studioEvidence.js e o motor (shared/relationGraph.js + format.js + designTokens.js)',
  ConnectionMap:
    'mapa de conexões da console — não existe no Evidence core; no deploy Evidence, copie para components/ o porte evidence-components/ConnectionMap.svelte, o helper studioEvidence.js e o motor (shared/mapOption.js + format.js + designTokens.js), e os contornos web/public/maps/*.geo.json para static/maps/',
  Repeat:
    'container Nested (F3) — não existe no Evidence core; no deploy Evidence, copie para components/ o porte evidence-components/Repeat.svelte, o helper studioEvidence.js e o motor (shared/smallMultiples.js + chartOption.js + format.js + designTokens.js)',
  Treemap:
    'composição hierárquica — não existe no Evidence core (o core tem apenas a família de barras para parte-de-um-todo); no deploy Evidence, copie para components/ o porte evidence-components/Treemap.svelte, o helper studioEvidence.js e o motor (shared/chartOption.js + smallMultiples.js + format.js + designTokens.js)',
  RelationGraph:
    'grafo de relações da console (rede ou camadas; clique isola as relações de um nó) — não existe no Evidence core; no deploy Evidence, copie para components/ o porte evidence-components/RelationGraph.svelte, o helper studioEvidence.js e o motor (shared/relationGraph.js + format.js + designTokens.js)',
  DensityChart:
    'dispersão com densidade (grade 2D) da console — não existe no Evidence core (o <ScatterPlot> desenha cada ponto, e com milhares deles a concentração some); a query é a da grade que o compilador monta no banco; no deploy Evidence, copie para components/ o porte evidence-components/DensityChart.svelte, o helper studioEvidence.js e o motor (shared/chartOption.js + smallMultiples.js + format.js + designTokens.js)',
  DumbbellChart:
    'halteres (antes × depois) da console — não existe no Evidence core (o mais próximo seria um <BarChart> agrupado, que mostra os dois valores mas não a variação); no deploy Evidence, copie para components/ o porte evidence-components/DumbbellChart.svelte, o helper studioEvidence.js e o motor (shared/chartOption.js + smallMultiples.js + format.js + designTokens.js)',
  RangeChart:
    'marca de intervalo (faixa + centro) da console — o equivalente mais próximo no Evidence core é <BoxPlot>, que tem outra premissa de entrada (linhas cruas, não p25/mediana/p75 já agregados); no deploy Evidence, copie para components/ o porte evidence-components/RangeChart.svelte, o helper studioEvidence.js e o motor (shared/chartOption.js + smallMultiples.js + format.js + designTokens.js)',
};

// Existem na console mas NÃO no Evidence core.
const NOT_IN_EVIDENCE = {
  Card: 'não existe no Evidence core — no deploy, troque por <Grid> + markdown, <BigLink> ou HTML',
  CardTitle: 'não existe no Evidence core — use um heading markdown (##) no lugar',
  CardBody: 'não existe no Evidence core — o conteúdo pode ficar direto no container',
};

// Renderizam DIFERENTE na console (funcionam nos dois lados).
const RENDER_DIFF = {
  SankeyDiagram:
    'o <SankeyDiagram> do Evidence nomeia as colunas por sourceCol/targetCol/valueCol; o da console usa x (origem), inner (destino) e y (métrica), a mesma convenção dos outros gráficos. Mesmo nome e mesma marca, atributos diferentes — a página migra trocando os nomes',
  PointMap:
    'o <PointMap> do Evidence espera LATITUDE e LONGITUDE por linha; o da console recebe a SIGLA da UF e resolve o centróide internamente. Mesmo nome, contrato diferente — a página não migra sem trocar as colunas',
  Tabs: 'a console empilha os painéis um abaixo do outro; no Evidence viram abas reais',
  Heatmap:
    'o <Heatmap> da console lê a escala de refLine (a reference do bloco: valor = centro divergente, par = domínio da cor) e põe as colunas em diagonal (xSort=diagonal); o do Evidence usa colorScale, min e max e a ordem dos dados — no deploy, traduza a escala para colorScale/min/max. As barras de total nas margens (margin=) não existem no Evidence: lá o mapa sai sem elas',
};

// Tags HTML comuns são válidas nos dois lados (markdown aceita HTML).
const HTML_TAGS = new Set([
  'div', 'span', 'p', 'a', 'b', 'i', 'u', 'em', 'strong', 'br', 'hr', 'img',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'code', 'pre',
  'details', 'summary', 'section', 'small', 'sub', 'sup',
]);

/** Queries externas do frontmatter: [{ name, file }] (para o chamador buscar e lintar). */
export function frontmatterQueries(mdSource) {
  const { meta } = parseFrontmatter(mdSource);
  return meta?.queries || [];
}

/**
 * Linta uma página .md (e opcionalmente as queries externas já resolvidas).
 * @param {string} mdSource fonte da página
 * @param {{queries?: {name:string, sql:string}[]}} opts .sql do frontmatter
 * @returns {{level:'error'|'warn'|'info', code:string, message:string, context:string}[]}
 */
export function lintEvidenceCompat(mdSource, opts = {}) {
  const findings = [];
  const seen = new Set();
  const add = (level, code, message, context) => {
    const k = code + '|' + context + '|' + message;
    if (seen.has(k)) return;
    seen.add(k);
    findings.push({ level, code, message, context });
  };

  let blocks;
  try {
    blocks = parseBlocks(mdSource);
  } catch (e) {
    add('error', 'parse', 'falha ao parsear a página: ' + (e?.message || e), 'página');
    return findings;
  }

  // Pré-passo: inputs de TEXTO PLANO (TextInput/Slider) — para esses, o
  // canônico Evidence é ${inputs.x} SEM .value (só o Dropdown exige .value).
  const plainInputs = new Set();
  const collectPlain = (list) => {
    for (const b of list || []) {
      if (b.type === 'component') {
        if ((b.name === 'TextInput' || b.name === 'Slider') && b.attrs?.name) plainInputs.add(b.attrs.name);
        if (b.children) collectPlain(b.children);
      }
    }
  };
  collectPlain(blocks);

  const walk = (list) => {
    for (const b of list || []) {
      if (b.type === 'component') {
        const n = b.name;
        if (CUSTOM_NEEDS_PORT[n]) add('warn', 'custom-component', CUSTOM_NEEDS_PORT[n], `<${n}>`);
        else if (NOT_IN_EVIDENCE[n]) add('warn', 'console-only', NOT_IN_EVIDENCE[n], `<${n}>`);
        else if (RENDER_DIFF[n]) add('info', 'render-diff', RENDER_DIFF[n], `<${n}>`);
        else if (!CONSOLE_COMPONENTS.has(n) && !EVIDENCE_COMPONENTS.has(n) && !HTML_TAGS.has(n.toLowerCase()))
          add('error', 'unknown-component', 'componente desconhecido — não existe na console nem no Evidence core', `<${n}>`);
        else if (EVIDENCE_COMPONENTS.has(n) && !CONSOLE_COMPONENTS.has(n))
          add('info', 'console-missing', 'existe no Evidence, mas a console ainda não renderiza (o preview mostra fallback)', `<${n}>`);
        if (b.children) walk(b.children);
      }
      if (b.type === 'sql') lintSql(b.sql, '```sql ' + b.name, add, plainInputs);
      if (b.type === 'md') lintInline(b.text, add);
    }
  };
  walk(blocks);
  for (const q of opts.queries || []) lintSql(q.sql, 'queries/' + q.name, add, plainInputs);

  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level]);
  return findings;
}

function lintSql(sql, context, add, plainInputs = new Set()) {
  const s = String(sql || '');
  // ${inputs.x} sem .value: para DROPDOWN o Evidence exige .value (o atalho só
  // funciona na console). TextInput/Slider usam ${inputs.x} — canônico, sem aviso.
  for (const m of s.matchAll(/\$\{\s*inputs\.([A-Za-z_]\w*)\s*\}/g)) {
    if (plainInputs.has(m[1])) continue;
    add('warn', 'inputs-no-value', `no Evidence use \${inputs.${m[1]}.value} — o atalho sem .value só funciona na console`, context);
  }
  // Alias legado ${$page.params.x} -> canônico ${params.x}.
  for (const m of s.matchAll(/\$\{\s*\$page\.params\.([A-Za-z_]\w*)\s*\}/g)) {
    add('warn', 'page-params-alias', `sintaxe legada — o canônico Evidence é \${params.${m[1]}}`, context);
  }
  // Scan AO VIVO em página (Fase Fontes §1): erro — o publish vai recusar.
  if (/\b(postgres_scan|mysql_scan|sqlite_scan|read_mysql|read_postgres)\s*\(|\bATTACH\b/i.test(s)) {
    add('error', 'live-scan', 'scan ao vivo (ATTACH/postgres_scan…) não entra em página — extraia via view materializada (↻); ao vivo só no SQL Console', context);
  }
  // Tabela qualificada por schema (ex.: vendas.base): no Evidence isso exige
  // uma source com o nome do schema.
  for (const m of s.matchAll(/\b(?:from|join)\s+([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)/gi)) {
    if (m[1].toLowerCase() === 'information_schema') continue;
    add('info', 'schema-source', `"${m[1]}.${m[2]}" — no projeto Evidence, crie uma source chamada "${m[1]}" com a tabela "${m[2]}"`, context);
  }
}

function lintInline(text, add) {
  const s = String(text || '');
  // Alias legado {$page.params.x} -> canônico {params.x}.
  for (const m of s.matchAll(/\{\s*\$page\.params\.([A-Za-z_]\w*)/g)) {
    add('warn', 'page-params-alias', `sintaxe legada — o canônico Evidence é {params.${m[1]}}`, 'markdown');
  }
}
