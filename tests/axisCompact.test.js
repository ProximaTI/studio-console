import { describe, it, expect } from 'vitest';
import { compactAxisFormatter } from '../shared/format.js';
import { buildChartOption, buildRangeOption } from '../shared/chartOption.js';

// Moeda e unidade saem com espaço NÃO separável (o mesmo do Intl em "R$ 1,00"):
// nb() troca os espaços do texto esperado por \u00a0.
const nb = (s) => s.replace(/ /g, '\u00a0');

// Eixo de valor em notação compacta (29/10/2026): com dezenas de milhões os rótulos
// "R$ 50.000.000,00" se sobrepunham (créditos da CAPES, −60 mi a +267 mi). Só o
// EIXO compacta; tooltip, tabela e BigValue seguem com o número inteiro.
describe('compactAxisFormatter: a unidade sai do topo do eixo', () => {
  it('moeda em milhões, com sinal e zero sem unidade', () => {
    const f = compactAxisFormatter('brl', 3e8);
    expect(f(5e7)).toBe(nb('R$ 50 mi'));
    expect(f(2.5e8)).toBe(nb('R$ 250 mi'));
    expect(f(1.5e7)).toBe(nb('R$ 15 mi'));
    expect(f(-6e7)).toBe(nb('-R$ 60 mi'));
    expect(f(0)).toBe(nb('R$ 0'));
  });

  it('todos os ticks dividem pela MESMA potência — o topo decide, não o tick', () => {
    const f = compactAxisFormatter('brl', 1.5e9);
    expect(f(1.2e9)).toBe(nb('R$ 1,2 bi'));
    expect(f(5e8)).toBe(nb('R$ 0,5 bi'));
  });

  it('moeda compacta desde mil; abaixo disso, o formato de sempre', () => {
    expect(compactAxisFormatter('brl', 5000)(2500)).toBe(nb('R$ 2,5 mil'));
    expect(compactAxisFormatter('brl', 800)).toBeNull();
  });

  it('número puro só a partir de um milhão: contagens seguem inteiras', () => {
    expect(compactAxisFormatter('num2', 9e7)(8.22e7)).toBe(nb('82,2 mi'));
    expect(compactAxisFormatter('', 2e6)(1.5e6)).toBe(nb('1,5 mi'));
    expect(compactAxisFormatter('num0', 2e5)).toBeNull();
    expect(compactAxisFormatter('', 2e5)).toBeNull();
  });

  it('porcentagem, data e eixo vazio nunca compactam', () => {
    expect(compactAxisFormatter('pct1', 5e6)).toBeNull();
    expect(compactAxisFormatter('yyyy-mm-dd', 5e6)).toBeNull();
    expect(compactAxisFormatter('brl', 0)).toBeNull();
    expect(compactAxisFormatter('brl', NaN)).toBeNull();
  });

  it('formato Excel com $ conta como moeda; separador decimal das configurações', () => {
    expect(compactAxisFormatter('$#,##0', 2e6)(1.5e6)).toBe(nb('R$ 1,5 mi'));
    const en = { organization: { decimalSeparator: '.' } };
    expect(compactAxisFormatter('brl', 2e6, en)(1.5e6)).toBe(nb('R$ 1.5 mi'));
  });
});

describe('buildChartOption: eixo compacto, tooltip inteiro', () => {
  const creditos = [
    { acao: 'Bolsas ensino superior', cred: -59982180 },
    { acao: 'Portal', cred: 0 },
    { acao: 'Bolsas educação básica', cred: 266991795 },
  ];

  it('barra deitada em R$: o eixo de valor (X) sai em mi, o tooltip no valor cheio', () => {
    const o = buildChartOption({ kind: 'bar', rows: creditos, attrs: { x: 'acao', y: 'cred', yFmt: 'brl', swapXY: 'true' }, palette: ['#1351b4'] });
    expect(o.xAxis.type).toBe('value');
    expect(o.xAxis.axisLabel.formatter(1e8)).toBe(nb('R$ 100 mi'));
    expect(o.xAxis.axisLabel.formatter(-5e7)).toBe(nb('-R$ 50 mi'));
    expect(o.tooltip.valueFormatter(266991795)).toBe(nb('R$ 266.991.795,00'));
  });

  it('empilhado: a unidade vem da SOMA da coluna, não de cada série', () => {
    const rows = [
      { ano: 2025, cat: 'a', v: 600000 },
      { ano: 2025, cat: 'b', v: 600000 },
    ];
    const o = buildChartOption({ kind: 'bar', rows, attrs: { x: 'ano', y: 'v', series: 'cat', type: 'stacked', yFmt: 'brl' }, palette: ['#1351b4'] });
    expect(o.yAxis.axisLabel.formatter(1e6)).toBe(nb('R$ 1 mi'));
  });

  it('referência acima dos dados: o eixo a alcança, e a unidade acompanha', () => {
    const rows = [{ ano: 2026, v: 400000 }];
    const o = buildChartOption({ kind: 'bar', rows, attrs: { x: 'ano', y: 'v', yFmt: 'brl', refLine: [{ axis: 'y', value: 2e6, label: 'meta' }] }, palette: ['#000'] });
    expect(o.yAxis.axisLabel.formatter(2e6)).toBe(nb('R$ 2 mi'));
    // a marca da referência continua com o número inteiro no tooltip
    expect(o.series[0].markLine.tooltip.formatter({ name: 'meta', value: 2e6 })).toBe('meta: ' + nb('R$ 2.000.000,00'));
  });

  it('pequenos múltiplos: o domínio compartilhado decide a unidade de todos os painéis', () => {
    const o = buildChartOption({ kind: 'line', rows: [{ ano: 2025, v: 100000 }], attrs: { x: 'ano', y: 'v', yFmt: 'brl' }, palette: ['#000'], yDomain: { min: 0, max: 3e6 } });
    expect(o.yAxis.axisLabel.formatter(1e6)).toBe(nb('R$ 1 mi'));
  });

  it('posição (bump) e empilhado 100% mantêm a escala própria', () => {
    const bump = buildChartOption({ kind: 'line', rows: [{ ano: 2025, nome: 'A', pos: 3 }], attrs: { x: 'ano', y: 'pos', series: 'nome', yInverted: 'true' }, palette: ['#000'] });
    expect(bump.yAxis.axisLabel.formatter(3)).toBe('3');
    const pct = buildChartOption({ kind: 'bar', rows: [{ a: 'x', s: 'p', v: 5e6 }, { a: 'x', s: 'q', v: 5e6 }], attrs: { x: 'a', y: 'v', series: 's', type: 'stacked100', yFmt: 'brl' }, palette: ['#000'] });
    expect(pct.yAxis.axisLabel.formatter(80)).toBe('80%');
  });

  it('bolha: cada eixo de valor escolhe a própria unidade', () => {
    const rows = [{ p: 'A', gasto: 3.5e8, n: 1200 }, { p: 'B', gasto: 1.2e8, n: 800 }];
    const o = buildChartOption({ kind: 'scatter', rows, attrs: { x: 'gasto', y: 'n', xFmt: 'brl', yFmt: 'num0' } });
    expect(o.xAxis.axisLabel.formatter(2e8)).toBe(nb('R$ 200 mi'));
    expect(o.yAxis.axisLabel.formatter(1000)).toBe('1.000');
  });
});

describe('buildRangeOption: a faixa usa a mesma notação no eixo', () => {
  it('p25 · mediana · p75 em R$ milhões', () => {
    const rows = [{ g: 'A', lo: 1e6, mid: 2.5e6, hi: 4.8e6 }];
    const o = buildRangeOption({ rows, attrs: { x: 'g', low: 'lo', mid: 'mid', high: 'hi', yFmt: 'brl' }, palette: ['#1351b4'] });
    expect(o.yAxis.axisLabel.formatter(2e6)).toBe(nb('R$ 2 mi'));
    expect(o.tooltip.formatter({ value: ['A', 1e6, 2.5e6, 4.8e6] })).toContain(nb('R$ 2.500.000,00'));
  });

  it('valores pequenos: o formato de sempre', () => {
    const rows = [{ g: 'A', lo: 1.2, mid: 2.5, hi: 4.8 }];
    const o = buildRangeOption({ rows, attrs: { x: 'g', low: 'lo', mid: 'mid', high: 'hi', yFmt: 'num1' }, palette: ['#000'] });
    expect(o.yAxis.axisLabel.formatter(2)).toBe('2,0');
  });
});
