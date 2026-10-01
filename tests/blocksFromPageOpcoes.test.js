import { describe, it, expect } from 'vitest';
import { blocksFromPage } from '../server/reports.js';
import { compileSemanticBlock } from '../shared/reportCompiler.js';
import { loadCatalogs } from '../server/semantic.js';

// A sincronização página → spec (syncPageToSpec, a cada PUT de página possuída)
// e a reabsorção leem os blocos do marcador por blocksFromPage. As opções de
// bloco que não voltavam dali sumiam da spec em silêncio — bastava um autosave.
const comissoes = loadCatalogs('exemplo').find((m) => m.model === 'comissoes');
const bloco = (extra) =>
  compileSemanticBlock({
    catalog: comissoes.catalog,
    hash: comissoes.hash,
    factColumns: [],
    catSel: extra.catSel,
    filters: [],
    params: [],
    style: extra.style,
    vbId: 'vb_x',
    ...extra.opts,
  });

describe('blocksFromPage devolve as opções de bloco do marcador', () => {
  it('order, table (tabular) e stack (group empilhado) sobrevivem ao ida-e-volta', () => {
    const tab = bloco({ style: 'tabular', catSel: { metrics: ['atendimentos'], dims: [{ dim: 'unidade' }] }, opts: { order: [{ by: 'unidade', dir: 'asc' }], table: { search: true, rows: 25 } } });
    expect(blocksFromPage(tab)[0]).toMatchObject({ order: [{ by: 'unidade', dir: 'asc' }], table: { search: true, rows: 25 } });
    const grp = bloco({ style: 'group', catSel: { metrics: ['atendimentos'], dims: [{ dim: 'regiao' }, { dim: 'servico' }] }, opts: { stack: 'percent' } });
    expect(blocksFromPage(grp)[0].stack).toBe('percent');
  });

  it('orientation e reference (graph.bar) sobrevivem; bloco sem opção não ganha chave', () => {
    const bar = bloco({ style: 'graph.bar', catSel: { metrics: ['atendimentos'], dims: [{ dim: 'unidade' }] }, opts: { orientation: 'horizontal', reference: [{ value: 100, label: 'meta' }] } });
    expect(blocksFromPage(bar)[0]).toMatchObject({ orientation: 'horizontal', reference: [{ value: 100, label: 'meta' }] });
    const nu = blocksFromPage(bloco({ style: 'graph.bar', catSel: { metrics: ['atendimentos'], dims: [{ dim: 'unidade' }] }, opts: {} }))[0];
    for (const k of ['table', 'order', 'reference', 'stack', 'orientation']) expect(nu).not.toHaveProperty(k);
  });
});
