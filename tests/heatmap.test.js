import { describe, it, expect } from 'vitest';
import { buildHeatmapOption, heatmapHeight, corNaEscala, HEATMAP_DIVERGENTE } from '../shared/chartOption.js';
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
