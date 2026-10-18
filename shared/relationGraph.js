// Grafo de RELAÇÕES — o motor único dos grafos do console (<RelationGraph> e
// <CollaborationGraph>, que é um adaptador de props). Toda a lógica vive aqui,
// pura e sem DOM, para que editor, snapshot 📦, app ☁ e o porte Svelte do
// Evidence desenhem o MESMO grafo: os renderizadores só montam o ECharts e o
// painel a partir do que estas funções devolvem.
//
// Entrada: uma query de ARESTAS (`data`) e, opcional, uma de NÓS (`nodes`).
//   arestas: source · target · value (+ atributos de cada ponta, opcionais)
//   nós:     id · label · group · layer · value · detail
// Os nomes das colunas são atributos: source=, target=, edgeValue=, nodeId=,
// nodeLabel=, nodeGroup=, nodeLayer=, nodeValue=, nodeDetail= e, quando os
// atributos do nó vêm na própria linha da aresta (uma query só — é o que o
// estilo graph.network compila), sourceLabel=, sourceGroup=, sourceLayer=,
// sourceValue=, sourceDetail= e os equivalentes target*.
//
// Layouts (layout=): layers (colunas da esquerda para a direita — o padrão
// quando algum nó declara camada), force (rede — o padrão sem camada), circle,
// concentric, grid. TODOS determinísticos: o de força usa semente fixa e só
// aritmética IEEE (+ − × ÷ √), que dá o mesmo resultado em qualquer motor JS —
// o layout de força do ECharts/Cytoscape sorteia a posição inicial e muda o
// desenho a cada abertura e a cada ambiente.
import { formatNumber } from './format.js';

const col = (a, k, d) => (a && a[k] != null && String(a[k]) !== '' ? String(a[k]) : d);
// Ordem por code point: localeCompare depende do ICU de cada ambiente, e a
// ordem dos nós alimenta o layout — ela tem de ser a mesma no Node e no browser.
const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
// Coluna com alternativas ("source_id,inst_a"): a primeira presente na linha.
const pick = (row, spec) => {
  if (!spec) return undefined;
  for (const c of String(spec).split(',')) {
    const v = row[c.trim()];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};
const truthy = (v) => v === true || v === 'true';

export const LAYOUTS = ['layers', 'force', 'circle', 'concentric', 'grid'];

/**
 * Todos os atributos que o motor (e o painel) lê — fonte única para os portes
 * declararem as props uma a uma. No Svelte 4, ler `$$restProps` num `$:` faz o
 * bloco rodar em TODA atualização: o modelo e o layout seriam refeitos a cada
 * clique e a seleção voltaria ao foco (tests/evidencePorts.test.js pegou isso).
 */
export const RELATION_GRAPH_ATTRS = [
  'source', 'target', 'edgeValue', 'sourceFallback', 'unweighted', 'directed',
  'nodeId', 'nodeLabel', 'nodeGroup', 'nodeLayer', 'nodeValue', 'nodeDetail',
  'sourceLabel', 'sourceGroup', 'sourceLayer', 'sourceValue', 'sourceDetail',
  'targetLabel', 'targetGroup', 'targetLayer', 'targetValue', 'targetDetail',
  'layout', 'height', 'focus', 'fmt', 'linkBase', 'hint',
];

/** Linhas → modelo normalizado {nodes, edges, groups, directed, layered}. Determinístico. */
export function relationGraphModel({ nodeRows, edgeRows, attrs }) {
  const a = attrs || {};
  const c = {
    id: col(a, 'nodeId', 'id'),
    label: col(a, 'nodeLabel', 'label'),
    group: col(a, 'nodeGroup', 'group'),
    layer: col(a, 'nodeLayer', 'layer'),
    value: col(a, 'nodeValue', 'value'),
    detail: col(a, 'nodeDetail', 'detail'),
    source: col(a, 'source', 'source'),
    target: col(a, 'target', 'target'),
    edgeValue: col(a, 'edgeValue', 'value'),
  };
  const lado = (p) => ({
    label: col(a, p + 'Label', null),
    group: col(a, p + 'Group', null),
    layer: col(a, p + 'Layer', null),
    value: col(a, p + 'Value', null),
    detail: col(a, p + 'Detail', null),
  });
  const ladoS = lado('source');
  const ladoT = lado('target');
  const semPeso = truthy(a.unweighted);
  const fallbackSource = col(a, 'sourceFallback', '');

  const nodes = new Map();
  // Atributos chegam de mais de uma fonte (query de nós, pontas das arestas):
  // o primeiro valor não vazio vence — a query de nós é lida primeiro.
  const put = (id, info) => {
    if (!id) return;
    const n = nodes.get(id) || { id, label: null, group: '', layer: null, value: null, detail: '' };
    if (n.label === null && info.label != null && String(info.label) !== '') n.label = String(info.label);
    if (!n.group && info.group != null && String(info.group) !== '') n.group = String(info.group);
    if (n.layer === null && num(info.layer) !== null) n.layer = num(info.layer);
    if (n.value === null && num(info.value) !== null) n.value = num(info.value);
    if (!n.detail && info.detail != null && String(info.detail) !== '') n.detail = String(info.detail);
    nodes.set(id, n);
  };
  for (const r of nodeRows || []) {
    const id = String(r[c.id] ?? '').trim();
    put(id, { label: r[c.label], group: r[c.group], layer: r[c.layer], value: r[c.value], detail: r[c.detail] });
  }
  const pares = new Map();
  for (const r of edgeRows || []) {
    const s = String(pick(r, c.source) ?? fallbackSource).trim();
    const t = String(pick(r, c.target) ?? '').trim();
    if (!s || !t || s === t) continue;
    // Peso: coluna AUSENTE da linha (grafo sem peso) vale 1; coluna presente e
    // vazia ou ≤ 0 descarta a aresta — espessura zero não liga nada, e o nó que
    // só ela criaria ficaria solto no grafo.
    const bruto = r[c.edgeValue];
    const v = semPeso || bruto === undefined ? 1 : num(bruto);
    if (v === null || v <= 0) continue;
    const ponta = (ld) => ({ label: ld.label && r[ld.label], group: ld.group && r[ld.group], layer: ld.layer && r[ld.layer], value: ld.value && r[ld.value], detail: ld.detail && r[ld.detail] });
    put(s, ponta(ladoS));
    put(t, ponta(ladoT));
    // Compatibilidade com o CollaborationGraph: rótulo do destino na aresta.
    if (a.targetLabel && r[a.targetLabel] != null) put(t, { label: r[a.targetLabel] });
    const k = s + '\u0000' + t;
    pares.set(k, (pares.get(k) || 0) + v); // aresta repetida soma
  }
  const edges = [...pares.entries()]
    .map(([k, value]) => {
      const [source, target] = k.split('\u0000');
      return { source, target, value };
    })
    .sort((x, y) => cmp(x.source, y.source) || cmp(x.target, y.target));

  const layered = [...nodes.values()].some((n) => n.layer !== null);
  if (layered) {
    // nós sem camada: (camada da origem) + 1, propagando
    for (let pass = 0; pass < nodes.size; pass++) {
      let mudou = false;
      for (const e of edges) {
        const s = nodes.get(e.source);
        const t = nodes.get(e.target);
        if (t.layer === null && s.layer !== null) {
          t.layer = s.layer + 1;
          mudou = true;
        }
      }
      if (!mudou) break;
    }
  }
  const directed = a.directed === undefined ? true : truthy(a.directed);
  for (const n of nodes.values()) {
    if (n.layer === null) n.layer = 0;
    if (n.label === null) n.label = n.id;
    // Nó sem valor próprio: com direção, a maior soma entre o que entra e o que
    // sai (o nó de passagem não conta duas vezes); sem direção não há entrada
    // nem saída — o valor é a soma de todas as ligações dele.
    if (n.value === null) {
      const ent = edges.filter((e) => e.target === n.id).reduce((s, e) => s + e.value, 0);
      const sai = edges.filter((e) => e.source === n.id).reduce((s, e) => s + e.value, 0);
      n.value = directed ? Math.max(ent, sai) : ent + sai;
    }
  }
  const ordered = [...nodes.values()].sort((x, y) => x.layer - y.layer || y.value - x.value || cmp(x.id, y.id));
  // grupos na ordem em que aparecem da esquerda para a direita — a cor de um
  // grupo não muda quando outro grupo some por filtro.
  const groups = [];
  for (const n of ordered) if (n.group && !groups.includes(n.group)) groups.push(n.group);
  return { nodes: ordered, edges, groups, directed, layered };
}

/** Layout efetivo: o pedido, se conhecido; senão camadas quando há camada, força quando não. */
export function layoutOf(model, attrs) {
  const pedido = String((attrs && attrs.layout) || '').toLowerCase();
  if (pedido === 'force-directed') return 'force';
  if (LAYOUTS.includes(pedido)) return pedido;
  return model.layered ? 'layers' : 'force';
}

// Gerador congruencial com semente fixa: Math.imul é exato, então a sequência
// é a mesma em qualquer motor JS (Math.random não é reproduzível).
function lcg(semente) {
  let s = semente >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Fruchterman–Reingold com resfriamento linear e gravidade fraca (componentes
// desconexos não fogem). O(n² · iterações): ~200 nós em poucas dezenas de ms.
function forceLayout(model, W, H) {
  const ns = model.nodes;
  const n = ns.length;
  const pos = new Map();
  if (n === 1) {
    pos.set(ns[0].id, { x: W / 2, y: H / 2 });
    return pos;
  }
  const idx = new Map(ns.map((nd, i) => [nd.id, i]));
  const rnd = lcg(0x9e3779b9);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = W * (0.1 + 0.8 * rnd());
    y[i] = H * (0.1 + 0.8 * rnd());
  }
  const k = 0.9 * Math.sqrt((W * H) / n);
  const maxE = Math.max(1e-9, ...model.edges.map((e) => e.value));
  const E = model.edges.map((e) => [idx.get(e.source), idx.get(e.target), 0.4 + 0.6 * Math.sqrt(e.value / maxE)]);
  const iters = 300;
  let temp = Math.max(W, H) / 8;
  const cool = temp / (iters + 1);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  for (let it = 0; it < iters; it++) {
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let ex = x[i] - x[j];
        let ey = y[i] - y[j];
        let d2 = ex * ex + ey * ey;
        if (d2 < 1e-6) {
          ex = 0.01 * (i - j);
          ey = 0.01;
          d2 = ex * ex + ey * ey;
        }
        const f = (k * k) / d2; // repulsão k²/d, já dividida por d para multiplicar o vetor
        dx[i] += ex * f;
        dy[i] += ey * f;
        dx[j] -= ex * f;
        dy[j] -= ey * f;
      }
    for (const [i, j, w] of E) {
      const ex = x[i] - x[j];
      const ey = y[i] - y[j];
      const d = Math.sqrt(ex * ex + ey * ey) || 0.01;
      const f = (d / k) * w; // atração d²/k, já dividida por d
      dx[i] -= ex * f;
      dy[i] -= ey * f;
      dx[j] += ex * f;
      dy[j] += ey * f;
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= (x[i] - W / 2) * 0.05;
      dy[i] -= (y[i] - H / 2) * 0.05;
      const dl = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]);
      if (dl > 0) {
        const m = Math.min(dl, temp) / dl;
        x[i] += dx[i] * m;
        y[i] += dy[i] * m;
      }
    }
    temp -= cool;
  }
  // normaliza para a caixa: o desenho ocupa a área toda, qualquer que seja a deriva
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, x[i]);
    x1 = Math.max(x1, x[i]);
    y0 = Math.min(y0, y[i]);
    y1 = Math.max(y1, y[i]);
  }
  const sx = x1 - x0 || 1;
  const sy = y1 - y0 || 1;
  for (let i = 0; i < n; i++) pos.set(ns[i].id, { x: ((x[i] - x0) / sx) * W, y: ((y[i] - y0) / sy) * H });
  return pos;
}

/** Componentes conexos, do maior para o menor (empate: ordem dos nós do modelo). */
export function componentsOf(model) {
  const adj = new Map(model.nodes.map((nd) => [nd.id, []]));
  for (const e of model.edges) {
    if (adj.has(e.source) && adj.has(e.target)) {
      adj.get(e.source).push(e.target);
      adj.get(e.target).push(e.source);
    }
  }
  const seen = new Set();
  const comps = [];
  for (const nd of model.nodes) {
    if (seen.has(nd.id)) continue;
    const c = [];
    const pilha = [nd.id];
    seen.add(nd.id);
    while (pilha.length) {
      const u = pilha.pop();
      c.push(u);
      for (const v of adj.get(u))
        if (!seen.has(v)) {
          seen.add(v);
          pilha.push(v);
        }
    }
    comps.push(c);
  }
  return comps.sort((p, q) => q.length - p.length); // sort estável: empate mantém a ordem
}

// Grafo DESCONEXO (ilhas regionais, pares soltos): no Fruchterman–Reingold a
// repulsão empurra as ilhas para longe, a gravidade não as segura e a
// normalização final espreme o componente principal num ponto — na rede das
// sedes do capes-bi o núcleo SP/RJ/MG virou um bolo de rótulos sobrepostos.
// Aqui cada componente tem o próprio layout: o maior numa faixa à esquerda
// (60%–85% da largura, pela fração de nós), as ilhas em grade na coluna da
// direita, do maior para o menor. Grafo CONEXO: um componente só, caixa
// inteira — as mesmas posições de antes.
function forceLayoutPacked(model, W, H) {
  const comps = componentsOf(model);
  if (comps.length <= 1) return forceLayout(model, W, H);
  const sub = (ids) => {
    const s = new Set(ids);
    return { ...model, nodes: model.nodes.filter((nd) => s.has(nd.id)), edges: model.edges.filter((e) => s.has(e.source) && s.has(e.target)) };
  };
  const pos = new Map();
  const PAD = 24;
  const encaixa = (ids, x0, y0, w, h) => {
    const p = forceLayout(sub(ids), Math.max(1, w - 2 * PAD), Math.max(1, h - 2 * PAD));
    for (const [id, c] of p) pos.set(id, { x: x0 + PAD + c.x, y: y0 + PAD + c.y });
  };
  const [principal, ...ilhas] = comps;
  const Wp = W * Math.min(0.85, Math.max(0.6, principal.length / model.nodes.length));
  encaixa(principal, 0, 0, Wp, H);
  const cols = ilhas.length > 4 ? 2 : 1;
  const linhas = Math.ceil(ilhas.length / cols);
  const cw = (W - Wp) / cols;
  const ch = H / linhas;
  ilhas.forEach((ids, i) => encaixa(ids, Wp + (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch));
  return pos;
}

/**
 * Posições {id → {x, y}} numa caixa virtual W×H (o ECharts encaixa na área
 * real). Calcule UMA vez por modelo: a seleção não move ninguém.
 */
export function relationGraphLayout(model, attrs) {
  const a = attrs || {};
  const W = 1000;
  const H = Number(a.height) || 480;
  const layout = layoutOf(model, a);
  const ns = model.nodes;
  const pos = new Map();
  if (!ns.length) return { layout, pos, W, H };
  if (layout === 'force') return { layout, pos: forceLayoutPacked(model, W, H), W, H };
  if (layout === 'layers') {
    const layers = [...new Set(ns.map((n) => n.layer))].sort((p, q) => p - q);
    layers.forEach((l, li) => {
      const coluna = ns.filter((n) => n.layer === l); // já em ordem de valor: o maior no alto
      const x = layers.length === 1 ? W / 2 : 70 + (li * (W - 140)) / (layers.length - 1);
      coluna.forEach((n, i) => pos.set(n.id, { x, y: ((i + 1) * H) / (coluna.length + 1) }));
    });
    return { layout, pos, W, H };
  }
  if (layout === 'grid') {
    const cols = Math.ceil(Math.sqrt(ns.length));
    const rows = Math.ceil(ns.length / cols);
    ns.forEach((n, i) => pos.set(n.id, { x: ((i % cols) + 0.5) * (W / cols), y: (Math.floor(i / cols) + 0.5) * (H / rows) }));
    return { layout, pos, W, H };
  }
  const raio = Math.min(W, H) / 2 - 20;
  const anel = (lista, r) =>
    lista.forEach((n, i) => {
      const ang = (2 * Math.PI * i) / lista.length - Math.PI / 2;
      pos.set(n.id, { x: W / 2 + r * Math.cos(ang), y: H / 2 + r * Math.sin(ang) });
    });
  if (layout === 'circle') {
    anel(ns, raio);
    return { layout, pos, W, H };
  }
  // concentric: o foco (ou o maior nó) no centro, vizinhos no 1º anel, o resto no 2º
  const centro = initialSelection(model, a) || [...ns].sort((p, q) => q.value - p.value || cmp(p.id, q.id))[0].id;
  const viz = neighborsOf(model, centro);
  pos.set(centro, { x: W / 2, y: H / 2 });
  anel(ns.filter((n) => n.id !== centro && viz.has(n.id)), raio * 0.5);
  anel(ns.filter((n) => !viz.has(n.id)), raio);
  return { layout, pos, W, H };
}

/** Vizinhos (e o próprio) de um nó; null = nada selecionado. */
export function neighborsOf(model, selected) {
  if (!selected || !model.nodes.some((n) => n.id === selected)) return null;
  const s = new Set([selected]);
  for (const e of model.edges) {
    if (e.source === selected) s.add(e.target);
    if (e.target === selected) s.add(e.source);
  }
  return s;
}

/**
 * Opção ECharts. `selected` isola: nós e arestas fora da vizinhança esmaecem.
 * `layout` é o resultado de relationGraphLayout (calculado uma vez); sem ele,
 * é calculado aqui. `size` = {width, height} REAIS do gráfico em pixels — os
 * renderizadores passam o do contêiner (e redesenham ao redimensionar); sem
 * ele, vale a caixa virtual (1000 × altura).
 */
export function buildRelationGraphOption({ model, selected, palette, dark, attrs, layout, size }) {
  const a = attrs || {};
  const L = layout || relationGraphLayout(model, a);
  const W = size && size.width > 0 ? size.width : 1000;
  const H = size && size.height > 0 ? size.height : Number(a.height) || 480;
  const pal = palette && palette.length ? palette : ['#1351b4', '#0c326f', '#c69b45', '#b94a48', '#168821'];
  const fmtV = (v) => formatNumber(v, a.fmt || 'num0');
  const txt = dark ? '#e5e7eb' : '#1d1d20';
  const n = model.nodes.length;
  const maxV = Math.max(1e-9, ...model.nodes.map((nd) => nd.value || 0));
  const maxE = Math.max(1e-9, ...model.edges.map((e) => e.value));
  const viz = neighborsOf(model, selected);
  const colorOf = (g) => pal[Math.max(0, model.groups.indexOf(g)) % pal.length];
  const camadas = L.layout === 'layers';
  const ultimaCamada = Math.max(...model.nodes.map((nd) => nd.layer));
  // Teto do símbolo: em camadas, pelo espaçamento da camada MAIS CHEIA (nove
  // fornecedores numa coluna não cabem com o diâmetro de quem está sozinho);
  // nos demais, pela densidade do grafo. A escala é uma só para todos os nós.
  let teto;
  if (camadas) {
    const porCamada = {};
    for (const nd of model.nodes) porCamada[nd.layer] = (porCamada[nd.layer] || 0) + 1;
    const maisCheia = Math.max(1, ...Object.values(porCamada));
    const util = H - 20 - (model.groups.length ? 40 : 20);
    teto = Math.max(18, Math.min(64, (0.85 * util) / (maisCheia + 1)));
  } else teto = Math.max(14, Math.min(56, 360 / Math.sqrt(Math.max(1, n))));
  const sizeOf = (v) => 10 + (teto - 10) * Math.sqrt(Math.max(0, v) / maxV);
  // Grafo grande: rótulo só nos 25 maiores e na vizinhança selecionada — 200
  // rótulos sobrepostos não são lidos por ninguém.
  const comRotulo = new Set(n <= 40 ? model.nodes.map((nd) => nd.id) : [...model.nodes].sort((p, q) => q.value - p.value || cmp(p.id, q.id)).slice(0, 25).map((nd) => nd.id));
  if (viz) for (const id of viz) comRotulo.add(id);

  // Posições em PIXELS do gráfico, e a área da série igual à caixa dos centros
  // dos nós: a transformação do ECharts fica 1:1. Sem isso ele encaixa a caixa
  // das posições na área escalando x e y SEPARADAMENTE, e o nó vira elipse (era
  // 1 × 3,56 numa coluna de 447 px). Eixo degenerado (todos os nós na mesma
  // linha): o ECharts expande a caixa em ±1 px, então a área também tem 2 px.
  const m = camadas
    ? { left: 20, right: 160, top: 20, bottom: model.groups.length ? 40 : 20 }
    : { left: 40, right: 40, top: 24, bottom: model.groups.length ? 48 : 28 };
  const folga = teto / 2 + 4; // o maior nó não pode ser cortado na borda
  const ax = m.left + folga;
  const bx = Math.max(ax + 1, W - m.right - folga);
  const ay = m.top + folga;
  const by = Math.max(ay + 1, H - m.bottom - folga);
  const pts = [...L.pos.values()];
  const x0 = Math.min(...pts.map((q) => q.x));
  const x1 = Math.max(...pts.map((q) => q.x));
  const y0 = Math.min(...pts.map((q) => q.y));
  const y1 = Math.max(...pts.map((q) => q.y));
  const px = (x) => (x1 > x0 ? ax + ((x - x0) / (x1 - x0)) * (bx - ax) : (ax + bx) / 2);
  const py = (y) => (y1 > y0 ? ay + ((y - y0) / (y1 - y0)) * (by - ay) : (ay + by) / 2);
  const caixa = {
    left: x1 > x0 ? ax : (ax + bx) / 2 - 1,
    right: W - (x1 > x0 ? bx : (ax + bx) / 2 + 1),
    top: y1 > y0 ? ay : (ay + by) / 2 - 1,
    bottom: H - (y1 > y0 ? by : (ay + by) / 2 + 1),
  };

  const nodeData = model.nodes.map((nd) => {
    const fora = viz && !viz.has(nd.id);
    const p = L.pos.get(nd.id);
    return {
      id: nd.id,
      name: nd.id,
      value: nd.value,
      x: px(p.x),
      y: py(p.y),
      symbolSize: sizeOf(nd.value),
      category: nd.group ? model.groups.indexOf(nd.group) : undefined,
      itemStyle: {
        color: colorOf(nd.group),
        opacity: fora ? 0.15 : 1,
        borderColor: nd.id === selected ? (dark ? '#ffffff' : '#1d1d20') : 'transparent',
        borderWidth: nd.id === selected ? 3 : 0,
      },
      label: {
        show: comRotulo.has(nd.id),
        position: camadas ? 'right' : 'bottom',
        color: txt,
        opacity: fora ? 0.3 : 1,
        fontSize: 11,
        // Nome inteiro fica no painel e no tooltip; no grafo, o rótulo não pode
        // invadir a coluna seguinte ("SPRINGER NATURE CUSTOMER SERVICE CENTER,
        // LLC" tem ~280 px; o espaço entre colunas, ~150 px).
        width: camadas ? (nd.layer === ultimaCamada ? 150 : 110) : 110,
        overflow: 'truncate',
        ellipsis: '…',
        formatter: () => (camadas ? `${nd.label}\n{v|${fmtV(nd.value)}}` : nd.label),
        rich: { v: { color: dark ? '#9aa4b2' : '#5b6170', fontSize: 10 } },
      },
      _label: nd.label,
    };
  });
  const corSel = colorOf((model.nodes.find((nd) => nd.id === selected) || {}).group);
  const edgeData = model.edges.map((e) => {
    const toca = !viz || e.source === selected || e.target === selected;
    return {
      source: e.source,
      target: e.target,
      value: e.value,
      lineStyle: {
        width: 1 + 9 * Math.sqrt(e.value / maxE),
        opacity: viz ? (toca ? 0.85 : 0.05) : camadas ? 0.4 : 0.3,
        color: toca && viz ? corSel : dark ? '#4b5563' : '#94a3b8',
        curveness: camadas ? 0.12 : 0.05,
      },
    };
  });
  const rotulo = (id) => (model.nodes.find((nd) => nd.id === id) || { label: id }).label;
  const seta = model.directed ? '→' : '—';
  return {
    backgroundColor: 'transparent',
    color: pal,
    // Sem animação: cada clique refaz a opção, e a de entrada (nós crescendo do
    // zero) recomeçaria a cada seleção — o grafo piscaria.
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p) =>
        p.dataType === 'edge'
          ? `${rotulo(p.data.source)} ${seta} ${rotulo(p.data.target)}: ${fmtV(p.data.value)}`
          : `${p.data._label}: ${fmtV(p.data.value)}`,
    },
    legend: model.groups.length ? [{ data: model.groups, bottom: 0, textStyle: { color: txt }, selectedMode: false }] : undefined,
    series: [
      {
        type: 'graph',
        layout: 'none',
        roam: false,
        // Tamanho do símbolo em PIXELS: sem isto o ECharts amplia o nó junto com
        // o encaixe das coordenadas na caixa (×1,8 medido) e a camada cheia se
        // sobrepõe.
        nodeScaleRatio: 0,
        // sem `focus` nativo: o isolamento é por CLIQUE (estado `selected`),
        // igual nos ambientes — hover só mostra o tooltip.
        emphasis: { disabled: true },
        edgeSymbol: model.directed ? ['none', 'arrow'] : ['none', 'none'],
        edgeSymbolSize: 7,
        categories: model.groups.map((g) => ({ name: g, itemStyle: { color: colorOf(g) } })),
        ...caixa, // = caixa dos centros dos nós: escala 1:1 (ver acima)
        data: nodeData,
        links: edgeData,
      },
    ],
  };
}

/**
 * Conteúdo do painel lateral do nó selecionado — os renderizadores só o
 * desenham. Relações ordenadas por valor, com o sentido (entra / sai / liga,
 * no grafo sem direção). `link` só existe quando a página declarou linkBase.
 */
export function relationInspector(model, selected, attrs) {
  const a = attrs || {};
  const n = model.nodes.find((x) => x.id === selected);
  if (!n) return null;
  const fmtV = (v) => formatNumber(v, a.fmt || 'num0');
  const lab = (id) => (model.nodes.find((x) => x.id === id) || { label: id }).label;
  const relations = model.edges
    .filter((e) => e.source === selected || e.target === selected)
    .map((e) => {
      const sai = e.source === selected;
      const outro = sai ? e.target : e.source;
      return { id: outro, label: lab(outro), dir: model.directed ? (sai ? 'out' : 'in') : 'both', value: e.value, valueText: fmtV(e.value) };
    })
    .sort((x, y) => y.value - x.value || cmp(x.label, y.label));
  const out = { id: n.id, label: n.label, group: n.group, value: n.value, valueText: fmtV(n.value), detail: n.detail, relations };
  if (a.linkBase) out.link = String(a.linkBase) + encodeURIComponent(n.id) + '/';
  return out;
}

/** Seta do sentido da relação no painel. */
export const relationArrow = (dir) => (dir === 'in' ? '← ' : dir === 'out' ? '→ ' : '— ');

/** Nó inicial: `focus=` se existir; senão nenhum (grafo inteiro visível). */
export function initialSelection(model, attrs) {
  const f = attrs && attrs.focus != null ? String(attrs.focus) : '';
  return f && model.nodes.some((n) => n.id === f) ? f : null;
}

/**
 * <CollaborationGraph> → atributos do <RelationGraph>. O contrato antigo
 * (nodes/edges, nodeId, nodeLabel, nodeWeight, nodeColorBy, edgeWeight,
 * focusNodeId, layout, linkBase) segue valendo; as arestas aceitam
 * source_id/target_id ou inst_a/inst_b, e a rede de ego sem origem usa o foco.
 * Rede de colaboração não tem direção: sem seta.
 */
export function collabAttrs(p) {
  const x = p || {};
  const out = {
    data: x.edges || 'edges',
    nodes: x.nodes || 'nodes',
    nodeId: x.nodeId || 'institution_id',
    nodeLabel: x.nodeLabel || 'institution_name',
    source: 'source_id,inst_a',
    target: 'target_id,inst_b',
    targetLabel: 'target_name',
    directed: 'false',
    layout: x.layout || 'force',
    height: x.height || 460,
  };
  if (x.nodeColorBy) out.nodeGroup = x.nodeColorBy;
  if (x.nodeWeight) out.nodeValue = x.nodeWeight;
  if (x.edgeWeight) out.edgeValue = x.edgeWeight;
  else out.unweighted = 'true';
  if (x.focusNodeId != null && x.focusNodeId !== '') {
    out.focus = x.focusNodeId;
    out.sourceFallback = x.focusNodeId;
  }
  // O CollaborationGraph antigo navegava para /instituicao/<id>/ sem que a
  // página pedisse — rota que só existe num projeto. Agora o link só aparece
  // (no painel) quando a página declara linkBase.
  if (x.linkBase) out.linkBase = x.linkBase;
  for (const k of ['fmt', 'hint']) if (x[k] != null) out[k] = x[k];
  return out;
}
