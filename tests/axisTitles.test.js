// `axisTitles`: os rótulos do catálogo nos eixos (pedido de 30/11/2026: "nomear
// eixo x e eixo y com os rótulos"). O motor já sabia desenhar o nome do eixo
// (xAxisTitle/yAxisTitle), mas só bolha, bump e histograma o recebiam. A opção é
// de bloco e, omitida, não muda um byte da saída — os relatórios existentes
// seguem iguais.
import { describe, it, expect } from 'vitest';
import { compileViewblock, AXIS_TITLE_STYLES, BLOCK_OPTIONS } from '../shared/viewStyles.js';
import { validateReportPlan } from '../shared/reportPlan.js';
import { compileSemanticBlock } from '../shared/reportCompiler.js';
import { blocksFromPage } from '../server/reports.js';
import { loadCatalogs } from '../server/semantic.js';
import {
  buildChartOption,
  buildRangeOption,
  buildHeatmapOption,
  heatmapHeight,
  alturaDosNomesDeEixo,
  folgaSobInclinados,
  RANGE_ATTRS,
} from '../shared/chartOption.js';

const SRC = { name: 'f', columns: [] };
const vb = (over = {}) => ({
  v: 1,
  id: 'vb_a',
  source: { kind: 'source', name: 'f' },
  dims: [{ table: 'f', column: 'natureza', alias: 'natureza', label: 'Natureza jurídica' }],
  metrics: [{ column: 'sedes', agg: 'sum', alias: 'sedes', fmt: 'num0', label: 'Sedes' }],
  filters: [],
  style: 'graph.bar',
  ...over,
});
const doisD = [
  { table: 'f', column: 'regiao', alias: 'regiao', label: 'Região' },
  { table: 'f', column: 'faixa', alias: 'faixa', label: 'Faixa de porte' },
];

describe('axisTitles: o compilador emite os rótulos do catálogo', () => {
  it('omitida (ou false), nenhum estilo ganha nome de eixo: saída byte-idêntica', () => {
    const base = compileViewblock(vb(), SRC);
    expect(base).not.toContain('AxisTitle');
    expect(compileViewblock(vb({ axisTitles: false }), SRC)).not.toContain('AxisTitle');
    for (const style of ['graph.line', 'group', 'graph.heatmap'])
      expect(compileViewblock(vb({ style, dims: style === 'graph.line' ? [{ table: 'f', column: 'ano', alias: 'ano', label: 'Ano' }] : doisD }), { source: { name: 'f', columns: [{ name: 'ano', type: 'INTEGER' }] }, vb: {}, baseSql: 'select 1' })).not.toContain('AxisTitle');
  });

  it('barra: dimensão no eixo de categoria, métrica no eixo de valor — também deitada', () => {
    const out = compileViewblock(vb({ axisTitles: true }), SRC);
    expect(out).toContain('xAxisTitle="Natureza jurídica" yAxisTitle="Sedes"');
    const deitada = compileViewblock(vb({ axisTitles: true, orientation: 'horizontal' }), SRC);
    // x segue sendo a categoria: quem troca os eixos de lugar é o motor (swapXY)
    expect(deitada).toContain('xAxisTitle="Natureza jurídica" yAxisTitle="Sedes" swapXY=true');
  });

  it('com 2+ métricas o eixo de valor fica sem nome: a legenda já nomeia cada série', () => {
    const out = compileViewblock(
      vb({ axisTitles: true, metrics: [{ column: 'sedes', agg: 'sum', alias: 'sedes', label: 'Sedes' }, { column: 'artigos', agg: 'sum', alias: 'artigos', label: 'Artigos' }] }),
      SRC
    );
    expect(out).toContain('xAxisTitle="Natureza jurídica"');
    expect(out).not.toContain('yAxisTitle');
  });

  it('rótulo ausente no catálogo não vira atributo (nunca o nome cru da coluna)', () => {
    const out = compileViewblock(vb({ axisTitles: true, dims: [{ table: 'f', column: 'natureza', alias: 'natureza' }] }), SRC);
    expect(out).not.toContain('xAxisTitle');
    expect(out).toContain('yAxisTitle="Sedes"');
  });

  it('group empilhado: em 100% o nome do eixo de valor diz que é porcentagem', () => {
    expect(compileViewblock(vb({ style: 'group', dims: doisD, axisTitles: true }), SRC)).toContain('xAxisTitle="Região" yAxisTitle="Sedes"');
    expect(compileViewblock(vb({ style: 'group', dims: doisD, axisTitles: true, stack: 'percent' }), SRC)).toContain('xAxisTitle="Região" yAxisTitle="Sedes (%)"');
  });

  it('mapa de calor: colunas no x, linhas no y (as duas dimensões)', () => {
    const out = compileViewblock(vb({ style: 'graph.heatmap', dims: doisD, axisTitles: true }), { source: SRC, vb: {}, baseSql: 'select 1' });
    // dimensão 1 = linhas (y), dimensão 2 = colunas (x)
    expect(out).toContain('xAxisTitle="Faixa de porte" yAxisTitle="Região"');
  });

  it('intervalo: o eixo de valor leva o nome do CENTRO', () => {
    const tres = ['p25', 'mediana', 'p75'].map((n) => ({ column: n, agg: 'max', alias: n, label: n === 'mediana' ? 'Mediana do FWCI' : n }));
    expect(compileViewblock(vb({ style: 'graph.range', metrics: tres, axisTitles: true }), SRC)).toContain('xAxisTitle="Natureza jurídica" yAxisTitle="Mediana do FWCI"');
  });

  it('a opção está no cardápio (BLOCK_OPTIONS) e a lista de estilos é fechada', () => {
    expect(AXIS_TITLE_STYLES).toEqual(['graph.bar', 'graph.line', 'graph.range', 'graph.heatmap', 'graph.dumbbell', 'group']);
    expect(BLOCK_OPTIONS.some((o) => o.chave.startsWith('axisTitles'))).toBe(true);
  });
});

describe('axisTitles: validação do plano', () => {
  const CAT = {
    model: 'vendas',
    fact: 'f',
    dimensions: { unidade: { column: 'unidade', label: 'Unidade' }, regiao: { column: 'regiao', label: 'Região' } },
    metrics: { total: { agg: 'sum', column: 'v', label: 'Total' }, itens: { agg: 'count_distinct', column: 'id' } },
  };
  const erros = (bloco) =>
    validateReportPlan(
      { version: 1, title: 'T', visibility: 'public', catalog: 'vendas', pages: [{ path: 'a.md', title: 'A', blocks: [{ id: 'b0', metrics: ['total'], dims: [{ dim: 'unidade' }], ...bloco }] }] },
      { catalog: CAT, factColumns: ['unidade', 'regiao', 'v', 'id'] }
    ).filter((e) => e.path.endsWith('.axisTitles'));

  it('aceita em barra e no group que vira gráfico', () => {
    expect(erros({ style: 'graph.bar', axisTitles: true })).toEqual([]);
    expect(erros({ style: 'group', dims: [{ dim: 'unidade' }, { dim: 'regiao' }], axisTitles: true })).toEqual([]);
  });

  it('recusa valor que não é booleano, estilo sem eixo e group que é tabela', () => {
    expect(erros({ style: 'graph.bar', axisTitles: 'sim' })).toHaveLength(1);
    expect(erros({ style: 'tabular', axisTitles: true })).toHaveLength(1);
    expect(erros({ style: 'group', dims: [{ dim: 'unidade' }, { dim: 'regiao' }], metrics: ['total', 'itens'], axisTitles: true })).toHaveLength(1);
  });
});

describe('axisTitles: sobrevive ao ida-e-volta do marcador', () => {
  const comissoes = loadCatalogs('exemplo').find((m) => m.model === 'comissoes');
  const bloco = (opts) =>
    compileSemanticBlock({ catalog: comissoes.catalog, hash: comissoes.hash, factColumns: [], catSel: { metrics: ['atendimentos'], dims: [{ dim: 'unidade' }] }, filters: [], params: [], style: 'graph.bar', vbId: 'vb_x', ...opts });

  it('true volta do marcador; omitida não cria a chave', () => {
    expect(blocksFromPage(bloco({ axisTitles: true }))[0].axisTitles).toBe(true);
    expect(blocksFromPage(bloco({}))[0]).not.toHaveProperty('axisTitles');
    expect(bloco({})).not.toContain('axisTitles');
  });
});

describe('motor: onde cada nome de eixo fica', () => {
  const rows = [{ c: 'Universidade Federal do Rio Grande do Sul', v: 10 }, { c: 'USP', v: 7 }];
  const barra = (attrs) => buildChartOption({ kind: 'bar', rows, attrs: { x: 'c', y: 'v', ...attrs } });

  it('em pé: o nome do valor começa junto da borda esquerda (não centrado no eixo, onde seria cortado)', () => {
    const o = barra({ yAxisTitle: 'Acessos a texto completo' });
    expect(o.yAxis.name).toBe('Acessos a texto completo');
    expect(o.yAxis.nameTextStyle.align).toBe('left');
    expect(o.grid.top).toBe(barra({}).grid.top + 24);
  });

  it('deitado: o nome do valor vai ao meio do eixo de baixo, e a grade abre espaço para ele', () => {
    const o = barra({ swapXY: 'true', yAxisTitle: 'Acessos' });
    expect(o.xAxis.name).toBe('Acessos');
    expect(o.xAxis.nameLocation).toBe('middle');
    expect(o.grid.bottom).toBe(64);
    expect(barra({ swapXY: 'true' }).grid.bottom).toBe(48);
  });

  it('deitado: o nome da categoria vai ao topo, sobre a coluna de rótulos, sem alargar a margem', () => {
    const o = barra({ swapXY: 'true', xAxisTitle: 'Instituição' });
    expect(o.yAxis.name).toBe('Instituição');
    expect(o.yAxis.nameLocation).toBe('end');
    expect(o.yAxis.nameTextStyle.align).toBe('right');
    const sem = barra({ swapXY: 'true' });
    expect(o.grid.top).toBe(sem.grid.top + 20);
    expect(o.grid.left).toBe(sem.grid.left);
  });

  it('histograma deitado segue como era: nome ao lado dos rótulos, com a folga larga', () => {
    const h = barra({ swapXY: 'true', contiguous: 'true', xAxisTitle: 'Faturamento' });
    expect(h.yAxis.nameLocation).toBe('middle');
    expect(h.yAxis.nameGap).toBe(96);
    expect(h.grid.left).toBe(168);
  });

  it('em pé com rótulo inclinado: o nome da categoria desce para baixo do rótulo mais comprido', () => {
    const muitas = Array.from({ length: 9 }, (_, i) => ({ c: 'Categoria de nome longo ' + i, v: i }));
    const o = buildChartOption({ kind: 'bar', rows: muitas, attrs: { x: 'c', y: 'v', xAxisTitle: 'Categoria' } });
    expect(o.xAxis.axisLabel.rotate).toBe(30);
    expect(o.xAxis.nameGap).toBe(folgaSobInclinados(muitas.map((r) => r.c)));
    expect(o.xAxis.nameGap).toBeGreaterThan(30);
    // poucos rótulos, sem inclinação: a folga curta de sempre
    expect(barra({ xAxisTitle: 'Categoria' }).xAxis.nameGap).toBe(30);
  });

  it('a altura a mais é a que a grade reserva; histograma e bump não mudam de altura', () => {
    expect(alturaDosNomesDeEixo({})).toBe(0);
    expect(alturaDosNomesDeEixo({ xAxisTitle: 'A', yAxisTitle: 'B' })).toBe(40);
    expect(alturaDosNomesDeEixo({ xAxisTitle: 'A', yAxisTitle: 'B', swapXY: 'true' })).toBe(36);
    expect(alturaDosNomesDeEixo({ xAxisTitle: 'A', contiguous: 'true' })).toBe(0);
    expect(alturaDosNomesDeEixo({ yAxisTitle: 'Posição', yInverted: 'true' })).toBe(0);
  });

  it('intervalo: ganha nome no eixo de categoria e reserva o topo para o do valor', () => {
    expect(RANGE_ATTRS).toContain('xAxisTitle');
    const r = [{ c: 'a', lo: 1, mid: 2, hi: 3 }];
    const base = buildRangeOption({ rows: r, attrs: { x: 'c', low: 'lo', mid: 'mid', high: 'hi' } });
    const o = buildRangeOption({ rows: r, attrs: { x: 'c', low: 'lo', mid: 'mid', high: 'hi', xAxisTitle: 'Contrato', yAxisTitle: 'ρ' } });
    expect(o.xAxis.name).toBe('Contrato');
    expect(o.yAxis.name).toBe('ρ');
    expect(o.grid.top).toBe(base.grid.top + 24);
    expect(o.grid.bottom).toBeGreaterThan(base.grid.bottom);
    expect(base.xAxis.name).toBeUndefined();
  });

  it('mapa de calor: os nomes são texto solto, com faixa própria em cima e embaixo', () => {
    const r = [{ l: 'A', c: 'x', v: 1 }, { l: 'B', c: 'y', v: 2 }];
    const at = { x: 'c', y: 'l', value: 'v' };
    const base = buildHeatmapOption({ rows: r, attrs: at });
    const o = buildHeatmapOption({ rows: r, attrs: { ...at, xAxisTitle: 'Grupo de IES', yAxisTitle: 'Contrato' } });
    expect(base.graphic).toBeUndefined();
    expect(o.graphic.map((g) => g.style.text)).toEqual(['Contrato', 'Grupo de IES']);
    expect(o.grid.top).toBeGreaterThan(base.grid.top);
    expect(o.grid.bottom).toBeGreaterThan(base.grid.bottom);
    expect(heatmapHeight(r, { ...at, xAxisTitle: 'G', yAxisTitle: 'C' })).toBe(heatmapHeight(r, at) + (o.grid.top - base.grid.top) + (o.grid.bottom - base.grid.bottom));
  });
});
