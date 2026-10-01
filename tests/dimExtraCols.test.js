import { describe, it, expect } from 'vitest';
import { compileSemanticBlock } from '../shared/reportCompiler.js';
import { dimExtraCols } from '../shared/semanticCompile.js';
import { validateCatalog } from '../shared/semanticCatalog.js';
import { findViewblocks } from '../shared/viewblock.js';
import { loadCatalogs } from '../server/semantic.js';

// Dimensão columns+key (no APC, ies: [ies_sigla, ies_nome, status_juridico]): o SQL
// seleciona todas as colunas, mas a DataTable listava só a CHAVE — "UFRJ" sem
// "Universidade Federal do Rio de Janeiro". Fixture: o catálogo jornada do exemplo,
// cujas dimensões origem/destino são columns+key com titles e hidden.
const catalogos = loadCatalogs('exemplo');
const jornada = catalogos.find((m) => m.model === 'jornada');
const J = jornada.catalog;
const COMISSOES = catalogos.find((m) => m.model === 'comissoes').catalog;
const FACT_COLS = ['origem', 'origem_familia', 'origem_atendimentos', 'origem_detalhe', 'destino', 'destino_familia', 'destino_atendimentos', 'destino_detalhe', 'retornos'];
// as duas dimensões sem titles/hidden: o caso básico, todas as colunas além da chave
const cru = (d) => ({ columns: d.columns, key: d.key, label: d.label });
const CRU = { ...J, dimensions: { ...J.dimensions, origem: cru(J.dimensions.origem), destino: cru(J.dimensions.destino) } };
const bloco = (style, dims, metrics = ['retornos'], catalog = CRU) =>
  compileSemanticBlock({ catalog, hash: jornada.hash, factColumns: FACT_COLS, catSel: { metrics, dims }, style, params: [] });
const dimsDoMarcador = (md) => findViewblocks(md)[0].meta.dims;

describe('colunas descritivas de dimensão columns+key na tabela', () => {
  it('dimExtraCols: as colunas além da chave, na ordem declarada; coluna única e nível não têm', () => {
    expect(dimExtraCols(CRU, { dim: 'origem' })).toEqual([{ column: 'origem_familia' }, { column: 'origem_atendimentos' }, { column: 'origem_detalhe' }]);
    expect(dimExtraCols(J, { dim: 'familia_origem' })).toEqual([]);
    expect(dimExtraCols(COMISSOES, { dim: 'tempo', level: 'ano' })).toEqual([]);
  });

  it('tabular: um <Column> por coluna descritiva, logo depois da chave', () => {
    const md = bloco('tabular', [{ dim: 'origem' }]);
    expect(md).toContain('  <Column id=origem title="Serviço de antes"/>\n  <Column id=origem_familia/>\n  <Column id=origem_atendimentos/>\n  <Column id=origem_detalhe/>\n');
    expect(dimsDoMarcador(md)[0].extras).toEqual([{ column: 'origem_familia' }, { column: 'origem_atendimentos' }, { column: 'origem_detalhe' }]);
  });

  it('group fora do cruzamento simples é tabela e também ganha as colunas', () => {
    const duas = { ...CRU, metrics: { ...CRU.metrics, maior_troca: { agg: 'max', column: 'retornos', label: 'Maior troca' } } };
    const md = bloco('group', [{ dim: 'origem' }, { dim: 'destino' }], ['retornos', 'maior_troca'], duas);
    expect(md).toContain('<Column id=origem_familia/>');
    expect(md).toContain('<Column id=destino_familia/>');
  });

  it('gráficos não mudam: bar e group empilhado ficam sem extras no marcador', () => {
    expect(dimsDoMarcador(bloco('graph.bar', [{ dim: 'origem' }]))[0].extras).toBeUndefined();
    const empilhado = bloco('group', [{ dim: 'familia_origem' }, { dim: 'destino' }]);
    expect(empilhado).toContain('type=stacked');
    expect(dimsDoMarcador(empilhado).every((d) => d.extras === undefined)).toBe(true);
  });

  it('titles do catálogo viram o cabeçalho da coluna descritiva', () => {
    expect(bloco('tabular', [{ dim: 'origem' }], ['retornos'], J)).toContain('<Column id=origem_familia title="Família"/>');
    const cat = { ...CRU, dimensions: { ...CRU.dimensions, origem: { ...CRU.dimensions.origem, titles: { origem_detalhe: 'Descrição' } } } };
    const md = bloco('tabular', [{ dim: 'origem' }], ['retornos'], cat);
    expect(md).toContain('<Column id=origem_detalhe title="Descrição"/>');
    expect(md).toContain('<Column id=origem_familia/>');
  });

  it('hidden tira da tabela uma coluna técnica, sem tirá-la da dimensão', () => {
    const md = bloco('tabular', [{ dim: 'origem' }], ['retornos'], J); // hidden: [origem_atendimentos, origem_detalhe]
    expect(md).toContain('<Column id=origem_familia title="Família"/>');
    expect(md).not.toContain('<Column id=origem_atendimentos');
    expect(md).not.toContain('<Column id=origem_detalhe');
    expect(md).toMatch(/\borigem_detalhe\b/); // o SQL segue trazendo a coluna (o nó do grafo a usa)
    expect(dimExtraCols(J, { dim: 'origem' })).toEqual([{ column: 'origem_familia', title: 'Família' }]);
  });

  it('validação de hidden: só com columns, só colunas declaradas, nunca a chave', () => {
    const com = (dim) => validateCatalog({ ...J, dimensions: { ...J.dimensions, x: dim } }, FACT_COLS);
    const msgs = (errs) => errs.filter((e) => String(e.path).includes('dimensions.x'));
    expect(msgs(com({ columns: ['origem', 'origem_familia'], key: 'origem', hidden: ['origem_familia'] }))).toEqual([]);
    expect(msgs(com({ column: 'destino', hidden: ['destino'] }))).toHaveLength(1);
    expect(msgs(com({ columns: ['origem', 'origem_familia'], key: 'origem', hidden: ['destino'] }))).toHaveLength(1);
    expect(msgs(com({ columns: ['origem', 'origem_familia'], key: 'origem', hidden: ['origem'] }))).toHaveLength(1);
  });

  it('validação de titles: só com columns, só colunas declaradas, nunca a chave', () => {
    const com = (dim) => validateCatalog({ ...J, dimensions: { ...J.dimensions, x: dim } }, FACT_COLS);
    const msgs = (errs) => errs.filter((e) => String(e.path || e).includes('dimensions.x')).map((e) => e.message || e);
    expect(msgs(com({ columns: ['origem', 'origem_familia'], key: 'origem', titles: { origem_familia: 'Família' } }))).toEqual([]);
    expect(msgs(com({ column: 'destino', titles: { destino: 'Destino' } }))).toHaveLength(1);
    expect(msgs(com({ columns: ['origem', 'origem_familia'], key: 'origem', titles: { destino: 'D' } }))).toHaveLength(1);
    expect(msgs(com({ columns: ['origem', 'origem_familia'], key: 'origem', titles: { origem: 'Serviço' } }))).toHaveLength(1);
  });
});
