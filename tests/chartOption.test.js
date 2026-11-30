import { describe, it, expect } from 'vitest';
import { buildChartOption, buildRangeOption, BUBBLE_LABEL_MAX, lineColorsOf, encurta } from '../shared/chartOption.js';

const rows = [
  { mes: 'jan', a: 10, b: 30 },
  { mes: 'fev', a: 20, b: 20 },
];

describe('valor nulo', () => {
  const comVazio = [
    { mes: '2024-05', t: 6357 },
    { mes: '2024-06', t: 2929 },
    { mes: '2024-07', t: null },
    { mes: '2024-08' },
  ];

  it('período sem dado fica sem ponto, e não vira zero', () => {
    const o = buildChartOption({ kind: 'line', rows: comVazio, attrs: { x: 'mes', y: 't' }, palette: ['#000'], dark: false });
    expect(o.series[0].data).toEqual([6357, 2929, null, null]);
  });

  it('zero de verdade continua zero', () => {
    const o = buildChartOption({ kind: 'line', rows: [{ mes: 'a', t: 0 }], attrs: { x: 'mes', y: 't' }, palette: ['#000'], dark: false });
    expect(o.series[0].data).toEqual([0]);
  });
});

describe('linha de referência (refLine)', () => {
  const rows = [
    { faixa: 1, sedes: 10, mediana: 7 },
    { faixa: 7, sedes: 80, mediana: 7 },
    { faixa: 11, sedes: 2, mediana: 7 },
  ];
  const opt = (refLine, over = {}) =>
    buildChartOption({ kind: 'bar', rows, attrs: { x: 'faixa', y: 'sedes', refLine, ...over }, palette: ['#000'], dark: false });

  it('valor literal vira markLine no eixo de VALOR', () => {
    const ml = opt([{ axis: 'y', value: 50, label: 'corte' }]).series[0].markLine;
    expect(ml.data).toEqual([expect.objectContaining({ yAxis: 50, name: 'corte' })]);
  });

  it('from lê a coluna na 1ª linha; no eixo de categoria posiciona pelo ÍNDICE da categoria', () => {
    const ml = opt([{ axis: 'x', from: 'mediana', label: 'mediana' }]).series[0].markLine;
    // mediana = 7 → categoria 7 é a SEGUNDA barra (índice 1), não a 7ª
    expect(ml.data[0].xAxis).toBe(1);
  });

  it('swapXY troca o eixo de cada referência', () => {
    const ml = opt([{ axis: 'y', value: 50 }], { swapXY: 'true' }).series[0].markLine;
    expect(ml.data[0].xAxis).toBe(50);
  });

  it('referência sem valor numérico não vira linha — e sem refLine não há markLine', () => {
    expect(opt([{ axis: 'y', from: 'nao_existe' }]).series[0].markLine).toBeUndefined();
    expect(opt([{ axis: 'y', value: 'muito' }]).series[0].markLine).toBeUndefined();
    expect(opt(undefined).series[0].markLine).toBeUndefined();
    // JSON como string (é assim que chega do atributo da página)
    const ml = opt('[{"axis":"y","value":3}]').series[0].markLine;
    expect(ml.data[0].yAxis).toBe(3);
  });
});

// O ECharts não conta markLine/markArea na extensão do eixo: a SciELO a 25% num
// gráfico de barras que ia até 13% sumia sem aviso (periodicos-br, 23/10/2026).
// O limite vira função — o ECharts a chama com a extensão dos DADOS — e só fixa
// quando a marca sai da faixa; null devolve o eixo automático.
describe('referência fora da faixa dos dados: o eixo de valor a alcança', () => {
  const rows = [
    { faixa: 'A', n: 2 },
    { faixa: 'B', n: 80 },
  ];
  const dados = { min: 2, max: 80 };
  const opt = (refLine, over = {}, kind = 'bar') =>
    buildChartOption({ kind, rows, attrs: { x: 'faixa', y: 'n', refLine, ...over }, palette: ['#000'], dark: false });

  it('linha acima do maior dado sobe o teto, com folga e número redondo', () => {
    const y = opt([{ axis: 'y', value: 250, label: 'meta' }]).yAxis;
    expect(y.max(dados)).toBe(300); // 250 + 5% → 262,5 → 300
    expect(y.min(dados)).toBeNull();
  });

  it('o caso que motivou: fatia até 13%, referência em 25% — o eixo vai a 30%', () => {
    const r = [{ f: 'a', p: 0.08 }, { f: 'b', p: 0.132 }];
    const o = buildChartOption({ kind: 'bar', rows: r, attrs: { x: 'f', y: 'p', refLine: [{ value: 0.25 }] } });
    expect(o.yAxis.max({ min: 0.08, max: 0.132 })).toBeCloseTo(0.3, 10);
  });

  it('linha abaixo de zero desce o piso; acima do zero e abaixo do menor dado não mexe (o eixo já começa no zero)', () => {
    const y = opt([{ axis: 'y', value: -5 }]).yAxis;
    expect(y.min(dados)).toBe(-6); // 5 + 5% → 5,25 → 6
    expect(y.max(dados)).toBeNull();
    expect(opt([{ axis: 'y', value: 1 }]).yAxis.min(dados)).toBeNull();
  });

  it('linha dentro da faixa deixa o eixo automático', () => {
    const y = opt([{ axis: 'y', value: 50 }]).yAxis;
    expect(y.max(dados)).toBeNull();
    expect(y.min(dados)).toBeNull();
  });

  it('faixa parcialmente fora: o extremo que sai é o que conta', () => {
    const y = opt([{ axis: 'y', value: [60, 120], label: 'meta' }]).yAxis;
    expect(y.max(dados)).toBe(150); // 120 + 5% → 126 → 150
    expect(y.min(dados)).toBeNull();
  });

  it('deitado (swapXY), o eixo de valor é o X — é ele que alcança', () => {
    const o = opt([{ axis: 'y', value: 250 }], { swapXY: 'true' });
    expect(o.xAxis.max(dados)).toBe(300);
    expect(o.yAxis.type).toBe('category');
  });

  it('referência no eixo de CATEGORIA e gráfico sem referência não tocam o eixo de valor', () => {
    expect(opt([{ axis: 'x', value: 2 }]).yAxis.max).toBeUndefined();
    expect(opt(undefined).yAxis.max).toBeUndefined();
    expect(opt(undefined).yAxis.min).toBeUndefined();
  });

  it('domínio decidido por fora vence: escala compartilhada, 100% e posição', () => {
    const fixo = buildChartOption({ kind: 'bar', rows, attrs: { x: 'faixa', y: 'n', refLine: [{ value: 250 }] }, yDomain: { min: 0, max: 100 } });
    expect(fixo.yAxis.max).toBe(100);
    expect(opt([{ value: 250 }], { type: 'stacked100' }).yAxis.max).toBe(100);
    const bump = opt([{ value: 250 }], { yInverted: 'true' }, 'line').yAxis;
    expect(bump.max).toBe(80);
    expect(bump.min).toBe(1);
  });

  it('bolha: os DOIS eixos são de valor e cada um alcança a própria referência', () => {
    const r = [{ ie: 0.4, cit: 1.2 }, { ie: 2.5, cit: 0.3 }];
    const o = buildChartOption({
      kind: 'scatter',
      rows: r,
      attrs: { x: 'ie', y: 'cit', refLine: [{ axis: 'x', value: 4 }, { axis: 'y', value: 3 }] },
    });
    expect(o.xAxis.max({ min: 0.4, max: 2.5 })).toBe(5); // 4,2 → 5
    expect(o.yAxis.max({ min: 0.3, max: 1.2 })).toBe(4); // 3,15 → 4
  });

  it('RangeChart: a referência acima do maior máximo também estica o eixo', () => {
    const o = buildRangeOption({
      rows: [{ g: 'a', lo: 0.2, mid: 0.4, hi: 0.6 }],
      attrs: { x: 'g', low: 'lo', mid: 'mid', high: 'hi', refLine: [{ value: 1.0, label: 'média do campo' }] },
    });
    expect(o.yAxis.max({ min: 0.2, max: 0.6 })).toBeCloseTo(1.5, 10); // 1,05 → 1,5
    expect(o.yAxis.min({ min: 0.2, max: 0.6 })).toBeNull();
  });
});

describe('buildChartOption', () => {
  it('bar simples: 1 série, categorias no eixo X, sem legenda', () => {
    const o = buildChartOption({ kind: 'bar', rows, attrs: { x: 'mes', y: 'a' } });
    expect(o.xAxis.data).toEqual(['jan', 'fev']);
    expect(o.series).toHaveLength(1);
    expect(o.series[0]).toMatchObject({ type: 'bar', data: [10, 20] });
    expect(o.legend).toBeUndefined();
  });

  it('multi-série via y=[...] com legenda', () => {
    const o = buildChartOption({ kind: 'line', rows, attrs: { x: 'mes', y: ['a', 'b'] } });
    expect(o.series.map((s) => s.name)).toEqual(['a', 'b']);
    expect(o.legend).toBeTruthy();
  });

  it('swapXY inverte os eixos (barras horizontais)', () => {
    const o = buildChartOption({ kind: 'bar', rows, attrs: { x: 'mes', y: 'a', swapXY: 'true' } });
    expect(o.yAxis.type).toBe('category');
    expect(o.xAxis.type).toBe('value');
    expect(o.grid.containLabel).toBe(true);
  });

  // Em pé com mais de 8 categorias o rótulo inclina, e o da 1ª barra saía cortado
  // na borda esquerda: a grade passa a conter os rótulos.
  it('rótulo inclinado (9+ categorias em pé) cabe na grade; com poucas, nada muda', () => {
    const muitas = Array.from({ length: 10 }, (_, i) => ({ pais: 'País ' + i, v: 10 - i }));
    const o = buildChartOption({ kind: 'bar', rows: muitas, attrs: { x: 'pais', y: 'v' } });
    expect(o.xAxis.axisLabel.rotate).toBe(30);
    expect(o.grid.containLabel).toBe(true);
    const poucas = buildChartOption({ kind: 'bar', rows: muitas.slice(0, 5), attrs: { x: 'pais', y: 'v' } });
    expect(poucas.xAxis.axisLabel.rotate).toBe(0);
    expect(poucas.grid.containLabel).toBe(false);
  });

  it('anos não inclinam, mesmo com mais de 8 categorias', () => {
    const anos = Array.from({ length: 10 }, (_, i) => ({ ano: 2016 + i, v: i + 1 }));
    const barra = buildChartOption({ kind: 'bar', rows: anos, attrs: { x: 'ano', y: 'v' } });
    expect(barra.xAxis.axisLabel.rotate).toBe(0);
    expect(barra.grid.containLabel).toBe(false);
    const linha = buildChartOption({ kind: 'line', rows: anos, attrs: { x: 'ano', y: 'v' } });
    expect(linha.xAxis.axisLabel.rotate).toBe(0);
  });

  it('stacked100 normaliza cada categoria para somar 100', () => {
    const o = buildChartOption({ kind: 'bar', rows, attrs: { x: 'mes', y: ['a', 'b'], type: 'stacked100' } });
    const somaJan = o.series.reduce((acc, s) => acc + s.data[0], 0);
    const somaFev = o.series.reduce((acc, s) => acc + s.data[1], 0);
    expect(Math.round(somaJan)).toBe(100);
    expect(Math.round(somaFev)).toBe(100);
    expect(o.series[0].stack).toBe('total');
    expect(o.yAxis.max).toBe(100);
  });

  it('series= quebra uma métrica em séries por categoria', () => {
    const r2 = [
      { ano: 2023, grupo: 'X', v: 1 },
      { ano: 2023, grupo: 'Y', v: 2 },
      { ano: 2024, grupo: 'X', v: 3 },
    ];
    const o = buildChartOption({ kind: 'line', rows: r2, attrs: { x: 'ano', y: 'v', series: 'grupo' } });
    expect(o.series.map((s) => s.name).sort()).toEqual(['X', 'Y']);
    // Y não tem valor em 2024 → preenche com 0 (mesmo comprimento das categorias)
    const y = o.series.find((s) => s.name === 'Y');
    expect(y.data).toHaveLength(2);
  });

  it('scatter (bubble): tamanho proporcional à coluna size', () => {
    const r3 = [
      { x: 1, y: 2, s: 100 },
      { x: 3, y: 4, s: 25 },
    ];
    const o = buildChartOption({ kind: 'scatter', rows: r3, attrs: { x: 'x', y: 'y', size: 's' } });
    const [p1, p2] = o.series[0].data;
    expect(p1.symbolSize).toBeGreaterThan(p2.symbolSize);
    expect(o.xAxis.type).toBe('value');
  });
});

describe('empilhado em 100%: o eixo diz de que é a porcentagem', () => {
  const rows = [
    { nat: 'Federal', origem: 'nacional', works: 280 },
    { nat: 'Federal', origem: 'exterior', works: 253 },
    { nat: 'Privada', origem: 'nacional', works: 116 },
    { nat: 'Privada', origem: 'exterior', works: 80 },
  ];
  const attrs = { x: 'nat', y: 'works', series: 'origem', type: 'stacked100', yFmt: 'num0' };

  it('eixo e tooltip saem com %, e cada coluna soma 100', () => {
    const o = buildChartOption({ kind: 'bar', rows, attrs, palette: ['#1351b4', '#adcdff'], dark: false });
    expect(o.yAxis.axisLabel.formatter(80)).toBe('80%');
    expect(o.tooltip.valueFormatter(52.5)).toBe('52,5%');
    expect(o.yAxis.max).toBe(100);
    const soma = o.series.reduce((t, s) => t + Number(s.data[0]), 0);
    expect(Math.round(soma)).toBe(100);
  });

  it('empilhado absoluto continua no fmt da métrica', () => {
    const o = buildChartOption({ kind: 'bar', rows, attrs: { ...attrs, type: 'stacked' }, palette: ['#1351b4'], dark: false });
    expect(o.yAxis.axisLabel.formatter(1234)).toBe('1.234');
  });
});

describe('bolha: fmt e rótulo de cada métrica chegam ao eixo que ela ocupa', () => {
  const rows = [
    { pais: 'Brasil', intl: 0.29, cit: 0.75, sh: 143969.8 },
    { pais: 'Reino Unido', intl: 0.663, cit: 2.15, sh: 145678.7 },
  ];
  const attrs = {
    x: 'intl', y: 'cit', size: 'sh', label: 'pais',
    xFmt: 'pct1', yFmt: 'num1', sizeFmt: 'num0',
    xAxisTitle: '% internacional', yAxisTitle: 'Citações por work', sizeLabel: 'Share',
  };
  const o = buildChartOption({ kind: 'scatter', rows, attrs });

  it('eixo X de valor com título e formato próprios; eixo Y idem', () => {
    expect(o.xAxis.name).toBe('% internacional');
    expect(o.xAxis.axisLabel.formatter(0.29)).toBe('29,0%');
    expect(o.yAxis.name).toBe('Citações por work');
    expect(o.yAxis.axisLabel.formatter(0.75)).toBe('0,8');
  });

  it('fora do bump, o eixo de valor não declara posição do título: undefined explícito apaga o padrão do ECharts e o título cai sobre os números', () => {
    expect('nameLocation' in o.yAxis).toBe(false);
    expect('nameGap' in o.yAxis).toBe(false);
  });

  it('o título do eixo Y fica no topo do eixo: a grade reserva espaço para ele, senão sai do quadro', () => {
    const semTitulo = buildChartOption({ kind: 'scatter', rows, attrs: { ...attrs, yAxisTitle: undefined } });
    expect(o.grid.top).toBe(semTitulo.grid.top + 24);
    // deitado, o eixo vertical é o de categoria: nada a reservar no topo
    const deitado = buildChartOption({ kind: 'bar', rows: [{ c: 'a', v: 1 }], attrs: { x: 'c', y: 'v', swapXY: true, yAxisTitle: 'V' } });
    const deitadoSem = buildChartOption({ kind: 'bar', rows: [{ c: 'a', v: 1 }], attrs: { x: 'c', y: 'v', swapXY: true } });
    expect(deitado.grid.top).toBe(deitadoSem.grid.top);
  });

  it('tooltip nomeia os três papéis com os formatos das métricas', () => {
    const p = { name: 'Brasil', value: [0.29, 0.75], data: o.series[0].data[0] };
    const tip = o.tooltip.formatter(p);
    expect(tip).toContain('<b>Brasil</b>');
    expect(tip).toContain('% internacional: 29,0%');
    expect(tip).toContain('Citações por work: 0,8');
    expect(tip).toContain('Share: 143.970');
  });

  // Numa apresentação ninguém passa o mouse: com poucos pontos o nome vai ao lado
  // da bolha; com muitos, viraria nuvem de texto e fica só no tooltip.
  it('poucos pontos: o nome sai ao lado da bolha, com margem à direita e sem colisão', () => {
    expect(o.series[0].label.show).toBe(true);
    expect(o.series[0].label.formatter({ name: 'Brasil' })).toBe('Brasil');
    expect(o.series[0].labelLayout.hideOverlap).toBe(true);
    expect(o.grid.right).toBeGreaterThan(16);
  });

  it('acima do limite, ou sem coluna de rótulo, a bolha não escreve nomes', () => {
    const muitos = Array.from({ length: BUBBLE_LABEL_MAX + 1 }, (_, i) => ({ pais: 'P' + i, intl: i / 100, cit: i }));
    expect(buildChartOption({ kind: 'scatter', rows: muitos, attrs }).series[0].label).toBeUndefined();
    const semNome = buildChartOption({ kind: 'scatter', rows, attrs: { x: 'intl', y: 'cit' } });
    expect(semNome.series[0].label).toBeUndefined();
    expect(semNome.grid.right).toBe(16);
  });

  it('sem fmt nem título: sem nome, e o número sai no pt-BR padrão (desde 28/10/2026)', () => {
    const o2 = buildChartOption({ kind: 'scatter', rows, attrs: { x: 'intl', y: 'cit' } });
    expect(o2.xAxis.name).toBeUndefined();
    expect(o2.xAxis.axisLabel.formatter(0.29)).toBe('0,29');
    expect(o2.tooltip.formatter({ value: [0.29, 0.75], data: {} })).toBe('intl: 0,29<br/>cit: 0,75');
  });
});

describe('bolha: referência no eixo X posiciona pelo VALOR, não pelo índice', () => {
  // Uma linha tem IE exatamente 1 — no eixo categórico isso viraria "índice 1";
  // no eixo de valor da bolha a marca tem de ficar em x = 1.
  const rows = [
    { area: 'A', ie: 0.4, cit: 1.2 },
    { area: 'B', ie: 1, cit: 0.9 },
    { area: 'C', ie: 2.5, cit: 0.3 },
  ];
  const attrs = { x: 'ie', y: 'cit', label: 'area', refLine: [{ value: 1, axis: 'x', label: 'IE = 1' }] };
  it('markLine em xAxis: 1', () => {
    const o = buildChartOption({ kind: 'scatter', rows, attrs });
    expect(o.series[0].markLine.data[0].xAxis).toBe(1);
  });
});

// Séries de LINHA (28/10/2026, história "pesa-menos"): a 2ª série saía em #adcdff,
// quase invisível sobre o branco, as duas só se distinguiam pela cor e a curva
// suave arredondava o pico de 2020. Linha reta, pista por série e cores com contraste.
describe('linhas — pista por série e cores com contraste', () => {
  const serie = [
    { ano: 2016, a: 4.6, b: 4.0 },
    { ano: 2020, a: 4.85, b: 4.12 },
    { ano: 2024, a: 3.72, b: 3.37 },
  ];
  const azul = ['#1351b4', '#adcdff', '#003A79', '#58b4ff', '#0c326f', '#595959'];
  it('traço e marcador diferentes por série, sem suavização', () => {
    const o = buildChartOption({ kind: 'line', rows: serie, attrs: { x: 'ano', y: ['a', 'b'] }, palette: azul });
    expect(o.series.map((s) => s.lineStyle.type)).toEqual(['solid', 'dashed']);
    expect(o.series.map((s) => s.symbol)).toEqual(['circle', 'rect']);
    expect(o.series.every((s) => s.smooth === false)).toBe(true);
  });
  it('tons claros vão para o fim na linha (fundo claro) e os escuros no escuro; a barra mantém a paleta', () => {
    expect(lineColorsOf(azul, false)).toEqual(['#1351b4', '#003A79', '#0c326f', '#595959', '#adcdff', '#58b4ff']);
    expect(lineColorsOf(azul, true)[0]).toBe('#1351b4');
    expect(lineColorsOf(azul, true).slice(-2)).toEqual(['#003A79', '#0c326f']);
    const linha = buildChartOption({ kind: 'line', rows: serie, attrs: { x: 'ano', y: ['a', 'b'] }, palette: azul });
    const barra = buildChartOption({ kind: 'bar', rows: serie, attrs: { x: 'ano', y: ['a', 'b'] }, palette: azul });
    expect(linha.color[1]).toBe('#003A79');
    expect(barra.color).toEqual(azul);
  });
  it('o bump (yInverted) não ganha a pista de linha', () => {
    const o = buildChartOption({ kind: 'line', rows: [{ ano: 2016, pais: 'BR', pos: 3 }, { ano: 2024, pais: 'BR', pos: 5 }], attrs: { x: 'ano', y: 'pos', series: 'pais', yInverted: 'true' }, palette: azul });
    expect(o.series[0].symbol).toBeUndefined();
    expect(o.series[0].lineStyle.width).toBe(2.5);
  });
});

// Bump (28/10/2026): com treze países ou dez IES de nome longo, a legenda ocupava três
// linhas e caía sobre o gráfico; o título "Posição" do eixo invertido caía sobre os anos.
// O nome vai na ponta da linha, a legenda some e a margem direita abre para os nomes.
describe('bump — nome na ponta da linha', () => {
  const rows = [
    { ano: 2016, ies: 'Universidade Federal do Rio Grande do Sul', pos: 4 },
    { ano: 2024, ies: 'Universidade Federal do Rio Grande do Sul', pos: 5 },
    { ano: 2016, ies: 'USP', pos: 1 },
    { ano: 2024, ies: 'USP', pos: 1 },
  ];
  const o = buildChartOption({ kind: 'line', rows, attrs: { x: 'ano', y: 'pos', series: 'ies', yInverted: 'true', yAxisTitle: 'Posição' }, palette: ['#1351b4', '#adcdff'] });
  it('endLabel com o nome encurtado, sem legenda, margem para o maior nome', () => {
    expect(o.legend).toBeUndefined();
    expect(o.series.every((s) => s.endLabel && s.endLabel.show)).toBe(true);
    expect(o.series[0].endLabel.formatter({ seriesName: 'Universidade Federal do Rio Grande do Sul' })).toBe('Universidade Federal do Rio Grande do Sul');
    expect(encurta('Universidade Estadual de Campinas (UNICAMP)')).toBe('Universidade Estadual de Campinas (UNICAMP)');
    const longo = encurta('Universidade Federal dos Vales do Jequitinhonha e Mucuri');
    expect(longo.length).toBe(44);
    expect(longo.endsWith('…')).toBe(true);
    expect(longo.startsWith('Universidade Federal dos Vales do Jequitinh')).toBe(true);
    expect(o.grid.right).toBeGreaterThan(250);
    expect(o.grid.right).toBeLessThanOrEqual(300);
  });
  it('título do eixo de posição no topo e paleta na ordem original', () => {
    expect(o.yAxis.nameLocation).toBe('start');
    expect(o.color).toEqual(['#1351b4', '#adcdff']);
  });
});

describe('bump — marca de ano sem cruzar os nomes', () => {
  const rows = [
    { ano: 2016, ies: 'USP', pos: 1 },
    { ano: 2025, ies: 'USP', pos: 1 },
  ];
  it('rótulo da marca horizontal, acima do gráfico, e topo com folga para ele e para o título do eixo', () => {
    const o = buildChartOption({ kind: 'line', rows, attrs: { x: 'ano', y: 'pos', series: 'ies', yInverted: 'true', yAxisTitle: 'Posição', refLine: [{ axis: 'x', value: 2025, label: 'quebra' }] }, palette: ['#000'] });
    const lbl = o.series[0].markLine.data[0].label;
    expect(lbl.rotate).toBe(0);
    expect(lbl.position).toBe('start');
    expect(o.grid.top).toBe(16 + 24 + 18);
    const comum = buildChartOption({ kind: 'line', rows, attrs: { x: 'ano', y: 'pos', refLine: [{ axis: 'x', value: 2025, label: 'quebra' }] }, palette: ['#000'] });
    expect(comum.series[0].markLine.data[0].label.position).toBe('insideEndTop');
  });
});

// Eixo sem fmt (28/10/2026, series_brasil: Count num0 e Share num1 no mesmo gráfico) saía
// "250,000" no padrão do ECharts. O padrão do eixo é o pt-BR do formatNumber.
describe('eixo de valor sem fmt sai em pt-BR', () => {
  it('milhar com ponto e vírgula decimal, mesmo sem yFmt', () => {
    const o = buildChartOption({ kind: 'line', rows: [{ ano: 2016, a: 152830, b: 127683.5 }], attrs: { x: 'ano', y: ['a', 'b'] }, palette: ['#000'] });
    expect(o.yAxis.axisLabel.formatter(250000)).toBe('250.000');
    expect(o.yAxis.axisLabel.formatter(1.5)).toBe('1,5');
    expect(o.tooltip.valueFormatter(127683.5)).toBe('127.683,5');
  });
});
