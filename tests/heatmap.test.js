import { describe, it, expect } from 'vitest';
import { buildHeatmapOption, heatmapHeight, heatmapMargens, corNaEscala, HEATMAP_DIVERGENTE } from '../shared/chartOption.js';
import { validateReportPlan } from '../shared/reportPlan.js';
import { loadCatalogs } from '../server/semantic.js';
import { styleById, compileViewblock, REFERENCE_STYLES } from '../shared/viewStyles.js';
import { lintEvidenceCompat } from '../shared/evidenceLint.js';

// Mapa de calor: matriz linhas × colunas lida pela cor. A escala vem da
// `reference` do bloco — valor = centro divergente, par = domínio da cor.
const rows = [
  { sede: 'A', area: 'Física', lq: 4 },
  { sede: 'A', area: 'Letras', lq: 0.2 },
  { sede: 'B', area: 'Física', lq: 0.5 },
  { sede: 'B', area: 'Letras', lq: 2.5 },
];
const attrs = (extra = {}) => ({ x: 'area', y: 'sede', value: 'lq', valueFmt: 'num2', ...extra });
const LQ = JSON.stringify([
  { value: 1, label: 'média nacional' },
  { value: [0, 3], label: 'satura em 3' },
]);

describe('motor do mapa de calor', () => {
  it('escala por trechos: centro branco fora do meio do domínio (0 · 1 · 3, como a planilha)', () => {
    const stops = [[0, HEATMAP_DIVERGENTE[0]], [1, '#FFFFFF'], [3, HEATMAP_DIVERGENTE[2]]];
    expect(corNaEscala(1, stops).toLowerCase()).toBe('#ffffff');
    expect(corNaEscala(0, stops)).toBe(HEATMAP_DIVERGENTE[0]);
    expect(corNaEscala(9, stops)).toBe(HEATMAP_DIVERGENTE[2]); // satura
    // 2 está no meio do trecho 1→3: metade do caminho até o vermelho
    expect(corNaEscala(2, stops)).toBe('#d98c95');
  });

  it('a cor satura no domínio, o tooltip mostra o valor verdadeiro', () => {
    const o = buildHeatmapOption({ rows, attrs: attrs({ refLine: LQ }), palette: ['#1351b4'] });
    expect(o.visualMap.min).toBe(0);
    expect(o.visualMap.max).toBe(3);
    const fisicaA = o.series[0].data.find((d) => d.real === 4);
    expect(fisicaA.value[2]).toBe(3);
    expect(o.tooltip.formatter({ value: fisicaA.value, data: fisicaA })).toContain('4,00');
    expect(o.visualMap.text[0]).toBe('3,00+'); // há valor acima do domínio
    expect(o.graphic[0].style.text).toContain('média nacional');
  });

  it('a legenda amostra a escala por trechos: o branco cai no 1, não no 1,5', () => {
    const o = buildHeatmapOption({ rows, attrs: attrs({ refLine: LQ }) });
    const cores = o.visualMap.inRange.color;
    expect(cores).toHaveLength(21);
    // amostra i corresponde a 0 + 3·i/20; i = 20/3 ≈ 6,67 → entre as amostras 6 e 7
    expect(cores[0].toLowerCase()).toBe(HEATMAP_DIVERGENTE[0].toLowerCase());
    expect(cores[20].toLowerCase()).toBe(HEATMAP_DIVERGENTE[2].toLowerCase());
    expect(cores[10]).not.toBe('#ffffff'); // o meio do domínio (1,5) já é avermelhado
  });

  it('sem referência, escala sequencial do branco ao 1º tom da paleta', () => {
    const o = buildHeatmapOption({ rows, attrs: attrs(), palette: ['#1351b4'] });
    expect(o.visualMap.inRange.color[0].toLowerCase()).toBe('#ffffff');
    expect(o.visualMap.inRange.color[20].toLowerCase()).toBe('#1351b4');
    expect(o.graphic).toBeUndefined();
  });

  it('xSort=diagonal põe cada coluna na linha do seu máximo; linhas na ordem dos dados, a 1ª no topo', () => {
    const invertido = [rows[1], rows[0], rows[3], rows[2]]; // Letras aparece antes
    const semOrdem = buildHeatmapOption({ rows: invertido, attrs: attrs() });
    expect(semOrdem.xAxis.data).toEqual(['Letras', 'Física']);
    const diag = buildHeatmapOption({ rows: invertido, attrs: attrs({ xSort: 'diagonal' }) });
    expect(diag.xAxis.data).toEqual(['Física', 'Letras']); // máximo de Física em A (1ª linha)
    expect(diag.yAxis.data).toEqual(['A', 'B']);
    expect(diag.yAxis.inverse).toBe(true);
  });

  it('número na célula só em matriz pequena; altura cresce com as linhas', () => {
    expect(buildHeatmapOption({ rows, attrs: attrs() }).series[0].label.show).toBe(true);
    const grande = [];
    for (let i = 0; i < 30; i++) for (let j = 0; j < 20; j++) grande.push({ sede: 'S' + i, area: 'Área ' + j, lq: (i + j) % 5 });
    expect(buildHeatmapOption({ rows: grande, attrs: attrs() }).series[0].label.show).toBe(false);
    expect(heatmapHeight(grande, attrs())).toBeGreaterThan(heatmapHeight(rows, attrs()));
  });
});

describe('graph.heatmap no registro', () => {
  const SOURCE = { name: 'f', columns: [{ name: 'sede', type: 'VARCHAR' }, { name: 'area', type: 'VARCHAR' }, { name: 'ano', type: 'INTEGER' }] };
  const d = (n) => ({ dim: n, alias: n, column: n });
  const vb = (dims, extra = {}) => ({
    v: 1,
    id: 'vb_h',
    source: { kind: 'semantic', name: 'm' },
    queries: [{ name: 'vb_h', sql: null }],
    dims,
    metrics: [{ name: 'lq', alias: 'lq', fmt: 'num2' }],
    params: [],
    style: 'graph.heatmap',
    children: [],
    ...extra,
  });
  const compila = (v) => compileViewblock(v, { vb: v, source: SOURCE, baseSql: 'select 1' });

  it('exige 2 dimensões (linhas · colunas) e 1 métrica', () => {
    const s = styleById('graph.heatmap');
    expect(s.requires(vb([d('sede'), d('area')]), SOURCE).ok).toBe(true);
    const r = s.requires(vb([d('sede')]), SOURCE);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/LINHAS · COLUNAS/);
  });

  it('compila para o <Heatmap> do Evidence, com a reference como escala e colunas em diagonal', () => {
    const ref = [{ value: 1, label: 'média' }];
    const out = compila(vb([d('sede'), d('area')], { reference: ref }));
    expect(out).toContain('<Heatmap data={vb_h} x=area y=sede value=lq valueFmt=num2 xSort=diagonal refLine={[{"value":1,"label":"média"}]}/>');
    expect(REFERENCE_STYLES).toContain('graph.heatmap');
  });

  it('coluna temporal ou ordenada pelo bloco mantém a ordem própria (sem diagonal)', () => {
    expect(compila(vb([d('sede'), d('ano')]))).not.toContain('xSort');
    expect(compila(vb([d('sede'), d('area')], { order: [{ by: 'area', dir: 'asc' }] }))).not.toContain('xSort');
  });

  it('o lint aceita o <Heatmap> e avisa a diferença de escala para o Evidence', () => {
    const achados = lintEvidenceCompat('```sql q\nselect 1 as a\n```\n\n<Heatmap data={q} x=a y=a value=a/>\n');
    expect(achados.filter((x) => x.level === 'error')).toEqual([]);
  });
});

// Barras nas margens: a 2ª métrica do bloco vira o total de cada coluna (em cima)
// e de cada linha (à direita). A cor mostra o perfil; a margem, o tamanho.
describe('mapa de calor com barras nas margens', () => {
  const comArtigos = [
    { sede: 'A', area: 'Física', lq: 4, artigos: 40 },
    { sede: 'A', area: 'Letras', lq: 0.2, artigos: 2 },
    { sede: 'B', area: 'Física', lq: 0.5, artigos: 10 },
    { sede: 'B', area: 'Letras', lq: 2.5, artigos: null }, // nulo não conta
  ];
  const am = (extra = {}) => attrs({ margin: 'artigos', marginFmt: 'num0', marginLabel: 'Artigos', ...extra });

  it('totais somam as células, por linha e por coluna', () => {
    const { porLinha, porColuna } = heatmapMargens(comArtigos, am());
    expect(Object.fromEntries(porLinha)).toEqual({ A: 42, B: 10 });
    expect(Object.fromEntries(porColuna)).toEqual({ Física: 50, Letras: 2 });
  });

  it('três grades alinhadas: a de cima com a mesma borda esquerda da matriz, e as barras na ordem dos eixos', () => {
    const o = buildHeatmapOption({ rows: comArtigos, attrs: am() });
    expect(o.grid).toHaveLength(3);
    expect(o.grid[1].left).toBe(o.grid[0].left);
    expect(o.grid[1].right).toBe(o.grid[0].right);
    expect(o.grid[2].top).toBe(o.grid[0].top);
    const [, colunas, linhas] = o.series;
    expect(o.xAxis[1].data).toEqual(o.xAxis[0].data);
    expect(colunas.data).toEqual(o.xAxis[0].data.map((x) => ({ Física: 50, Letras: 2 })[x]));
    expect(linhas.data).toEqual([42, 10]); // A, B — a ordem das linhas da matriz
    expect(o.visualMap.seriesIndex).toBe(0); // a escala de cor não pinta as barras
    expect(o.tooltip.formatter({ seriesIndex: 2, dataIndex: 0, value: 42 })).toBe('A<br/>Artigos: <b>42</b>');
    expect(o.graphic.some((g) => g.style.text === 'Total · Artigos')).toBe(true);
  });

  it('sem margin, a opção é a de sempre (uma grade); com margin, a altura cresce', () => {
    const sem = buildHeatmapOption({ rows, attrs: attrs() });
    expect(Array.isArray(sem.grid)).toBe(false);
    expect(sem.series).toHaveLength(1);
    expect(heatmapHeight(comArtigos, am())).toBeGreaterThan(heatmapHeight(comArtigos, attrs()));
  });
});

describe('graph.heatmap com 2ª métrica no registro e no plano', () => {
  const SOURCE = { name: 'f', columns: [] };
  const d = (n) => ({ dim: n, alias: n, column: n });
  const v = (metrics) => ({
    v: 1, id: 'vb_h', source: { kind: 'semantic', name: 'm' }, queries: [{ name: 'vb_h', sql: null }],
    dims: [d('sede'), d('area')], metrics, params: [], style: 'graph.heatmap', children: [],
  });

  it('aceita 1 ou 2 métricas; a 2ª vira margin/marginFmt/marginLabel', () => {
    const s = styleById('graph.heatmap');
    const duas = v([{ name: 'lq', alias: 'lq', fmt: 'num2' }, { name: 'artigos', alias: 'artigos', fmt: 'num0', label: 'Artigos' }]);
    expect(s.requires(duas, SOURCE).ok).toBe(true);
    expect(s.requires(v([{ alias: 'a' }, { alias: 'b' }, { alias: 'c' }]), SOURCE).ok).toBe(false);
    const out = compileViewblock(duas, { vb: duas, source: SOURCE, baseSql: 'select 1' });
    expect(out).toContain('<Heatmap data={vb_h} x=area y=sede value=lq valueFmt=num2 xSort=diagonal margin=artigos marginFmt=num0 marginLabel="Artigos"/>');
  });

  it('reportPlan: a margem tem de ser soma ou contagem', () => {
    const CAT = loadCatalogs('exemplo').find((m) => m.model === 'comissoes').catalog;
    const plano = (metrics) => ({
      version: 1, title: 't', purpose: 'p', visibility: 'public', catalog: 'comissoes', globalParams: [], warnings: [],
      pages: [{ path: 'p.md', title: 'P', blocks: [{ metrics, dims: [{ dim: 'unidade' }, { dim: 'servico' }], filters: [], style: 'graph.heatmap' }] }],
    });
    expect(validateReportPlan(plano(['ticket_medio', 'faturamento']), { catalog: CAT })).toEqual([]);
    const media = validateReportPlan(plano(['faturamento', 'ticket_medio']), { catalog: CAT });
    expect(media.map((e) => e.path)).toContain('pages[0].blocks[0].metrics[1]');
    expect(media.map((e) => e.message).join(' ')).toMatch(/agregação avg não soma/);
    const distinta = validateReportPlan(plano(['ticket_medio', 'atendimentos']), { catalog: CAT });
    expect(distinta.map((e) => e.message).join(' ')).toMatch(/count_distinct não soma/);
    const derivada = validateReportPlan(plano(['ticket_medio', 'faturamento_acum']), { catalog: CAT });
    expect(derivada.map((e) => e.message).join(' ')).toMatch(/derivada não soma/);
  });
});
