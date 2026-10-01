import { describe, it, expect } from 'vitest';
import {
  relationGraphModel,
  buildRelationGraphOption,
  relationInspector,
  initialSelection,
  neighborsOf,
} from '../shared/relationGraph.js';
import { lintEvidenceCompat } from '../shared/evidenceLint.js';

// Recursos → execução → fornecedores → compromisso: o formato do mapa de
// relações financeiras do fiscal do Portal.
const NODES = [
  { id: 'loa', label: 'LOA 2026', group: 'Recursos', layer: 0, value: 421.3, detail: 'Dotação.' },
  { id: 'pag', label: 'Pagamentos', group: 'Execução', layer: 1, value: 421.2 },
  { id: 'els', label: 'Elsevier', group: 'Fornecedores', layer: 2, value: 148.2 },
  { id: 'acs', label: 'ACS', group: 'Fornecedores', layer: 2, value: 46.0 },
];
const EDGES = [
  { source: 'loa', target: 'pag', value: 421.3 },
  { source: 'pag', target: 'els', value: 148.2 },
  { source: 'pag', target: 'acs', value: 46.0 },
  { source: 'acs', target: 'ir', value: 15.3 }, // 'ir' só existe na aresta
  { source: 'els', target: 'ir', value: 0 }, // sem valor: não liga nada
];
const model = () => relationGraphModel({ nodeRows: NODES, edgeRows: EDGES, attrs: {} });

describe('RelationGraph — modelo', () => {
  it('nó citado só em aresta nasce uma camada depois da origem, com o valor do que entra', () => {
    const m = model();
    const ir = m.nodes.find((n) => n.id === 'ir');
    expect(ir).toMatchObject({ label: 'ir', layer: 3, value: 15.3, group: '' });
    expect(m.edges).toHaveLength(4); // a de valor 0 foi descartada
  });

  it('grupos na ordem esquerda → direita; determinístico', () => {
    expect(model().groups).toEqual(['Recursos', 'Execução', 'Fornecedores']);
    expect(JSON.stringify(model())).toBe(JSON.stringify(model()));
  });

  it('colunas renomeáveis por atributo', () => {
    const m = relationGraphModel({
      nodeRows: [{ k: 'a', nome: 'A', camada: 0 }],
      edgeRows: [{ de: 'a', para: 'b', v: 2 }],
      attrs: { nodeId: 'k', nodeLabel: 'nome', nodeLayer: 'camada', source: 'de', target: 'para', edgeValue: 'v' },
    });
    expect(m.nodes.map((n) => [n.id, n.label, n.layer])).toEqual([['a', 'A', 0], ['b', 'b', 1]]);
  });
});

describe('RelationGraph — opção e seleção', () => {
  it('camadas da esquerda para a direita; o maior da camada fica no alto', () => {
    const d = buildRelationGraphOption({ model: model(), selected: null, attrs: {} }).series[0].data;
    const p = Object.fromEntries(d.map((n) => [n.id, n]));
    expect(p.loa.x).toBeLessThan(p.pag.x);
    expect(p.pag.x).toBeLessThan(p.els.x);
    expect(p.els.x).toBe(p.acs.x);
    expect(p.els.y).toBeLessThan(p.acs.y);
    expect(p.els.symbolSize).toBeGreaterThan(p.acs.symbolSize);
  });

  it('seleção isola: fora da vizinhança esmaece, arestas que tocam o nó ficam fortes', () => {
    const m = model();
    expect([...neighborsOf(m, 'acs')].sort()).toEqual(['acs', 'ir', 'pag']);
    const s = buildRelationGraphOption({ model: m, selected: 'acs', attrs: {} }).series[0];
    const op = Object.fromEntries(s.data.map((n) => [n.id, n.itemStyle.opacity]));
    expect(op).toMatchObject({ acs: 1, pag: 1, ir: 1, loa: 0.15, els: 0.15 });
    const forte = s.links.filter((l) => l.lineStyle.opacity > 0.5).map((l) => l.source + '>' + l.target);
    expect(forte.sort()).toEqual(['acs>ir', 'pag>acs']);
  });

  it('painel: valor formatado, relações por valor com o sentido', () => {
    const info = relationInspector(model(), 'pag', { fmt: 'num1' });
    expect(info).toMatchObject({ label: 'Pagamentos', group: 'Execução', valueText: '421,2' });
    expect(info.relations.map((r) => [r.dir, r.id, r.valueText])).toEqual([
      ['in', 'loa', '421,3'],
      ['out', 'els', '148,2'],
      ['out', 'acs', '46,0'],
    ]);
  });

  it('focus= escolhe o nó inicial só se ele existir', () => {
    expect(initialSelection(model(), { focus: 'pag' })).toBe('pag');
    expect(initialSelection(model(), { focus: 'nao_existe' })).toBeNull();
    expect(initialSelection(model(), {})).toBeNull();
  });
});

it('RelationGraph está registrado no linter: aviso de porte, nunca unknown-component', () => {
  const md = (c) => '```sql e\nselect 1\n```\n\n<' + c + ' data={e} nodes={n}/>\n';
  expect(lintEvidenceCompat(md('RelationGraph')).map((f) => [f.level, f.code])).toEqual([['warn', 'custom-component']]);
  expect(lintEvidenceCompat(md('Inexistente')).map((f) => f.code)).toEqual(['unknown-component']); // o teste enxerga a falha
});
