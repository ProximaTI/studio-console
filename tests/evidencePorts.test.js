// @vitest-environment jsdom
//
// Portes Evidence (evidence-components/*.svelte) compilados com o Svelte 4 do
// Evidence (@evidence-dev/core-components pede svelte ^4.2.19) e MONTADOS num DOM.
//
// O teste reproduz a instalação que o README manda fazer num projeto Evidence: a
// pasta components/ com os .svelte ao lado do motor copiado de shared/
// (relationGraph.js, format.js). Se o motor passar a importar outro arquivo, a
// montagem quebra aqui — e o README precisa listar o arquivo novo.
//
// Única troca: o ECharts vira um dublê que registra setOption e guarda o
// handler de clique. O desenho é do motor (testado em relationGraph*.test.js);
// o que se testa aqui é o componente Svelte: props do Evidence (Query store
// iterável, $$restProps), reatividade da seleção, painel e o adaptador.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compile } from 'svelte/compiler';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTES = path.join(raiz, 'evidence-components');
// Dentro de node_modules para que 'svelte/internal' resolva subindo a árvore.
const COMP = path.join(raiz, 'node_modules', '.cache', 'evidence-ports-test', 'components');
const SVELTES = fs.readdirSync(PORTES).filter((f) => f.endsWith('.svelte'));

const ECHARTS_DUBLE = `
export const instancias = [];
export function init(el) {
  const handlers = {};
  const inst = {
    el, opcoes: [], descartada: false,
    setOption(o) { this.opcoes.push(o); },
    on(ev, fn) { handlers[ev] = fn; },
    clicar(id) { handlers.click({ dataType: 'node', data: { id } }); },
    ultima() { return this.opcoes[this.opcoes.length - 1]; },
    resize() {},
    getWidth() { return 800; },
    getHeight() { return 480; },
    dispose() { this.descartada = true; },
  };
  instancias.push(inst);
  return inst;
}
export const mapas = {};
export function registerMap(nome, geo) { mapas[nome] = geo; }
export function getMap(nome) { return mapas[nome]; }
`;

// Iterável comum (não array) — o caminho de quem não é Query.
const consulta = (rows) => ({ [Symbol.iterator]: () => rows[Symbol.iterator](), length: rows.length });

// Query do Evidence (@evidence-dev/sdk): isQuery, fetch() e um store cujo valor
// é um array-like com dataLoaded. As linhas só chegam DEPOIS do primeiro render.
function queryFalsa() {
  const subs = new Set();
  let linhas = [];
  let carregada = false;
  let fetches = 0;
  const valor = () => Object.assign([...linhas], { isQuery: true, dataLoaded: carregada });
  return {
    isQuery: true,
    get fetches() { return fetches; },
    fetch() { fetches++; return Promise.resolve(); },
    subscribe(fn) { subs.add(fn); fn(valor()); return () => subs.delete(fn); },
    get assinantes() { return subs.size; },
    publica(rows) { linhas = rows; carregada = true; subs.forEach((fn) => fn(valor())); },
  };
}

const buscas = [];
const GEO = { type: 'FeatureCollection', features: [] };

let svelte, echarts, RelationGraph, CollaborationGraph, ConnectionMap, Treemap, RangeChart, DumbbellChart, DensityChart, Repeat;

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  }; // o jsdom não tem; todo browser tem
  // contorno do mapa: o porte busca /maps/<nome>.geo.json (static/ do Evidence)
  globalThis.fetch = async (url) => {
    buscas.push(String(url));
    return { ok: true, status: 200, json: async () => GEO };
  };
  fs.rmSync(path.dirname(COMP), { recursive: true, force: true });
  fs.mkdirSync(COMP, { recursive: true });
  // a instalação do README: os motores de shared/ e o helper dos portes
  for (const f of ['relationGraph.js', 'format.js', 'mapOption.js', 'designTokens.js', 'chartOption.js', 'smallMultiples.js'])
    fs.copyFileSync(path.join(raiz, 'shared', f), path.join(COMP, f));
  const helper = fs.readFileSync(path.join(PORTES, 'studioEvidence.js'), 'utf8');
  fs.writeFileSync(path.join(COMP, 'studioEvidence.js'), helper.replace(/from ['"]echarts['"]/g, "from './echarts.js'"));
  fs.writeFileSync(path.join(COMP, 'echarts.js'), ECHARTS_DUBLE);
  for (const f of SVELTES) {
    const { js } = compile(fs.readFileSync(path.join(PORTES, f), 'utf8'), { filename: f, generate: 'dom' });
    const code = js.code
      .replace(/from ['"]echarts['"]/g, "from './echarts.js'")
      .replace(/from ['"]\.\/(\w+)\.svelte['"]/g, "from './$1.svelte.js'")
      // No Node, 'svelte' resolve para o build SSR (onMount() {} vazio); no
      // Evidence, o Vite usa a condição `browser`, cujo runtime é o de
      // svelte/internal — o mesmo onMount/onDestroy/tick.
      .replace(/from ['"]svelte['"]/g, "from 'svelte/internal'");
    // `.svelte.js`, não `.js`: em disco sem distinção de maiúsculas (Windows,
    // macOS) RelationGraph.js e o motor relationGraph.js são O MESMO arquivo.
    fs.writeFileSync(path.join(COMP, f + '.js'), code);
  }
  // runtime e componentes carregados pelo MESMO caminho: um só svelte/internal
  fs.writeFileSync(path.join(COMP, 'runtime.js'), "export { tick } from 'svelte/internal';\n");
  const imp = (f) => import(pathToFileURL(path.join(COMP, f)).href);
  svelte = await imp('runtime.js');
  echarts = await imp('echarts.js');
  RelationGraph = (await imp('RelationGraph.svelte.js')).default;
  CollaborationGraph = (await imp('CollaborationGraph.svelte.js')).default;
  ConnectionMap = (await imp('ConnectionMap.svelte.js')).default;
  Treemap = (await imp('Treemap.svelte.js')).default;
  RangeChart = (await imp('RangeChart.svelte.js')).default;
  DumbbellChart = (await imp('DumbbellChart.svelte.js')).default;
  DensityChart = (await imp('DensityChart.svelte.js')).default;
  Repeat = (await imp('Repeat.svelte.js')).default;
});

const monta = (Comp, props) => {
  const alvo = document.createElement('div');
  document.body.appendChild(alvo);
  const comp = new Comp({ target: alvo, props });
  return { comp, alvo, painel: () => alvo.querySelector('.relgraph-panel').textContent.replace(/\s+/g, ' ').trim() };
};

describe('compilação com o Svelte do Evidence', () => {
  it('todo porte compila sem erro e sem aviso', () => {
    expect(SVELTES.sort()).toEqual([
      'CollaborationGraph.svelte', 'ConnectionMap.svelte', 'DensityChart.svelte', 'DumbbellChart.svelte', 'RangeChart.svelte', 'RelationGraph.svelte', 'Repeat.svelte', 'Treemap.svelte',
    ]);
    for (const f of SVELTES) {
      const r = compile(fs.readFileSync(path.join(PORTES, f), 'utf8'), { filename: f, generate: 'dom' });
      expect(r.warnings.map((w) => `${w.code}: ${w.message}`), f).toEqual([]);
    }
  });

  it('RelationGraph.svelte declara, prop a prop, todo atributo que o motor lê', async () => {
    const { RELATION_GRAPH_ATTRS } = await import('../shared/relationGraph.js');
    const { vars } = compile(fs.readFileSync(path.join(PORTES, 'RelationGraph.svelte'), 'utf8'), { generate: 'dom' });
    const props = vars.filter((v) => v.export_name).map((v) => v.export_name);
    expect(RELATION_GRAPH_ATTRS.filter((a) => !props.includes(a))).toEqual([]);
    expect(props).toEqual(expect.arrayContaining(['data', 'nodes', 'palette']));
  });

  it('ConnectionMap.svelte declara, prop a prop, todo atributo que o motor do mapa lê', async () => {
    const { CONNECTION_MAP_ATTRS } = await import('../shared/mapOption.js');
    const { vars } = compile(fs.readFileSync(path.join(PORTES, 'ConnectionMap.svelte'), 'utf8'), { generate: 'dom' });
    const props = vars.filter((v) => v.export_name).map((v) => v.export_name);
    expect(CONNECTION_MAP_ATTRS.filter((a) => !props.includes(a))).toEqual([]);
    // e a lista cobre o que buildMapOption de fato lê
    const src = fs.readFileSync(path.join(raiz, 'shared', 'mapOption.js'), 'utf8');
    const corpo = src.slice(src.indexOf('export function buildMapOption'), src.indexOf('export function', src.indexOf('export function buildMapOption') + 10));
    const lidos = new Set([...corpo.matchAll(/\ba\.(\w+)/g)].map((m) => m[1]));
    expect([...lidos].filter((x) => !CONNECTION_MAP_ATTRS.includes(x))).toEqual([]);
  });

  it('Treemap, RangeChart e Repeat declaram, prop a prop, todo atributo do motor — e a lista cobre o que o motor lê', async () => {
    const { TREEMAP_ATTRS, RANGE_ATTRS, DUMBBELL_ATTRS, DENSITY_ATTRS } = await import('../shared/chartOption.js');
    const { REPEAT_ATTRS } = await import('../shared/smallMultiples.js');
    const casos = [
      ['Treemap.svelte', TREEMAP_ATTRS, 'chartOption.js', 'buildTreemapOption'],
      ['RangeChart.svelte', RANGE_ATTRS, 'chartOption.js', 'buildRangeOption'],
      ['DumbbellChart.svelte', DUMBBELL_ATTRS, 'chartOption.js', 'buildDumbbellOption'],
      ['DensityChart.svelte', DENSITY_ATTRS, 'chartOption.js', 'buildDensityOption'],
      ['Repeat.svelte', REPEAT_ATTRS, 'smallMultiples.js', 'repeatPlan'],
    ];
    for (const [arq, lista, modulo, fn] of casos) {
      const { vars } = compile(fs.readFileSync(path.join(PORTES, arq), 'utf8'), { generate: 'dom' });
      const props = vars.filter((v) => v.export_name).map((v) => v.export_name);
      expect(lista.filter((a) => !props.includes(a)), arq).toEqual([]);
      const src = fs.readFileSync(path.join(raiz, 'shared', modulo), 'utf8');
      const ini = src.indexOf('export function ' + fn);
      const prox = src.indexOf('\nexport ', ini + 10);
      const corpo = src.slice(ini, prox < 0 ? undefined : prox);
      const lidos = new Set([...corpo.matchAll(/\ba\.(\w+)/g)].map((m) => m[1]));
      expect(lidos.size, fn).toBeGreaterThan(0); // a varredura enxerga algo
      expect([...lidos].filter((x) => !lista.includes(x)), fn).toEqual([]);
    }
  });

  it('nenhum porte lê $$restProps (no Svelte 4 o `$:` que o lê roda em toda atualização)', () => {
    const semComentario = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\/.*$/gm, '');
    for (const f of SVELTES)
      expect(semComentario(fs.readFileSync(path.join(PORTES, f), 'utf8')), f).not.toMatch(/\$\$restProps|\$\$props/);
  });
});

describe('RelationGraph.svelte montado', () => {
  const ARESTAS = [
    { o: 'loa', o_nome: 'LOA 2026', o_grupo: 'Recursos', o_camada: 0, d: 'pag', d_nome: 'Pagamentos', d_grupo: 'Execução', d_camada: 1, v: 421.3 },
    { o: 'pag', o_nome: 'Pagamentos', o_grupo: 'Execução', o_camada: 1, d: 'els', d_nome: 'Elsevier', d_grupo: 'Fornecedores', d_camada: 2, v: 148.2 },
    { o: 'pag', o_nome: 'Pagamentos', o_grupo: 'Execução', o_camada: 1, d: 'acs', d_nome: 'ACS', d_grupo: 'Fornecedores', d_camada: 2, v: 46.0 },
  ];
  const PROPS = {
    source: 'o', target: 'd', edgeValue: 'v',
    sourceLabel: 'o_nome', sourceGroup: 'o_grupo', sourceLayer: 'o_camada',
    targetLabel: 'd_nome', targetGroup: 'd_grupo', targetLayer: 'd_camada',
    fmt: 'num1', height: 300,
  };

  it('desenha o grafo a partir de uma Query store; sem foco, o painel orienta', async () => {
    const antes = echarts.instancias.length;
    const { painel } = monta(RelationGraph, { data: consulta(ARESTAS), ...PROPS });
    await svelte.tick();
    const inst = echarts.instancias[antes];
    const serie = inst.ultima().series[0];
    expect(serie.data.map((n) => n.id).sort()).toEqual(['acs', 'els', 'loa', 'pag']);
    expect(serie.links).toHaveLength(3);
    // o porte passa o tamanho REAL do gráfico (800 × 480 no dublê): a área da
    // série é a caixa dos centros dos nós, escala 1:1 no ECharts
    const xs = serie.data.map((n) => n.x);
    expect(800 - serie.left - serie.right).toBeCloseTo(Math.max(...xs) - Math.min(...xs), 6);
    expect(painel()).toBe('Clique num nó para isolar as relações dele.');
  });

  it('clique isola: painel com valor e vizinhos; vizinho clicável; ↺ volta ao todo', async () => {
    const antes = echarts.instancias.length;
    const { alvo, painel } = monta(RelationGraph, { data: consulta(ARESTAS), ...PROPS });
    await svelte.tick();
    const inst = echarts.instancias[antes];
    inst.clicar('pag');
    await svelte.tick();
    expect(painel()).toContain('Execução');
    expect(painel()).toContain('Pagamentos');
    expect(painel()).toContain('421,3'); // valor do nó: max(entra 421,3; sai 194,2)
    expect(painel()).toContain('3 relações diretas');
    const opac = Object.fromEntries(inst.ultima().series[0].data.map((n) => [n.id, n.itemStyle.opacity]));
    expect(opac).toEqual({ loa: 1, pag: 1, els: 1, acs: 1 }); // todos vizinhos de 'pag'
    [...alvo.querySelectorAll('.relgraph-panel li button')].find((b) => b.textContent.includes('ACS')).click();
    await svelte.tick();
    expect(painel()).toContain('ACS');
    const opac2 = Object.fromEntries(inst.ultima().series[0].data.map((n) => [n.id, n.itemStyle.opacity]));
    expect(opac2).toMatchObject({ acs: 1, pag: 1, loa: 0.15, els: 0.15 });
    alvo.querySelector('.relgraph-reset').click();
    await svelte.tick();
    expect(painel()).toBe('Clique num nó para isolar as relações dele.');
    inst.clicar('els');
    await svelte.tick();
    inst.clicar('els'); // segundo clique no mesmo nó solta a seleção
    await svelte.tick();
    expect(painel()).toBe('Clique num nó para isolar as relações dele.');
  });

  it('dados novos (troca de input no Evidence) refazem o grafo e voltam ao foco declarado', async () => {
    const antes = echarts.instancias.length;
    const { comp, painel } = monta(RelationGraph, { data: consulta(ARESTAS), ...PROPS, focus: 'loa' });
    await svelte.tick();
    const inst = echarts.instancias[antes];
    expect(painel()).toContain('LOA 2026');
    inst.clicar('els');
    await svelte.tick();
    comp.$set({ data: consulta(ARESTAS.slice(0, 2)) });
    await svelte.tick();
    expect(inst.ultima().series[0].data.map((n) => n.id).sort()).toEqual(['els', 'loa', 'pag']);
    expect(painel()).toContain('LOA 2026');
    comp.$destroy();
    expect(inst.descartada).toBe(true);
  });
});

describe('CollaborationGraph.svelte (invólucro) montado', () => {
  it('contrato antigo: foco inicial, sem seta, link para /instituicao/<id>/ no painel', async () => {
    const antes = echarts.instancias.length;
    const { alvo, painel } = monta(CollaborationGraph, {
      nodes: consulta([
        { institution_id: 'A', institution_name: 'Alfa', region: 'SE', n_works: 10 },
        { institution_id: 'B', institution_name: 'Beta', region: 'S', n_works: 4 },
      ]),
      edges: consulta([{ source_id: 'A', target_id: 'B', target_name: 'Beta', collab_score: 3 }]),
      focusNodeId: 'A',
      nodeColorBy: 'region',
      nodeWeight: 'n_works',
      edgeWeight: 'collab_score',
      layout: 'force-directed',
    });
    await svelte.tick();
    const op = echarts.instancias[antes].ultima();
    expect(op.series[0].edgeSymbol).toEqual(['none', 'none']);
    expect(op.series[0].data.map((n) => n.id).sort()).toEqual(['A', 'B']);
    expect(painel()).toContain('Alfa');
    expect(painel()).toContain('— Beta');
    expect(alvo.querySelector('.relgraph-link').getAttribute('href')).toBe('/instituicao/A/');
  });
});

describe('Query do Evidence (o caso que só o projeto real mostrou)', () => {
  it('RelationGraph pede fetch(), espera dataLoaded e redesenha quando as linhas chegam', async () => {
    const antes = echarts.instancias.length;
    const q = queryFalsa();
    const { comp } = monta(RelationGraph, { data: q, source: 'o', target: 'd', edgeValue: 'v' });
    await svelte.tick();
    const inst = echarts.instancias[antes];
    expect(q.fetches).toBe(1);
    expect(inst.ultima().series[0].data).toEqual([]); // ainda carregando
    q.publica([{ o: 'A', d: 'B', v: 2 }, { o: 'B', d: 'C', v: 1 }]);
    await svelte.tick();
    expect(inst.ultima().series[0].data.map((n) => n.id).sort()).toEqual(['A', 'B', 'C']);
    comp.$destroy();
    expect(q.assinantes).toBe(0); // desassina ao sair da página
  });
});

describe('ConnectionMap.svelte montado', () => {
  const COLAB = [
    { ies_a: 'USP', lat_a: -23.56, lon_a: -46.73, ies_b: 'UFRJ', lat_b: -22.86, lon_b: -43.23, projetos: 180 },
    { ies_a: 'USP', lat_a: -23.56, lon_a: -46.73, ies_b: 'UNICAMP', lat_b: -22.82, lon_b: -47.07, projetos: 210 },
  ];
  it('baixa e registra o contorno uma vez, e desenha arcos e pontos com a Query do Evidence', async () => {
    const antes = echarts.instancias.length;
    const q = queryFalsa();
    const props = { data: q, map: 'brazil', fromName: 'ies_a', fromLat: 'lat_a', fromLon: 'lon_a', toName: 'ies_b', toLat: 'lat_b', toLon: 'lon_b', weight: 'projetos', title: 'Colaboração' };
    monta(ConnectionMap, props);
    q.publica(COLAB);
    await new Promise((r) => setTimeout(r, 0)); // o fetch do contorno é assíncrono
    await svelte.tick();
    expect(buscas).toContain('/maps/brazil.geo.json');
    expect(echarts.getMap('brazil')).toBe(GEO);
    const op = echarts.instancias[antes].ultima();
    expect(op.geo.map).toBe('brazil');
    expect(op.title.text).toBe('Colaboração');
    expect(op.series[0].data).toHaveLength(2); // arcos
    expect(op.series[1].data.map((n) => n.name).sort()).toEqual(['UFRJ', 'UNICAMP', 'USP']); // pontos
    // segundo mapa igual: não baixa de novo
    const n = buscas.length;
    monta(ConnectionMap, { ...props, data: COLAB });
    await new Promise((r) => setTimeout(r, 0));
    expect(buscas.length).toBe(n);
  });
});

describe('Treemap.svelte e RangeChart.svelte montados', () => {
  it('Treemap: espera a Query do Evidence e desenha grupos com filhos', async () => {
    const antes = echarts.instancias.length;
    const q = queryFalsa();
    monta(Treemap, { data: q, x: 'regiao', inner: 'servico', y: 'faturamento', yFmt: 'brl', title: 'Composição' });
    await svelte.tick();
    expect(q.fetches).toBe(1);
    q.publica([
      { regiao: 'Norte', servico: 'Corte', faturamento: 10 },
      { regiao: 'Norte', servico: 'Escova', faturamento: 4 },
      { regiao: 'Sudeste', servico: 'Corte', faturamento: 100 },
    ]);
    await svelte.tick();
    const serie = echarts.instancias[antes].ultima().series[0];
    expect(serie.type).toBe('treemap');
    // grupo de um filho só vira retângulo simples (motor: buildTreemapOption)
    expect(serie.data.map((d) => [d.name, (d.children || []).length]).sort()).toEqual([
      ['Norte', 2],
      ['Sudeste · Corte', 0],
    ]);
  });

  it('RangeChart: uma haste por categoria, na ordem da query', async () => {
    const antes = echarts.instancias.length;
    monta(RangeChart, {
      data: consulta([
        { unidade: 'Centro', p25: 40, med: 60, p75: 90 },
        { unidade: 'Norte', p25: 30, med: 45, p75: 70 },
      ]),
      x: 'unidade', low: 'p25', mid: 'med', high: 'p75', yFmt: 'brl',
    });
    await svelte.tick();
    const op = echarts.instancias[antes].ultima();
    expect(op.xAxis.data).toEqual(['Centro', 'Norte']);
    expect(op.series[0].type).toBe('custom');
    expect(op.series[0].data).toHaveLength(2);
  });

  it('DumbbellChart (forma B): pivô dos dois anos, maior ganho no topo, altura pelo número de linhas', async () => {
    const antes = echarts.instancias.length;
    const { alvo } = monta(DumbbellChart, {
      data: consulta([
        { unidade: 'Centro', ano: 2024, fat: 100 },
        { unidade: 'Centro', ano: 2025, fat: 110 },
        { unidade: 'Norte', ano: 2024, fat: 50 },
        { unidade: 'Norte', ano: 2025, fat: 90 },
      ]),
      x: 'unidade', y: 'fat', series: 'ano', yFmt: 'brl',
    });
    await svelte.tick();
    const op = echarts.instancias[antes].ultima();
    expect(op.yAxis.data).toEqual(['Norte', 'Centro']);
    expect(op.legend.data).toEqual(['2024', '2025']);
    expect(alvo.querySelector('.studio-grafico').style.height).toBe('240px');
  });

  it('DensityChart: uma célula por linha da grade, e o N escrito no gráfico', async () => {
    const antes = echarts.instancias.length;
    monta(DensityChart, {
      data: consulta([
        { cx0: 0, cx1: 1, cy0: 0, cy1: 1, x_ini: 0, x_fim: 1, y_ini: 0, y_fim: 1, x_aberta: false, y_aberta: false, observacoes: 30, total_obs: 40, sem_valor: 2, negativos: 0 },
        { cx0: 1, cx1: 2, cy0: 1, cy1: 2, x_ini: 1, x_fim: 2, y_ini: 1, y_fim: 2, x_aberta: true, y_aberta: false, observacoes: 10, total_obs: 40, sem_valor: 2, negativos: 0 },
      ]),
      xAxisTitle: 'Acessos', yAxisTitle: 'Citações',
    });
    await svelte.tick();
    const op = echarts.instancias[antes].ultima();
    expect(op.series[0].data).toHaveLength(2);
    expect(op.graphic[0].style.text).toBe('40 observações · fora do gráfico: 2 sem valor');
  });
});

describe('Repeat.svelte montado', () => {
  const ROWS = [
    { regiao: 'Sudeste', servico: 'Corte', faturamento: 100, _rn: 1 },
    { regiao: 'Sudeste', servico: 'Escova', faturamento: 60, _rn: 2 },
    { regiao: 'Norte', servico: 'Corte', faturamento: 10, _rn: 1 },
    { regiao: 'Norte', servico: 'Escova', faturamento: 4, _rn: 2 },
    { regiao: 'Sul', servico: 'Corte', faturamento: 30, _rn: 1 },
  ];
  it('graph.bar: grade de painéis na ordem do SQL, todos com a MESMA escala', async () => {
    const antes = echarts.instancias.length;
    const { alvo } = monta(Repeat, { data: consulta(ROWS), by: 'regiao', childStyle: 'graph.bar', x: 'servico', y: 'faturamento', maxGroups: 12 });
    await svelte.tick();
    expect(alvo.querySelector('.repeat').classList.contains('repeat-grid')).toBe(true);
    expect([...alvo.querySelectorAll('.repeat-title')].map((t) => t.textContent)).toEqual(['Sudeste', 'Norte', 'Sul']);
    const paineis = echarts.instancias.slice(antes);
    expect(paineis).toHaveLength(3);
    const eixos = paineis.map((p) => {
      const y = [].concat(p.ultima().yAxis)[0];
      return [y.min, y.max];
    });
    expect(new Set(eixos.map((e) => e.join('..'))).size).toBe(1); // escala comum
    expect(eixos[0]).toEqual([0, 100]); // barra ancora no zero; teto = maior valor de TODOS os grupos
  });

  it('tabular: tabelas empilhadas sem as colunas de partição; aviso quando corta em maxGroups', async () => {
    const { alvo } = monta(Repeat, { data: ROWS, by: 'regiao', childStyle: 'tabular', maxGroups: 2 });
    await svelte.tick();
    expect(alvo.querySelector('.repeat').classList.contains('repeat-grid')).toBe(false);
    expect(alvo.querySelectorAll('table')).toHaveLength(2);
    expect([...alvo.querySelectorAll('table')[0].querySelectorAll('th')].map((t) => t.textContent)).toEqual(['servico', 'faturamento']);
    expect(alvo.querySelector('.repeat-aviso').textContent).toContain('3 grupos — mostrando os primeiros 2');
  });
});
