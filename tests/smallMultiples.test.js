import { describe, it, expect } from 'vitest';
import { partitionBy, sharedDomain, isPanelChart, PANEL_HEIGHT, repeatPlan, niceCeil } from '../shared/smallMultiples.js';
import { buildChartOption } from '../shared/chartOption.js';

// Saída típica do estilo `nested`: UMA query já particionada e ordenada
// (`order by <pai>, _rn`) — os grupos vêm contíguos e na ordem do SQL.
const ROWS = [
  { regiao: 'Sudeste', servico: 'Corte', faturamento: 100, _rn: 1 },
  { regiao: 'Sudeste', servico: 'Escova', faturamento: 60, _rn: 2 },
  { regiao: 'Norte', servico: 'Corte', faturamento: 10, _rn: 1 },
  { regiao: 'Norte', servico: 'Escova', faturamento: 4, _rn: 2 },
];

describe('partitionBy — uma fonte para os dois renderizadores', () => {
  it('agrupa preservando a ordem do SQL', () => {
    const { groups, total } = partitionBy(ROWS, 'regiao', 50);
    expect(total).toBe(2);
    expect(groups.map((g) => g.key)).toEqual(['Sudeste', 'Norte']); // NÃO alfabética
    expect(groups[0].rows).toHaveLength(2);
  });

  it('corta em maxGroups mas informa o total (a UI avisa o que ficou de fora)', () => {
    const { groups, total } = partitionBy(ROWS, 'regiao', 1);
    expect(groups).toHaveLength(1);
    expect(total).toBe(2);
  });

  it('compõe chave de múltiplas colunas e tolera entrada vazia', () => {
    expect(partitionBy(ROWS, 'regiao,servico', 50).total).toBe(4);
    expect(partitionBy(ROWS, ['regiao', 'servico'], 50).groups[0].key).toBe('Sudeste · Corte');
    expect(partitionBy(null, 'regiao', 50)).toEqual({ groups: [], total: 0 });
  });
});

describe('niceCeil — o teto do eixo fixo é um número redondo', () => {
  it('sobe para o primeiro passo redondo da potência de 10 do valor', () => {
    // 0,47293473 rotulava "7293473" cortado na margem do painel
    expect(niceCeil(0.47293473)).toBeCloseTo(0.5, 12);
    expect(niceCeil(0.13)).toBeCloseTo(0.15, 12);
    expect(niceCeil(30)).toBe(30);
    expect(niceCeil(100)).toBe(100);
    expect(niceCeil(7300)).toBe(8000);
    expect(niceCeil(0)).toBe(0);
  });
  it('sharedDomain de barras usa o teto redondo', () => {
    const g = [{ key: 'a', rows: [{ v: 0.4729 }] }, { key: 'b', rows: [{ v: 0.09 }] }];
    expect(sharedDomain(g, 'v', 'bar')).toEqual({ min: 0, max: 0.5 });
  });
});

describe('sharedDomain — o que transforma repetição em pequenos múltiplos', () => {
  it('cobre o máximo de TODOS os painéis, não o de cada um', () => {
    // A regressão que motivou o módulo: cada painel calculava o próprio eixo, e
    // a barra de 10 do Norte ficava do tamanho da de 100 do Sudeste.
    const { groups } = partitionBy(ROWS, 'regiao', 50);
    const d = sharedDomain(groups, 'faturamento', 'bar');
    expect(d).toEqual({ min: 0, max: 100 });

    const soNorte = sharedDomain([groups[1]], 'faturamento', 'bar');
    expect(soNorte.max).toBe(10); // prova que o domínio por painel seria outro
  });

  it('barra ancora no zero; linha usa o intervalo dos dados com folga', () => {
    const g = [{ key: 'x', rows: [{ v: 80 }, { v: 100 }] }];
    expect(sharedDomain(g, 'v', 'bar')).toEqual({ min: 0, max: 100 });
    const linha = sharedDomain(g, 'v', 'line');
    expect(linha.min).toBeGreaterThan(0); // não achata a forma da série
    expect(linha.min).toBeLessThan(80);
    expect(linha.max).toBeGreaterThan(100);
  });

  it('aceita múltiplas colunas de y e devolve null sem número algum', () => {
    const g = [{ key: 'x', rows: [{ a: 5, b: 30 }] }];
    expect(sharedDomain(g, ['a', 'b'], 'bar').max).toBe(30);
    expect(sharedDomain([{ key: 'x', rows: [{ a: 'texto' }] }], 'a', 'bar')).toBeNull();
    expect(sharedDomain([], 'a', 'bar')).toBeNull();
  });

  it('série constante ainda produz domínio utilizável', () => {
    expect(sharedDomain([{ key: 'x', rows: [{ v: 0 }] }], 'v', 'bar')).toEqual({ min: 0, max: 1 });
  });
});

describe('buildChartOption — o domínio compartilhado chega ao eixo', () => {
  const base = { kind: 'bar', rows: [{ x: 'a', y: 5 }], attrs: { x: 'x', y: 'y' }, palette: ['#2c8a4a'] };

  it('sem yDomain o eixo segue automático (nenhuma regressão)', () => {
    const o = buildChartOption(base);
    expect(o.yAxis.min).toBeUndefined();
    expect(o.yAxis.max).toBeUndefined();
  });

  it('com yDomain o eixo de valor fica fixo', () => {
    const o = buildChartOption({ ...base, yDomain: { min: 0, max: 100 } });
    expect(o.yAxis.min).toBe(0);
    expect(o.yAxis.max).toBe(100);
  });

  it('stacked100 tem domínio próprio e vence o compartilhado', () => {
    const o = buildChartOption({
      ...base,
      attrs: { x: 'x', y: 'y', type: 'stacked100' },
      yDomain: { min: 0, max: 100000 },
    });
    expect(o.yAxis.max).toBe(100);
    expect(o.yAxis.min).toBeUndefined();
  });

  it('em swapXY o domínio vai para o eixo X, que é o de valor', () => {
    const o = buildChartOption({ ...base, attrs: { x: 'x', y: 'y', swapXY: 'true' }, yDomain: { min: 0, max: 100 } });
    expect(o.xAxis.max).toBe(100);
  });
});

describe('forma do painel', () => {
  it('gráfico vai para grade; tabela segue empilhada em largura cheia', () => {
    expect(isPanelChart('graph.bar')).toBe(true);
    expect(isPanelChart('graph.line')).toBe(true);
    expect(isPanelChart('tabular')).toBe(false);
    expect(PANEL_HEIGHT).toBeLessThan(220); // menor que um gráfico solto: vê-se muitos juntos
  });
});

describe('repeatPlan — a conta única do <Repeat> (editor, publicados e porte Evidence)', () => {
  it('painéis de barra: escala comum ancorada no zero, grupos na ordem do SQL', () => {
    const p = repeatPlan(ROWS, { by: 'regiao', childStyle: 'graph.bar', x: 'servico', y: 'faturamento' });
    expect(p).toMatchObject({ painel: true, kind: 'bar', childStyle: 'graph.bar', total: 2, aviso: null });
    expect(p.domain).toEqual({ min: 0, max: 100 });
    expect(p.grupos.map((g) => g.key)).toEqual(['Sudeste', 'Norte']);
  });
  it('tabela: sem as colunas de partição nem _rn; aviso quando corta em maxGroups', () => {
    const p = repeatPlan(ROWS, { by: 'regiao', childStyle: 'tabular', maxGroups: 1 });
    expect(p).toMatchObject({ painel: false, domain: null, total: 2 });
    expect(p.grupos).toHaveLength(1);
    expect(p.grupos[0].cols).toEqual(['servico', 'faturamento']);
    expect(p.aviso).toBe('⚠ 2 grupos — mostrando os primeiros 1 (maxGroups). Filtre ou aumente o limite.');
  });
  it('linha usa o intervalo dos dados com folga de 5% (a forma), não o zero', () => {
    const p = repeatPlan(ROWS, { by: 'regiao', childStyle: 'graph.line', y: 'faturamento' });
    expect(p.kind).toBe('line');
    // dados de 4 a 100: folga de 5% de 96 nas duas pontas
    expect(p.domain.min).toBeCloseTo(4 - 4.8, 6);
    expect(p.domain.max).toBeCloseTo(100 + 4.8, 6);
  });
});

// Filho LINHA: o SQL do nested ordena cada grupo por métrica desc (top-N), o que
// embaralha um eixo de tempo — a história "pesa-menos" (28/10/2026) mostrava 2024 antes
// de 2017. O plano reordena pelo x; o filho BARRA segue na ordem do SQL (é um ranking).
describe('repeatPlan — filho linha sai cronológico', () => {
  const SERIE = [
    { pais: 'Brasil', year: 2024, ci: 1.27, _rn: 1 },
    { pais: 'Brasil', year: 2016, ci: 1.2, _rn: 2 },
    { pais: 'Brasil', year: 2020, ci: 1.19, _rn: 3 },
    { pais: 'China', year: 2016, ci: 1.22, _rn: 1 },
    { pais: 'China', year: 2024, ci: 1.14, _rn: 2 },
  ];
  it('ordena cada painel pelo x quando childStyle é graph.line', () => {
    const p = repeatPlan(SERIE, { by: 'pais', childStyle: 'graph.line', x: 'year', y: 'ci' });
    expect(p.grupos.map((g) => g.rows.map((r) => r.year))).toEqual([[2016, 2020, 2024], [2016, 2024]]);
  });
  it('não mexe na ordem do filho barra', () => {
    const p = repeatPlan(SERIE, { by: 'pais', childStyle: 'graph.bar', x: 'year', y: 'ci' });
    expect(p.grupos[0].rows.map((r) => r.year)).toEqual([2024, 2016, 2020]);
  });
});
