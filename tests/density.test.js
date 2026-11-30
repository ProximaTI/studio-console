// Dispersão com densidade (graph.density): a observação é cada membro da
// dimensão, a grade é montada no DuckDB e só as células chegam ao navegador.
import { describe, it, expect, beforeAll } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { compileCatalogSql, compileDensitySql } from '../shared/semanticCompile.js';
import { compileSemanticBlock } from '../shared/reportCompiler.js';
import { buildDensityOption } from '../shared/chartOption.js';
import { styleById } from '../shared/viewStyles.js';
import { medidasDe, avaliarBreaks } from '../shared/breakChecks.js';
import { validateReportPlan } from '../shared/reportPlan.js';
import { parseBlocks } from '../shared/parser.js';
import { loadCatalogs } from '../server/semantic.js';

const CAT = loadCatalogs('exemplo').find((m) => m.model === 'comissoes').catalog;
let db;
let COLS;
const rodar = async (sql) => (await db.runAndReadAll(sql)).getRowObjectsJson();

beforeAll(async () => {
  db = await (await DuckDBInstance.create(':memory:')).connect();
  await db.run(`create table comissoes as select * from read_csv_auto('projects/exemplo/sources/comissoes.csv')`);
  COLS = (await db.runAndReadAll('select * from comissoes limit 0')).columnNames();
});

const base = () =>
  compileCatalogSql({ catalog: CAT, metrics: ['faturamento', 'ticket_medio'], dims: [{ dim: 'cliente' }], factColumns: COLS, semCorte: true });

describe('SQL da grade', () => {
  it('semCorte: a base não tem order nem limit (o top-1000 apagaria a cauda)', () => {
    expect(base()).not.toMatch(/\blimit\b|order by/);
  });

  it('as células somam o total de observações — a cauda fica na última faixa, não some', async () => {
    const [{ n }] = await rodar(`select count(distinct cliente)::int as n from comissoes`);
    for (const log of [false, true]) {
      const rows = await rodar(compileDensitySql({ catalog: CAT, baseSql: base(), x: 'faturamento', y: 'ticket_medio', bins: 8, log }));
      expect(rows.reduce((s, r) => s + r.observacoes, 0), `log=${log}`).toBe(n);
      expect(rows.every((r) => r.total_obs === n)).toBe(true);
      expect(Math.max(...rows.map((r) => r.cel_x))).toBeLessThanOrEqual(7);
      expect(typeof rows[0].observacoes).toBe('number'); // inteiro, não o BIGINT em texto
    }
  });

  it('a célula aberta é DESENHADA com a largura das outras; só a borda original vai ao máximo', async () => {
    const rows = await rodar(compileDensitySql({ catalog: CAT, baseSql: base(), x: 'faturamento', y: 'ticket_medio', bins: 8 }));
    const larguras = [...new Set(rows.map((r) => (r.cx1 - r.cx0).toFixed(6)))];
    expect(larguras).toHaveLength(1);
    const aberta = rows.find((r) => r.x_aberta);
    expect(aberta).toBeTruthy();
    expect(aberta.x_fim).toBeGreaterThan(aberta.cx1);
  });

  it('log: as bordas originais voltam da escala desenhada (10^t − 1)', async () => {
    const rows = await rodar(compileDensitySql({ catalog: CAT, baseSql: base(), x: 'faturamento', y: 'ticket_medio', bins: 8, log: true }));
    const r = rows[0];
    expect(r.x_ini).toBeCloseTo(Math.pow(10, r.cx0) - 1, 6);
    expect(r.y_fim).toBeCloseTo(Math.pow(10, r.cy1) - 1, 6);
  });

  it('negativas e sem valor ficam de fora e são CONTADAS', async () => {
    const sql = compileDensitySql({
      catalog: CAT,
      baseSql: `select * from (values ('a', 1.0, 1.0), ('b', -5.0, 2.0), ('c', null, 3.0), ('d', 10.0, 10.0)) t(k, x, y)`,
      x: 'x', y: 'y', bins: 5, log: true,
    });
    const rows = await rodar(sql);
    expect(rows[0]).toMatchObject({ total_obs: 2, sem_valor: 1, negativos: 1 });
  });

  it('bins fora de 5–60 é erro, não conserto silencioso', () => {
    expect(() => compileDensitySql({ catalog: CAT, baseSql: 'select 1', x: 'a', y: 'b', bins: 3 })).toThrow(/entre 5 e 60/);
  });
});

describe('graph.density no funil e no registro', () => {
  const bloco = (density) =>
    compileSemanticBlock({
      catalog: CAT,
      hash: 'h',
      factColumns: COLS,
      catSel: { metrics: ['faturamento', 'ticket_medio'], dims: [{ dim: 'cliente' }] },
      style: 'graph.density',
      density,
      vbId: 'vb_d',
    });

  it('compila a grade e o <DensityChart>, com os eixos nomeados e o log no marcador', async () => {
    const md = bloco({ bins: 10, log: true });
    expect(md).toContain('<DensityChart data={vb_d} xFmt=brl yFmt=brl log=true xAxisTitle="Faturamento" yAxisTitle="Ticket médio"/>');
    expect(md).toMatch(/"density":\{"bins":10,"log":true\}/);
    const sql = parseBlocks(md).find((b) => b.type === 'sql').sql;
    expect(sql).toMatch(/densidade 2D \(10×10 células, escala log/);
    const rows = await rodar(sql);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('contrato: 1 dimensão e 2 métricas', () => {
    const s = styleById('graph.density');
    const d = { dim: 'c', alias: 'c', column: 'c' };
    expect(s.requires({ dims: [d], metrics: [{ alias: 'a' }, { alias: 'b' }] }).ok).toBe(true);
    expect(s.requires({ dims: [d, d], metrics: [{ alias: 'a' }, { alias: 'b' }] }).ok).toBe(false);
    expect(s.requires({ dims: [d], metrics: [{ alias: 'a' }] }).reason).toMatch(/X · Y/);
  });
});

describe('motor do DensityChart', () => {
  const rows = [
    { cx0: 0, cx1: 1, cy0: 0, cy1: 1, x_ini: 0, x_fim: 9, y_ini: 0, y_fim: 9, x_aberta: false, y_aberta: false, observacoes: 90, total_obs: 100, sem_valor: 3, negativos: 1 },
    { cx0: 1, cx1: 2, cy0: 1, cy1: 2, x_ini: 9, x_fim: 99, y_ini: 9, y_fim: 99, x_aberta: true, y_aberta: false, observacoes: 10, total_obs: 100, sem_valor: 3, negativos: 1 },
  ];

  it('cor pela raiz da contagem, legenda nas contagens das pontas, N e exclusões escritos', () => {
    const o = buildDensityOption({ rows, attrs: { log: 'true', xAxisTitle: 'Acessos', yAxisTitle: 'Citações' } });
    expect(o.series[0].data[0][4]).toBeCloseTo(Math.sqrt(90));
    expect(o.visualMap.text).toEqual(['90', '1']);
    expect(o.graphic[0].style.text).toBe('100 observações · fora do gráfico: 3 sem valor · 1 negativas (escala log)');
    expect(o.xAxis.name).toBe('Acessos (escala log)');
  });

  it('log: marcas em 0, 1, 10… e rótulos no valor original', () => {
    const o = buildDensityOption({ rows, attrs: { log: 'true' } });
    const marcas = o.xAxis.axisLabel.customValues;
    // domínio desenhado 0–2 (até duas décadas): 1-2-5 de cada década; o 100 (t ≈ 2,004) passa do fim
    expect(marcas.map((t) => Math.round(Math.pow(10, t) - 1))).toEqual([0, 1, 2, 5, 10, 20, 50]);
    expect(o.xAxis.axisLabel.formatter(Math.log10(1 + 10))).toBe('10');
  });

  it('tooltip: as faixas das duas medidas, a aberta com +, e a parcela do total', () => {
    const o = buildDensityOption({ rows, attrs: { xAxisTitle: 'Acessos', yAxisTitle: 'Citações' } });
    const tip = o.tooltip.formatter({ dataIndex: 1 });
    expect(tip).toContain('Acessos: 9 ou mais (até 99)');
    expect(tip).toContain('<b>10</b> observações (10%)');
  });
});

describe('breaks e plano', () => {
  it('poucas observações avisa graph.bubble (pelo total_obs, porque o bloco devolve células)', () => {
    const vb = { style: 'graph.density', dims: [{ dim: 'c', alias: 'c', column: 'c' }], metrics: [{ alias: 'a' }, { alias: 'b' }] };
    const medidas = medidasDe(vb);
    expect(medidas.map((m) => m.col)).toEqual(['total_obs']);
    const linha = (n) => ({ [medidas[0].chave]: n });
    expect(avaliarBreaks(vb, { medidas, linha: linha(150) }).avisos.map((a) => a.use)).toEqual(['graph.bubble']);
    expect(avaliarBreaks(vb, { medidas, linha: linha(5000) }).avisos).toEqual([]);
  });

  it('a bolha com mais de ~500 pontos avisa graph.density', () => {
    const vb = { style: 'graph.bubble', dims: [{ dim: 'c', alias: 'c', column: 'c' }], metrics: [{ alias: 'a' }, { alias: 'b' }] };
    const medidas = medidasDe(vb);
    const linha = Object.fromEntries(medidas.map((m) => [m.chave, 800]));
    expect(avaliarBreaks(vb, { medidas, linha }).avisos.map((a) => a.use)).toEqual(['graph.density']);
  });

  it('reportPlan: density.bins obrigatório e no intervalo; density fora do estilo é erro', () => {
    const plano = (b) => ({
      version: 1, title: 't', purpose: 'p', visibility: 'public', catalog: 'comissoes', globalParams: [], warnings: [],
      pages: [{ path: 'p.md', title: 'P', blocks: [{ metrics: ['faturamento', 'ticket_medio'], dims: [{ dim: 'unidade' }], filters: [], ...b }] }],
    });
    expect(validateReportPlan(plano({ style: 'graph.density', density: { bins: 20, log: true } }), { catalog: CAT })).toEqual([]);
    const paths = (b) => validateReportPlan(plano(b), { catalog: CAT }).map((e) => e.path);
    expect(paths({ style: 'graph.density' })).toContain('pages[0].blocks[0].density.bins');
    expect(paths({ style: 'graph.density', density: { bins: 80 } })).toContain('pages[0].blocks[0].density.bins');
    expect(paths({ style: 'graph.density', density: { bins: 20, log: 'sim' } })).toContain('pages[0].blocks[0].density.log');
    expect(paths({ style: 'graph.bubble', density: { bins: 20 } })).toContain('pages[0].blocks[0].density');
  });
});
