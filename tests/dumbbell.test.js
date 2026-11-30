// Halteres (SPEC_halteres.md): quanto cada um mudou entre DOIS pontos. Duas
// formas de entrada — A: 1 dimensão + 2 métricas; B: tempo + entidade + 1
// métrica — e uma marca só.
import { describe, it, expect } from 'vitest';
import { buildDumbbellOption, dumbbellLinhas, dumbbellHeight } from '../shared/chartOption.js';
import { styleById, compileViewblock, AXIS_TITLE_STYLES } from '../shared/viewStyles.js';
import { medidasDe, avaliarBreaks } from '../shared/breakChecks.js';
import { validateReportPlan } from '../shared/reportPlan.js';
import { lintEvidenceCompat } from '../shared/evidenceLint.js';
import { loadCatalogs } from '../server/semantic.js';

const FORMA_B = [
  { contrato: 'Alfa', ano: 2025, acessos: 120 },
  { contrato: 'Alfa', ano: 2024, acessos: 100 },
  { contrato: 'Beta', ano: 2024, acessos: 50 },
  { contrato: 'Beta', ano: 2025, acessos: 95 },
  { contrato: 'Gama', ano: 2024, acessos: 80 },
  { contrato: 'Gama', ano: 2025, acessos: 60 },
  { contrato: 'Delta', ano: 2025, acessos: 30 }, // sem 2024: lacuna, não zero
];
const B = { x: 'contrato', y: 'acessos', series: 'ano', yFmt: 'num0' };

describe('motor do halteres', () => {
  it('forma B: o menor período é o início, o maior é o fim, e as linhas saem pela variação', () => {
    const { linhas, startLabel, endLabel, periodos } = dumbbellLinhas(FORMA_B, B);
    expect([startLabel, endLabel, periodos]).toEqual(['2024', '2025', 2]);
    // Beta +45, Alfa +20, Gama −20; Delta (incompleta) por último
    expect(linhas.map((l) => l.cat)).toEqual(['Beta', 'Alfa', 'Gama', 'Delta']);
    expect(linhas[0]).toEqual({ cat: 'Beta', ini: 50, fim: 95 });
  });

  it('lado ausente é lacuna: um ponto só, sem haste, e o tooltip diz "sem dado"', () => {
    const o = buildDumbbellOption({ rows: FORMA_B, attrs: B, palette: ['#1351b4'] });
    const [haste, ini, fim] = o.series;
    expect(haste.data.map((d) => d[0])).toEqual(['Beta', 'Alfa', 'Gama']); // Delta fica sem haste
    expect(ini.data[3]).toEqual(['-', 'Delta']); // nunca 0
    expect(fim.data[3]).toEqual([30, 'Delta']);
    const tip = o.tooltip.formatter([{ axisValue: 'Delta' }]);
    expect(tip).toContain('2024: sem dado');
    expect(tip).not.toContain('variação');
  });

  it('tooltip: início, fim, variação absoluta e %', () => {
    const o = buildDumbbellOption({ rows: FORMA_B, attrs: B });
    const tip = o.tooltip.formatter([{ axisValue: 'Gama' }]);
    expect(tip).toContain('variação: <b>-20</b> (-25%)');
    expect(o.tooltip.formatter([{ axisValue: 'Beta' }])).toContain('(+90%)');
  });

  it('% omitido quando o início é zero', () => {
    const o = buildDumbbellOption({ rows: [{ x: 'A', a: 0, b: 10 }], attrs: { x: 'x', start: 'a', end: 'b' } });
    const tip = o.tooltip.formatter([{ axisValue: 'A' }]);
    expect(tip).toContain('variação: <b>+10</b>');
    expect(tip).not.toContain('%');
  });

  it('com 3 períodos liga o primeiro ao último (o aviso do build manda para graph.line)', () => {
    const tres = [...FORMA_B, { contrato: 'Alfa', ano: 2023, acessos: 10 }];
    const { linhas, startLabel, periodos } = dumbbellLinhas(tres, B);
    expect(periodos).toBe(3);
    expect(startLabel).toBe('2023');
    expect(linhas.find((l) => l.cat === 'Alfa')).toEqual({ cat: 'Alfa', ini: 10, fim: 120 });
  });

  it('forma A: colunas start/end, rótulos das pontas na legenda; sort=query mantém a ordem da query', () => {
    const rows = [
      { acao: 'Bolsas', dot: 100, pago: 90 },
      { acao: 'Portal', dot: 50, pago: 70 },
    ];
    const a = { x: 'acao', start: 'dot', end: 'pago', startLabel: 'Dotação', endLabel: 'Pago' };
    const o = buildDumbbellOption({ rows, attrs: a });
    expect(o.yAxis.data).toEqual(['Portal', 'Bolsas']); // +20 antes de −10
    expect(o.yAxis.inverse).toBe(true); // 1ª linha no topo
    expect(o.legend.data).toEqual(['Dotação', 'Pago']);
    expect(o.xAxis.scale).toBe(true); // o zero não é obrigatório
    expect(buildDumbbellOption({ rows, attrs: { ...a, sort: 'query' } }).yAxis.data).toEqual(['Bolsas', 'Portal']);
  });

  it('altura cresce com as linhas; height explícito vence', () => {
    const muitas = Array.from({ length: 25 }, (_, i) => ({ x: 'E' + i, a: i, b: i + 1 }));
    const a = { x: 'x', start: 'a', end: 'b' };
    expect(dumbbellHeight(muitas, a)).toBeGreaterThan(dumbbellHeight(muitas.slice(0, 3), a));
    expect(dumbbellHeight(muitas, { ...a, height: 300 })).toBe(300);
  });
});

describe('graph.dumbbell no registro', () => {
  const SOURCE = { name: 'f', columns: [{ name: 'contrato', type: 'VARCHAR' }, { name: 'ano', type: 'INTEGER' }] };
  const d = (n, label) => ({ dim: n, alias: n, column: n, ...(label ? { label } : {}) });
  const m = (n, fmt, label) => ({ name: n, alias: n, fmt, label });
  const vb = (dims, metrics, extra = {}) => ({
    v: 1,
    id: 'vb_d',
    source: { kind: 'semantic', name: 'm' },
    queries: [{ name: 'vb_d', sql: null }],
    dims,
    metrics,
    params: [],
    style: 'graph.dumbbell',
    children: [],
    ...extra,
  });
  const compila = (v) => compileViewblock(v, { vb: v, source: SOURCE, baseSql: 'select 1' });

  it('aceita as duas formas e recusa o resto, com o contrato no motivo', () => {
    const s = styleById('graph.dumbbell');
    expect(s.requires(vb([d('contrato')], [m('dot', 'brl'), m('pago', 'brl')]), SOURCE).ok).toBe(true);
    expect(s.requires(vb([d('ano'), d('contrato')], [m('acessos', 'num0')]), SOURCE).ok).toBe(true);
    const semTempo = s.requires(vb([d('contrato'), d('editora')], [m('acessos', 'num0')]), SOURCE);
    expect(semTempo.ok).toBe(false);
    expect(semTempo.reason).toMatch(/TEMPORAL/);
    expect(s.requires(vb([d('contrato')], [m('acessos', 'num0')]), SOURCE).ok).toBe(false);
  });

  it('forma A compila com as pontas nomeadas e o fmt comum', () => {
    const out = compila(vb([d('acao', 'Ação')], [m('dot', 'brl', 'Dotação'), m('pago', 'brl', 'Pago')], { axisTitles: true }));
    expect(out).toContain('<DumbbellChart data={vb_d} x=acao start=dot end=pago startLabel="Dotação" endLabel="Pago" yFmt=brl xAxisTitle="Ação"/>');
  });

  it('forma B compila com series = o tempo, qualquer que seja a ordem das dimensões', () => {
    const out = compila(vb([d('ano'), d('contrato', 'Contrato')], [m('acessos', 'num0', 'Acessos')], { axisTitles: true }));
    expect(out).toContain('<DumbbellChart data={vb_d} x=contrato y=acessos series=ano yFmt=num0 xAxisTitle="Contrato" yAxisTitle="Acessos"/>');
  });

  it('ordem pela entidade vira sort=query; ordem pela métrica não', () => {
    expect(compila(vb([d('contrato')], [m('a', 'brl'), m('b', 'brl')], { order: [{ by: 'contrato', dir: 'asc' }] }))).toContain('sort=query');
    expect(compila(vb([d('contrato')], [m('a', 'brl'), m('b', 'brl')], { order: [{ by: 'a', dir: 'desc' }] }))).not.toContain('sort=');
  });

  it('nomeia eixos (axisTitles) e o lint conhece o componente', () => {
    expect(AXIS_TITLE_STYLES).toContain('graph.dumbbell');
    const achados = lintEvidenceCompat('```sql q\nselect 1 as a\n```\n\n<DumbbellChart data={q} x=a start=a end=a/>\n');
    expect(achados.filter((x) => x.level === 'error')).toEqual([]);
  });
});

describe('breaks do halteres', () => {
  const d = (n) => ({ dim: n, alias: n, column: n });
  const base = { style: 'graph.dumbbell', source: { kind: 'semantic', name: 'm' } };

  it('forma B com o ano em dims[0]: dimCategoria mede a entidade, e os dois checks de período medem o ano', () => {
    const vb = { ...base, dims: [d('ano'), d('contrato')], metrics: [{ alias: 'acessos' }] };
    const cols = medidasDe(vb).map((x) => x.col);
    expect(cols).toContain('contrato');
    expect(cols).toContain('ano');
  });

  it('forma A: só o check de linhas se aplica (os de período exigem cruzamentoSimples)', () => {
    const vb = { ...base, dims: [d('contrato')], metrics: [{ alias: 'dot' }, { alias: 'pago' }] };
    expect(medidasDe(vb).map((x) => x.col)).toEqual(['contrato']);
  });

  it('três períodos avisam graph.line; um período avisa graph.bar', () => {
    const vb = { ...base, dims: [d('ano'), d('contrato')], metrics: [{ alias: 'acessos' }] };
    const medidas = medidasDe(vb);
    const linha = (anos) => Object.fromEntries(medidas.map((x) => [x.chave, x.col === 'ano' ? anos : 5]));
    expect(avaliarBreaks(vb, { medidas, linha: linha(3) }).avisos.map((a) => a.use)).toEqual(['graph.line']);
    expect(avaliarBreaks(vb, { medidas, linha: linha(1) }).avisos.map((a) => a.use)).toEqual(['graph.bar']);
    expect(avaliarBreaks(vb, { medidas, linha: linha(2) }).avisos).toEqual([]);
  });
});

describe('reportPlan: forma A exige a mesma unidade nas duas pontas', () => {
  const CAT = loadCatalogs('exemplo').find((m) => m.model === 'comissoes').catalog;
  const plano = (metrics) => ({
    version: 1,
    title: 't',
    purpose: 'p',
    visibility: 'public',
    catalog: 'comissoes',
    globalParams: [],
    pages: [{ path: 'p.md', title: 'P', blocks: [{ metrics, dims: [{ dim: 'unidade' }], filters: [], style: 'graph.dumbbell' }] }],
    warnings: [],
  });

  it('brl × brl passa; brl × pct1 é recusado com a saída', () => {
    expect(validateReportPlan(plano(['ticket_p25', 'ticket_p75']), { catalog: CAT })).toEqual([]);
    const errs = validateReportPlan(plano(['faturamento', 'margem_comissao']), { catalog: CAT });
    expect(errs.map((e) => e.path)).toContain('pages[0].blocks[0].metrics');
    expect(errs.map((e) => e.message).join(' ')).toMatch(/unidades diferentes.*graph\.bar/);
  });
});
