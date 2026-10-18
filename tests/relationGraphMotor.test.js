import { describe, it, expect } from 'vitest';
import {
  relationGraphModel,
  relationGraphLayout,
  layoutOf,
  buildRelationGraphOption,
  relationInspector,
  initialSelection,
  collabAttrs,
} from '../shared/relationGraph.js';
import { compileSemanticBlock } from '../shared/reportCompiler.js';
import { validateCatalog } from '../shared/semanticCatalog.js';
import { findViewblocks } from '../shared/viewblock.js';

// Motor único dos grafos: rede só de arestas, força determinística, adaptador do
// CollaborationGraph e o estilo graph.network sobre o catálogo.

const REDE = [
  { a: 'UFRJ', b: 'USP', p: 12 },
  { a: 'USP', b: 'UNICAMP', p: 30 },
  { a: 'UNICAMP', b: 'UFMG', p: 4 },
  { a: 'UFMG', b: 'UFRJ', p: 7 },
  { a: 'UFRGS', b: 'USP', p: 9 },
  { a: 'UFRJ', b: 'USP', p: 3 }, // repetida: soma
];
const REDE_ATTRS = { source: 'a', target: 'b', edgeValue: 'p' };
const rede = () => relationGraphModel({ edgeRows: REDE, attrs: REDE_ATTRS });

describe('RelationGraph — rede só de arestas', () => {
  it('atributos do nó vêm das pontas da aresta (uma query só)', () => {
    const m = relationGraphModel({
      edgeRows: [{ o: 'x', o_nome: 'Xis', o_grupo: 'G1', d: 'y', d_nome: 'Ípsilon', d_grupo: 'G2', v: 5 }],
      attrs: { source: 'o', target: 'd', edgeValue: 'v', sourceLabel: 'o_nome', sourceGroup: 'o_grupo', targetLabel: 'd_nome', targetGroup: 'd_grupo' },
    });
    expect(m.nodes.map((n) => [n.id, n.label, n.group])).toEqual([
      ['x', 'Xis', 'G1'],
      ['y', 'Ípsilon', 'G2'],
    ]);
  });

  it('valor de nó sem valor próprio: com direção, max(entra, sai); sem direção, a soma das ligações', () => {
    const val = (directed) =>
      relationGraphModel({ edgeRows: REDE, attrs: { ...REDE_ATTRS, directed } }).nodes.find((n) => n.id === 'USP').value;
    expect(val('true')).toBe(30); // entra 15 + 9 = 24; sai 30
    expect(val('false')).toBe(54); // 15 + 9 + 30
  });

  it('aresta repetida soma; sem coluna de peso, cada aresta vale 1', () => {
    expect(rede().edges.find((e) => e.source === 'UFRJ' && e.target === 'USP').value).toBe(15);
    const sem = relationGraphModel({ edgeRows: [{ a: 'p', b: 'q' }], attrs: { source: 'a', target: 'b' } });
    expect(sem.edges).toEqual([{ source: 'p', target: 'q', value: 1 }]);
  });

  it('layout: camadas quando há camada, força quando não; force-directed é sinônimo', () => {
    const camadas = relationGraphModel({ nodeRows: [{ id: 'a', layer: 0 }], edgeRows: [{ source: 'a', target: 'b', value: 1 }], attrs: {} });
    expect(layoutOf(camadas, {})).toBe('layers');
    expect(layoutOf(rede(), {})).toBe('force');
    expect(layoutOf(rede(), { layout: 'force-directed' })).toBe('force');
    expect(layoutOf(rede(), { layout: 'circle' })).toBe('circle');
  });

  it('força é determinística — mesmo desenho a cada render e com as linhas em outra ordem', () => {
    const pos = (rows) => {
      const L = relationGraphLayout(relationGraphModel({ edgeRows: rows, attrs: REDE_ATTRS }), {});
      return Object.fromEntries([...L.pos].map(([id, p]) => [id, [p.x, p.y]]));
    };
    const a = pos(REDE);
    expect(pos(REDE)).toEqual(a);
    expect(pos([...REDE].reverse())).toEqual(a);
    for (const [x, y] of Object.values(a)) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1000);
    }
    const pts = Object.values(a).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
    expect(new Set(pts).size).toBe(pts.length); // nós distintos não caem no mesmo ponto
  });

  it('grafo grande: rótulo só nos 25 maiores e na vizinhança selecionada', () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ a: 'hub', b: 'n' + String(i).padStart(2, '0'), p: i + 1 }));
    const m = relationGraphModel({ edgeRows: rows, attrs: REDE_ATTRS });
    const vis = (sel) => buildRelationGraphOption({ model: m, selected: sel, attrs: {} }).series[0].data.filter((d) => d.label.show).length;
    expect(vis(null)).toBe(25);
    expect(vis('hub')).toBe(61); // o hub liga todos: a vizinhança inteira ganha rótulo
  });
});

it('RELATION_GRAPH_ATTRS cobre todo atributo que o motor lê (os portes declaram as props por ela)', async () => {
  const fs = await import('node:fs');
  const { RELATION_GRAPH_ATTRS } = await import('../shared/relationGraph.js');
  const src = fs.readFileSync(new URL('../shared/relationGraph.js', import.meta.url), 'utf8');
  const lidos = new Set([...src.matchAll(/col\(a, '(\w+)'/g), ...src.matchAll(/\b(?:a|attrs)\.(\w+)/g)].map((m) => m[1]));
  for (const lado of ['source', 'target']) for (const k of ['Label', 'Group', 'Layer', 'Value', 'Detail']) lidos.add(lado + k); // lado('source'|'target')
  expect([...lidos].filter((x) => !RELATION_GRAPH_ATTRS.includes(x))).toEqual([]);
});

describe('escala 1:1 — nó redondo em qualquer largura', () => {
  // O ECharts encaixa a caixa das posições dos nós na área da série escalando x
  // e y SEPARADAMENTE; se as duas caixas não forem iguais, o nó vira elipse.
  const caixaDosCentros = (serie) => {
    const xs = serie.data.map((d) => d.x);
    const ys = serie.data.map((d) => d.y);
    let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (x1 === x0) [x0, x1] = [x0 - 1, x1 + 1]; // o ECharts expande eixo degenerado em ±1
    if (y1 === y0) [y0, y1] = [y0 - 1, y1 + 1];
    return [x0, y0, x1 - x0, y1 - y0];
  };
  const areaDaSerie = (serie, size) => [serie.left, serie.top, size.width - serie.left - serie.right, size.height - serie.top - serie.bottom];
  const confere = (model, size) => {
    const serie = buildRelationGraphOption({ model, attrs: {}, size }).series[0];
    const [c, a] = [caixaDosCentros(serie), areaDaSerie(serie, size)];
    c.forEach((v, i) => expect(a[i]).toBeCloseTo(v, 6));
  };
  it('rede, camadas e caso degenerado (todos na mesma linha), em larguras diferentes', () => {
    const camadas = relationGraphModel({
      nodeRows: [{ id: 'a', layer: 0 }, { id: 'b', layer: 1 }, { id: 'c', layer: 1 }],
      edgeRows: [{ source: 'a', target: 'b', value: 2 }, { source: 'a', target: 'c', value: 1 }],
      attrs: {},
    });
    const cadeia = relationGraphModel({ // um nó por camada: y idêntico, eixo degenerado
      nodeRows: [{ id: 'a', layer: 0 }, { id: 'b', layer: 1 }, { id: 'c', layer: 2 }],
      edgeRows: [{ source: 'a', target: 'b', value: 1 }, { source: 'b', target: 'c', value: 1 }],
      attrs: {},
    });
    for (const size of [{ width: 447, height: 520 }, { width: 1200, height: 480 }, { width: 320, height: 300 }]) {
      confere(rede(), size);
      confere(camadas, size);
      confere(cadeia, size);
    }
  });
  it('sem animação — cada clique refaz a opção', () => {
    expect(buildRelationGraphOption({ model: rede(), attrs: {} }).animation).toBe(false);
  });
});

describe('CollaborationGraph → motor único', () => {
  it('contrato antigo: inst_a/inst_b, target_name, sem peso, sem direção', () => {
    const ga = collabAttrs({ nodes: 'n', edges: 'e', nodeId: 'id', nodeLabel: 'label' });
    expect(ga).toMatchObject({ data: 'e', nodes: 'n', directed: 'false', unweighted: 'true', layout: 'force' });
    const m = relationGraphModel({
      nodeRows: [{ id: 'A', label: 'Alfa' }],
      edgeRows: [{ inst_a: 'A', inst_b: 'B', target_name: 'Beta' }],
      attrs: ga,
    });
    expect(m.nodes.map((n) => [n.id, n.label])).toEqual([
      ['A', 'Alfa'],
      ['B', 'Beta'],
    ]);
    expect(m.edges).toEqual([{ source: 'A', target: 'B', value: 1 }]);
    expect(buildRelationGraphOption({ model: m, attrs: ga }).series[0].edgeSymbol).toEqual(['none', 'none']);
    expect(relationInspector(m, 'A', ga).relations[0].dir).toBe('both');
  });

  it('rede de ego: aresta sem origem usa o foco; link só quando a página declara linkBase', () => {
    const ga = collabAttrs({ focusNodeId: 'A', edgeWeight: 'w' });
    const m = relationGraphModel({ nodeRows: [], edgeRows: [{ target_id: 'B', w: 3 }], attrs: ga });
    expect(m.edges).toEqual([{ source: 'A', target: 'B', value: 3 }]);
    expect(initialSelection(m, ga)).toBe('A');
    expect(relationInspector(m, 'A', ga).link).toBeUndefined();
    const comLink = collabAttrs({ focusNodeId: 'A', linkBase: '/instituicao/' });
    expect(relationInspector(m, 'A', comLink).link).toBe('/instituicao/A/');
  });
});

describe('graph.network — estilo sobre o catálogo', () => {
  const CAT = {
    model: 'rel',
    fact: 'rel_fato',
    dimensions: {
      origem: {
        columns: ['origem', 'origem_rotulo', 'origem_grupo', 'origem_camada'],
        key: 'origem',
        label: 'De',
        node: { group: 'origem_grupo', layer: 'origem_camada' },
      },
      destino: {
        columns: ['destino', 'destino_rotulo', 'destino_grupo', 'destino_camada'],
        key: 'destino',
        label: 'Para',
        node: { label: 'destino_rotulo', group: 'destino_grupo', layer: 'destino_camada' },
      },
    },
    metrics: { valor: { agg: 'sum', column: 'valor', label: 'Valor', fmt: 'num1' } },
  };
  const COLS = ['origem', 'origem_rotulo', 'origem_grupo', 'origem_camada', 'destino', 'destino_rotulo', 'destino_grupo', 'destino_camada', 'valor'];
  const bloco = (style, catalog = CAT) =>
    compileSemanticBlock({
      catalog,
      hash: 'h',
      factColumns: COLS,
      catSel: { metrics: ['valor'], dims: [{ dim: 'origem' }, { dim: 'destino' }] },
      style,
      params: [],
      vbId: 'vb_g',
    });

  it('compila para <RelationGraph> de uma query, com os atributos de nó das duas pontas', () => {
    const md = bloco('graph.network');
    expect(md).toContain(
      '<RelationGraph data={vb_g} source=origem target=destino edgeValue=valor sourceLabel=origem_rotulo sourceGroup=origem_grupo sourceLayer=origem_camada targetLabel=destino_rotulo targetGroup=destino_grupo targetLayer=destino_camada fmt=num1/>'
    );
    for (const c of ['origem_rotulo', 'origem_grupo', 'destino_camada']) expect(md).toContain(`"${c}"`); // o SQL seleciona o que os atributos citam
  });

  it('sem node:, o rótulo é a 1ª coluna além da chave; os outros estilos não ganham node no marcador', () => {
    const semNode = { ...CAT, dimensions: { ...CAT.dimensions, origem: { ...CAT.dimensions.origem, node: undefined } } };
    const md = bloco('graph.network', semNode);
    expect(md).toContain('sourceLabel=origem_rotulo');
    expect(md).not.toContain('sourceGroup=');
    expect(findViewblocks(bloco('graph.sankey'))[0].meta.dims.every((d) => d.node === undefined)).toBe(true);
  });

  it('validação de node: só com columns, atributos conhecidos, colunas da própria dimensão', () => {
    const erros = (dim) =>
      validateCatalog({ ...CAT, dimensions: { ...CAT.dimensions, x: dim } }, COLS).filter((e) => String(e.path).includes('dimensions.x'));
    expect(erros({ columns: ['origem', 'origem_grupo'], key: 'origem', node: { group: 'origem_grupo' } })).toEqual([]);
    expect(erros({ column: 'origem', node: { group: 'origem_grupo' } })).toHaveLength(1);
    expect(erros({ columns: ['origem', 'origem_grupo'], key: 'origem', node: { cor: 'origem_grupo' } })).toHaveLength(1);
    expect(erros({ columns: ['origem', 'origem_grupo'], key: 'origem', node: { group: 'destino_grupo' } })).toHaveLength(1);
  });
});

// Rede DESCONEXA (capes-bi, rede das sedes: um núcleo SP/RJ/MG e ilhas
// estaduais). Antes a repulsão jogava as ilhas para as bordas e a normalização
// espremia o núcleo num ponto. Agora cada componente tem a própria caixa.
describe('RelationGraph — layout de força com ilhas', () => {
  const NUCLEO = [
    ['USP', 'UNICAMP'], ['USP', 'UNESP'], ['USP', 'UFRJ'], ['UFRJ', 'UFF'], ['UFRJ', 'UERJ'],
    ['UFMG', 'USP'], ['UFMG', 'UFRJ'], ['UNICAMP', 'UNESP'], ['UFRGS', 'USP'], ['UFPR', 'USP'],
  ];
  const ILHAS = [['UFPE', 'UFRPE'], ['UFPE', 'UPE'], ['UFC', 'UECE'], ['UFPA', 'UFRA'], ['UFAM', 'UEA']];
  const linhas = [...NUCLEO, ...ILHAS].map(([a, b]) => ({ a, b, p: 1 }));
  const model = relationGraphModel({ edgeRows: linhas, attrs: { source: 'a', target: 'b', edgeValue: 'p', directed: 'false' } });
  const { pos, W, H } = relationGraphLayout(model, {});
  const caixa = (ids) => {
    const ps = ids.map((id) => pos.get(id));
    return { x0: Math.min(...ps.map((p) => p.x)), x1: Math.max(...ps.map((p) => p.x)), y0: Math.min(...ps.map((p) => p.y)), y1: Math.max(...ps.map((p) => p.y)) };
  };
  const nucleo = [...new Set(NUCLEO.flat())];

  it('o núcleo ocupa a faixa principal, não um ponto', () => {
    const c = caixa(nucleo);
    expect(c.x1 - c.x0).toBeGreaterThan(0.4 * W);
    expect(c.y1 - c.y0).toBeGreaterThan(0.6 * H);
  });

  it('as ilhas ficam à direita do núcleo, sem invadir a faixa dele', () => {
    const xn = caixa(nucleo).x1;
    for (const id of ['UFPE', 'UFRPE', 'UPE', 'UFC', 'UECE', 'UFPA', 'UFRA', 'UFAM', 'UEA']) expect(pos.get(id).x).toBeGreaterThan(xn);
  });

  it('todo nó dentro da caixa, e o layout é determinístico', () => {
    for (const p of pos.values()) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(W);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(H);
    }
    expect([...relationGraphLayout(model, {}).pos]).toEqual([...pos]);
  });

  it('rede conexa: as posições de antes (um componente, caixa inteira)', () => {
    const conexa = relationGraphModel({ edgeRows: NUCLEO.map(([a, b]) => ({ a, b, p: 1 })), attrs: { source: 'a', target: 'b', edgeValue: 'p' } });
    const c = (() => {
      const ps = [...relationGraphLayout(conexa, {}).pos.values()];
      return [Math.min(...ps.map((p) => p.x)), Math.max(...ps.map((p) => p.x))];
    })();
    expect(c[0]).toBeCloseTo(0);
    expect(c[1]).toBeCloseTo(W);
  });
});
