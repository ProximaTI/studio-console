import { describe, it, expect } from 'vitest';
import { compileSemanticBlock } from '../shared/reportCompiler.js';
import { validateCatalog } from '../shared/semanticCatalog.js';
import { validateReportPlan } from '../shared/reportPlan.js';
import { buildMapOption } from '../shared/mapOption.js';

// Mapas e rede de colaboração (capes-bi, 01/10/2026): um seletor de país que ABRE
// no Brasil, um mapa de arcos que corta as ligações fracas e uma rede sem seta.
// O caso que quebrava: o connectionmap é estilo por papéis (monta o próprio SQL)
// e lia o `from` do argumento como coluna — `"pais" like …` numa dimensão cuja
// coluna é pais_a_nome —, e o 2º bloco da página nem recebia o argumento.

const FACT_COLS = ['nivel', 'pais_a_nome', 'nome_a', 'nome_b', 'lat_a', 'lon_a', 'lat_b', 'lon_b', 'cs', 'works'];
const CAT = {
  model: 'pares',
  fact: 'pares_fato',
  relation: { directed: false },
  dimensions: {
    nivel: { column: 'nivel' },
    pais: { column: 'pais_a_nome', label: 'País' },
    origem: { columns: ['nome_a', 'lat_a'], key: 'nome_a', node: { label: 'nome_a' } },
    destino: { columns: ['nome_b', 'lat_b'], key: 'nome_b', node: { label: 'nome_b' } },
  },
  metrics: { cs: { agg: 'sum', column: 'cs', fmt: 'num1' } },
};
const ROLES = { fromName: 'nome_a', fromLat: 'lat_a', fromLon: 'lon_a', toName: 'nome_b', toLat: 'lat_b', toLon: 'lon_b', weight: 'cs' };
const PAIS = { name: 'pais', type: 'enum', from: 'pais', default: 'Brasil', label: 'País' };

const bloco = (over) =>
  compileSemanticBlock({
    catalog: CAT,
    hash: 'h',
    factColumns: FACT_COLS,
    catSel: { metrics: ['cs'], dims: [] },
    filters: [{ dim: 'nivel', values: ['País'] }],
    style: 'connectionmap',
    roles: ROLES,
    vbId: 'vb_mapa',
    ...over,
  });
const sqlDe = (md, nome) => md.match(new RegExp('```sql ' + nome + '\\n([\\s\\S]*?)\\n```'))[1];

describe('connectionmap semântico com seletor', () => {
  it('o argumento vira predicado sobre a COLUNA da dimensão, não sobre o nome dela', () => {
    const sql = sqlDe(bloco({ params: [PAIS] }), 'vb_mapa');
    expect(sql).toContain(`cast("pais_a_nome" as varchar) like '\${inputs.pais.value}'`);
    expect(sql).not.toMatch(/"pais"/);
    expect(sql).toContain(`"nivel" = 'País'`);
  });

  it('o argumento SILENCIOSO (2º bloco da página) também filtra', () => {
    const md = bloco({ quietParams: [PAIS] });
    expect(sqlDe(md, 'vb_mapa')).toContain('${inputs.pais.value}');
    expect(md).not.toContain('<Dropdown'); // o seletor sai uma vez, no 1º bloco
  });

  it('limit corta as ligações fracas: as N mais pesadas', () => {
    const sql = sqlDe(bloco({ limit: 40 }), 'vb_mapa');
    expect(sql).toMatch(/order by "cs" desc\nlimit 40$/);
  });

  it('seletor com default abre no valor declarado, sem a opção Todos', () => {
    const md = bloco({ params: [PAIS] });
    expect(md).toContain('<Dropdown name=pais data={vb_mapa_pais_opts} value=value title="País" defaultValue="Brasil">');
    expect(md).not.toContain('valueLabel="Todos"');
  });

  it('default "%" (ou omitido) mantém o Todos e não ganha defaultValue', () => {
    for (const p of [{ ...PAIS, default: '%' }, { name: 'pais', type: 'enum', from: 'pais' }]) {
      const md = bloco({ params: [p] });
      expect(md).toContain('valueLabel="Todos"');
      expect(md).not.toContain('defaultValue');
    }
  });
});

describe('graph.network: relação sem direção vem do catálogo', () => {
  const rede = (catalog) =>
    compileSemanticBlock({
      catalog,
      hash: 'h',
      factColumns: FACT_COLS,
      catSel: { metrics: ['cs'], dims: [{ dim: 'origem' }, { dim: 'destino' }] },
      style: 'graph.network',
      vbId: 'vb_rede',
    });

  it('relation.directed: false → RelationGraph sem seta', () => {
    expect(rede(CAT)).toMatch(/<RelationGraph [^>]*directed=false/);
  });

  it('sem relation, o marcador não muda (dirigida é o padrão do motor)', () => {
    const { relation, ...semRelacao } = CAT;
    const md = rede(semRelacao);
    expect(md).not.toContain('directed');
  });

  it('o catálogo valida relation', () => {
    const erros = (relation) => validateCatalog({ ...CAT, relation }, FACT_COLS).map((e) => e.path);
    expect(erros({ directed: false })).not.toContain('relation.directed');
    expect(erros({ directed: 'não' })).toContain('relation.directed');
    expect(erros({ peso: true })).toContain('relation.peso');
    expect(erros([])).toContain('relation');
  });
});

describe('plano: default do argumento', () => {
  const plano = (def) => ({
    version: 1,
    title: 'Mapa',
    purpose: 'x',
    visibility: 'public',
    catalog: 'pares',
    globalParams: [{ name: 'pais', type: 'enum', from: 'pais', default: def }],
    pages: [{ path: 'mapa.md', title: 'Mapa', blocks: [{ id: 'k', metrics: ['cs'], dims: [], filters: [], style: 'freeform' }] }],
  });
  const erroDefault = (def) =>
    validateReportPlan(plano(def), { catalog: CAT, factColumns: FACT_COLS }).some((e) => e.path === 'globalParams[0].default');

  it('aceita texto e recusa o que não é valor de seletor', () => {
    expect(erroDefault('Brasil')).toBe(false);
    expect(erroDefault('%')).toBe(false);
    expect(erroDefault(['Brasil', 'China'])).toBe(true);
  });

  // A validação ESTRUTURAL da spec (loadReports) não abre o banco: sem colunas
  // conhecidas, todo estilo por papéis acusava "colunas inexistentes". Quem
  // conhece o fato (build/apply) é que confere — e lá a coluna errada barra.
  const comMapa = (roles) => ({
    ...plano('Brasil'),
    pages: [{ path: 'mapa.md', title: 'Mapa', blocks: [{ id: 'm', metrics: ['cs'], dims: [], filters: [], style: 'connectionmap', roles }] }],
  });
  const errosMapa = (roles, factColumns) =>
    validateReportPlan(comMapa(roles), { catalog: CAT, factColumns }).filter((e) => e.path.endsWith('.style'));

  it('papéis do mapa: sem colunas conhecidas não acusa; com colunas, a errada barra', () => {
    expect(errosMapa(ROLES, undefined)).toEqual([]);
    expect(errosMapa(ROLES, FACT_COLS)).toEqual([]);
    const errado = errosMapa({ ...ROLES, toLat: 'latitude_b' }, FACT_COLS);
    expect(errado).toHaveLength(1);
    expect(errado[0].message).toMatch(/latitude_b/);
  });
});

describe('buildMapOption: o ponto é a entidade, não a coordenada', () => {
  const rows = [
    { a: 'USP', alat: -23.55, alon: -46.63, b: 'UNESP', blat: -23.55, blon: -46.63, w: 120.5 },
    { a: 'USP', alat: -23.55, alon: -46.63, b: 'UFRJ', blat: -22.9, blon: -43.18, w: 1500 },
  ];
  const attrs = { fromName: 'a', fromLat: 'alat', fromLon: 'alon', toName: 'b', toLat: 'blat', toLon: 'blon', weight: 'w' };
  const opt = buildMapOption({ rows, attrs });
  const pontos = opt.series[1].data;

  it('duas instituições na mesma cidade continuam dois pontos', () => {
    expect(pontos.map((p) => p.name).sort()).toEqual(['UFRJ', 'UNESP', 'USP']);
    expect(pontos.find((p) => p.name === 'USP').value[2]).toBeCloseTo(1620.5);
    expect(pontos.find((p) => p.name === 'UNESP').value[2]).toBeCloseTo(120.5);
  });

  it('o tooltip formata o peso em pt-BR', () => {
    const arco = opt.tooltip.formatter({ seriesType: 'lines', data: { fromName: 'USP', toName: 'UFRJ', w: 1500 } });
    expect(arco).toContain('<b>1.500</b>');
    const cs = opt.tooltip.formatter({ seriesType: 'lines', data: { fromName: 'USP', toName: 'UNESP', w: 120.5 } });
    expect(cs).toContain('<b>120,5</b>');
  });
});
