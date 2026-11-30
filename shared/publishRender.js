// Runtime ÚNICO de render dos apps publicados (snapshot 📦 e Universal SQL ☁).
// Antes existiam dois renderComponent duplicados como strings de template em
// server/publish.js — e o do snapshot ficou para trás (sem Details/Grid/Column/
// AreaMap/busca/CSV). Este módulo entra no bundle StudioRuntime e é usado pelos
// DOIS bootstraps; o editor React continua com seus próprios componentes.
//
// createPublishRenderer(ctx) — ctx fornecido pelo bootstrap da página:
//   echarts, md                photo globals da página (echarts + markdown-it)
//   theme, decimalSeparator    do payload
//   maps                       { nome: geojson } embutidos
//   paramPages                 { dir: paramName } (links /dir/valor/)
//   hrefMode                   'app' (../x-app/app.html) | 'snapshot' (./x.html)
//   pagePackages               { rota: pacote } (shared/pageRoutes.js) — nome de cada página publicada
//   dataFor(name)              rows da query (ou { __error })
//   renderInline(text)         interpolação {expr} com o estado atual
//   getInput(name)             valor atual de um input
//   setInput(name, value)      async: re-executa/re-renderiza (papel do bootstrap)
import { formatNumber, cmpCell } from './format.js';
import { alturaDosNomesDeEixo, buildChartOption, buildRangeOption, buildDumbbellOption, dumbbellHeight, buildDensityOption, densityHeight, buildTreemapOption, buildSankeyOption, buildHeatmapOption, heatmapHeight } from './chartOption.js';
import { buildMapOption, buildAreaMapOption, buildPointMapOption } from './mapOption.js';
import { chartPaletteOf, sequentialPaletteOf } from './designTokens.js';
import {
  relationGraphModel,
  relationGraphLayout,
  buildRelationGraphOption,
  relationInspector,
  relationArrow,
  initialSelection,
  collabAttrs,
} from './relationGraph.js';
import { repeatPlan, PANEL_HEIGHT } from './smallMultiples.js';

/**
 * Link interno ('/', '/listagem/', '/ies/USP/') → irmão publicado, ou null
 * quando o artefato não tem destino (o chamador desliga o link em vez de
 * apontar para 404).
 *   ctx.hrefMode     'app' (../x-app/app.html) | 'snapshot' (./x.html)
 *   ctx.pagePackages { rota: pacote } das páginas comuns (shared/pageRoutes.js)
 *   ctx.paramPages   { pasta: param } das parametrizadas — o 📦 não as tem
 */
export function resolveInternalHref(h, ctx = {}) {
  if (!h || h[0] !== '/' || h.slice(0, 2) === '//') return null;
  const clean = h.replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
  const m = h.match(/[?#].*$/);
  const suffix = m ? m[0] : '';
  const snapshot = ctx.hrefMode === 'snapshot';
  const page = (p) => (snapshot ? './' + p + '.html' : '../' + p + '-app/app.html');
  // Tabela rota → pacote do publish: '/comparativo/' → comparativo, '/a/b/' →
  // a-b, '/prof/' → prof-index quando existe [prof].md na pasta.
  const tabela = ctx.pagePackages;
  if (tabela && Object.prototype.hasOwnProperty.call(tabela, clean)) return page(tabela[clean]) + suffix;
  const params = ctx.paramPages || {};
  // Pasta PARAMETRIZADA sem valor ('/instituicao/'): o ☁ abre no valor padrão;
  // o 📦 não tem a página — sem destino, em vez de './instituicao.html' em 404.
  if (clean && params[clean]) return snapshot ? null : '../' + clean.split('/').pop() + '-app/app.html' + suffix;
  if (!clean) return page('index') + suffix;
  const segs = clean.split('/');
  if (segs.length === 1) return page(segs[0]) + suffix;
  const dir = segs.slice(0, -1).join('/');
  const value = segs[segs.length - 1];
  const pname = params[dir];
  if (pname && !snapshot) {
    return '../' + dir.split('/').pop() + '-app/app.html?' + pname + '=' + encodeURIComponent(decodeURIComponent(value));
  }
  return null; // sem mapeamento: o chamador desliga o link
}

export function createPublishRenderer(ctx) {
  const charts = [];
  const settingsLike = { organization: { decimalSeparator: ctx.decimalSeparator || ',' } };
  const dark = ctx.theme && ctx.theme.mode === 'dark';
  // Seletor por MODO (shared/designTokens.js): no escuro usa chartPaletteDark
  // quando o tema declara uma. Ler ctx.theme.chartPalette cru fazia o publicado
  // divergir do editor exatamente no ponto que este módulo existe para unificar.
  const palette = chartPaletteOf(ctx.theme);
  // Mesmo seletor por modo, para o degradê do coroplético: o publicado usa o
  // degradê do tema sem que a página precise repetir colorPalette.
  const ramp = sequentialPaletteOf(ctx.theme);
  let mapsRegistered = false;

  const fmt = (v, f) => formatNumber(v, f, settingsLike);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };

  /** <img src alt width height> — atributos de tamanho só quando declarados. */
  const imgEl = (a) => {
    const e = document.createElement('img');
    e.src = a.src || '';
    e.alt = a.alt || '';
    if (a.width) e.setAttribute('width', a.width);
    if (a.height) e.setAttribute('height', a.height);
    e.style.maxWidth = '100%';
    return e;
  };
  const htmlesc = (s) =>
    String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

  function ensureMaps() {
    if (mapsRegistered || !ctx.maps) return;
    for (const k of Object.keys(ctx.maps)) {
      try {
        ctx.echarts.registerMap(k, ctx.maps[k]);
      } catch {
        /* já registrado */
      }
    }
    mapsRegistered = true;
  }

  const appHref = (h) => resolveInternalHref(h, ctx);

  function rewriteLinks(scope) {
    scope.querySelectorAll('a').forEach((an) => {
      const h = an.getAttribute('href') || '';
      const nh = appHref(h);
      if (nh) an.setAttribute('href', nh);
      else if (h[0] === '/' && h.slice(0, 2) !== '//') {
        // rota interna SEM alvo neste artefato (📦 → página parametrizada):
        // vira texto com dica — nunca um link para 404.
        const span = an.ownerDocument.createElement('span');
        span.textContent = an.textContent;
        span.title = 'disponível no app ☁ (página parametrizada)';
        span.className = 'link-off';
        an.replaceWith(span);
      }
    });
  }

  function chart(app, height) {
    const div = el('div', 'chart');
    if (height) div.style.height = height + 'px';
    app.appendChild(div);
    const c = ctx.echarts.init(div, dark ? 'dark' : null, { renderer: 'canvas' });
    charts.push(c);
    return c;
  }

  function renderItems(container, items) {
    (items || []).forEach((it) => {
      if (it.type === 'md') {
        const mdiv = el('div', 'md', ctx.md.render(ctx.renderInline(it.text)));
        rewriteLinks(mdiv);
        container.appendChild(mdiv);
        return;
      }
      if (it.type === 'dropdown') {
        const rows = ctx.dataFor(it.dataQuery) || [];
        if (rows.__error) {
          container.appendChild(el('div', 'err', htmlesc(rows.__error)));
          return;
        }
        const opts = (it.staticOptions || []).concat(rows.map((r) => ({ value: r[it.value], label: r[it.label] })));
        const wrap = el('div', 'dropdown');
        if (it.title) wrap.appendChild(el('label', null, htmlesc(it.title) + ': '));
        const sel = document.createElement('select');
        opts.forEach((o) => {
          const op = document.createElement('option');
          op.value = o.value;
          op.textContent = o.label;
          sel.appendChild(op);
        });
        const cur = ctx.getInput(it.name);
        if (it.multiple) {
          // Seleção múltipla grava ARRAY, como o editor (Dropdown.tsx): é o que
          // faz applyTemplates gerar a lista quotada do IN (${inputs.x}).
          sel.multiple = true;
          sel.size = Math.min(6, opts.length);
          const marcados = new Set((Array.isArray(cur) ? cur : cur != null ? [cur] : []).map(String));
          for (const op of sel.options) op.selected = marcados.has(op.value);
          if (ctx.staticInputs) {
            // 📦: subconjuntos não se pré-computam — congela na seleção inicial.
            sel.disabled = true;
            sel.title = 'Snapshot 📦 congela esta seleção no valor padrão — use o ☁ Publish app para interação';
          }
          sel.onchange = () => ctx.setInput(it.name, Array.from(sel.selectedOptions).map((o) => o.value));
        } else {
          sel.value = cur != null ? cur : opts[0] && opts[0].value;
          sel.onchange = () => ctx.setInput(it.name, sel.value);
        }
        wrap.appendChild(sel);
        container.appendChild(wrap);
        return;
      }
      if (it.type === 'component') renderComponent(container, it.name, it.attrs, it.children);
    });
  }

  function renderComponent(app, name, a, children) {
    const rows = ctx.dataFor(a.data) || [];
    if (rows && rows.__error) {
      app.appendChild(el('div', 'err', htmlesc(rows.__error)));
      return;
    }

    // Nested (F3 §5): query ÚNICA particionada; o container agrupa por chave-pai
    // e injeta cada partição no bloco-filho — partição no CLIENTE, sem N+1.
    if (name === 'Repeat') {
      // Partição, escala comum e aviso de corte vêm de repeatPlan
      // (shared/smallMultiples.js) — a mesma conta do editor e do porte Svelte.
      const plano = repeatPlan(rows, a);
      const wrap = el('div', plano.painel ? 'repeat repeat-grid' : 'repeat');
      app.appendChild(wrap); // no DOM antes dos filhos — echarts precisa medir
      if (plano.aviso) wrap.appendChild(el('div', 'err', htmlesc(plano.aviso)));
      plano.grupos.forEach((g) => {
        const box = el('div', 'repeat-group');
        wrap.appendChild(box);
        box.appendChild(el('div', 'repeat-title', htmlesc(g.key)));
        if (plano.childStyle === 'tabular') {
          let html = '<thead><tr>' + g.cols.map((c) => '<th>' + htmlesc(c) + '</th>').join('') + '</tr></thead><tbody>';
          g.rows.forEach((r) => {
            html += '<tr>' + g.cols.map((c) => '<td>' + htmlesc(r[c] == null ? '' : r[c]) + '</td>').join('') + '</tr>';
          });
          box.appendChild(el('table', 'grid', html + '</tbody>'));
        } else {
          chart(box, PANEL_HEIGHT).setOption(
            buildChartOption({
              kind: plano.kind,
              rows: g.rows,
              attrs: { x: a.x, y: a.y, yFmt: a.yFmt, refLine: a.refLine },
              palette,
              dark: ctx.theme && ctx.theme.mode === 'dark',
              yDomain: plano.domain,
            }),
            true
          );
        }
      });
      return;
    }

    // Inputs livres (TextInput/Slider/DateRange). No snapshot (ctx.staticInputs)
    // ficam travados no default — combos são pré-computados só para Dropdowns.
    if (name === 'TextInput' || name === 'Slider' || name === 'DateRange') {
      const wrap = el('div', 'dropdown');
      wrap.appendChild(el('label', null, htmlesc(a.title || a.name || '') + ': '));
      const frozen = !!ctx.staticInputs;
      const hint = 'Snapshot 📦 congela este input no valor padrão — use o ☁ Publish app para interação';
      if (name === 'TextInput') {
        const inp = document.createElement('input');
        inp.type = 'text';
        const cur = ctx.getInput(a.name);
        inp.value = cur != null ? String(cur) : String(a.defaultValue != null ? a.defaultValue : '');
        inp.onchange = () => ctx.setInput(a.name, inp.value);
        if (frozen) {
          inp.disabled = true;
          inp.title = hint;
        }
        wrap.appendChild(inp);
      } else if (name === 'Slider') {
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = String(a.min != null ? a.min : 0);
        inp.max = String(a.max != null ? a.max : 100);
        inp.step = String(a.step != null ? a.step : 1);
        const cur = ctx.getInput(a.name);
        inp.value = String(cur != null ? cur : a.defaultValue != null ? a.defaultValue : inp.min);
        const val = el('span', 'muted', htmlesc(inp.value));
        inp.oninput = () => (val.textContent = inp.value);
        inp.onchange = () => ctx.setInput(a.name, Number(inp.value));
        if (frozen) {
          inp.disabled = true;
          inp.title = hint;
        }
        wrap.appendChild(inp);
        wrap.appendChild(val);
      } else {
        const cur = ctx.getInput(a.name) || {};
        const mk = (key, fallback) => {
          const inp = document.createElement('input');
          inp.type = 'date';
          inp.value = cur[key] != null ? cur[key] : a[key] != null ? a[key] : fallback;
          inp.onchange = () => {
            const now = ctx.getInput(a.name) || {};
            ctx.setInput(a.name, { start: key === 'start' ? inp.value : now.start, end: key === 'end' ? inp.value : now.end });
          };
          if (frozen) {
            inp.disabled = true;
            inp.title = hint;
          }
          return inp;
        };
        wrap.appendChild(mk('start', '1900-01-01'));
        wrap.appendChild(el('span', null, ' — '));
        wrap.appendChild(mk('end', '2100-12-31'));
      }
      app.appendChild(wrap);
      return;
    }

    // Containers (filhos renderizados recursivamente)
    if (name === 'div' || name === 'Note' || name === 'Card' || name === 'Tab' || name === 'Tabs' || name === 'CardBody') {
      const box = el('div', name === 'Note' ? 'note' : name === 'Card' ? 'card' : 'ev-div');
      renderItems(box, children || []);
      app.appendChild(box);
      return;
    }
    if (name === 'Grid') {
      const g = el('div', 'ev-grid');
      g.style.display = 'grid';
      g.style.gap = (Number(a.gap) || 4) * 4 + 'px';
      g.style.gridTemplateColumns = 'repeat(' + (Number(a.cols) || 2) + ', 1fr)';
      renderItems(g, children || []);
      app.appendChild(g);
      return;
    }
    if (name === 'Details') {
      const d = el('details', 'ev-details');
      d.appendChild(el('summary', null, htmlesc(a.title || 'Detalhes')));
      const body = el('div', 'ev-details-body');
      renderItems(body, children || []);
      d.appendChild(body);
      app.appendChild(d);
      return;
    }
    if (name === 'CardTitle') {
      const t = el('div', 'card-title');
      renderItems(t, children || []);
      app.appendChild(t);
      return;
    }
    if (name === 'Value') {
      const col = a.column || (rows[0] ? Object.keys(rows[0])[0] : '');
      const vv = rows[0] ? rows[0][col] : undefined;
      app.appendChild(el('span', 'ev-value', typeof vv === 'number' ? fmt(vv, a.fmt) : htmlesc(vv == null ? '—' : vv)));
      return;
    }
    if (name === 'LinkButton') {
      // F5.1 (M34): rota interna passa por appHref (antes: _blank incondicional
      // para o href cru — 404 garantido nos publishes).
      const url = a.url || '#';
      const rh = appHref(url);
      // Rota interna sem destino NESTE artefato (📦 → parametrizada): botão
      // desligado, como os links do texto — nunca um href para 404.
      const semDestino = !rh && url[0] === '/' && url.slice(0, 2) !== '//';
      const lb = el(semDestino ? 'span' : 'a', semDestino ? 'linkbtn link-off' : 'linkbtn');
      if (semDestino) lb.title = 'disponível no app ☁ (página parametrizada)';
      else lb.href = rh || url;
      if (/^https?:\/\//i.test(url)) {
        lb.target = '_blank';
        lb.rel = 'noreferrer';
      }
      const txt = (children || [])
        .filter((c) => c.type === 'md')
        .map((c) => c.text.trim())
        .join(' ');
      lb.textContent = ctx.renderInline(txt || a.url || '');
      app.appendChild(lb);
      return;
    }

    if (name === 'BigValue') {
      const v = rows[0] ? rows[0][a.value] : undefined;
      const box = el('div', 'bigvalue');
      box.appendChild(el('div', 'bv-title', htmlesc(a.title || a.value)));
      box.appendChild(el('div', 'bv-value', fmt(v, a.fmt)));
      app.appendChild(box);
      return;
    }

    if (name === 'DataTable') {
      renderDataTable(app, a, rows, children);
      return;
    }

    if (name === 'Heatmap') {
      chart(app, heatmapHeight(rows, a)).setOption(buildHeatmapOption({ rows, attrs: a, palette, dark }), true);
      return;
    }
    if (name === 'Treemap' || name === 'SankeyDiagram') {
      const build = name === 'Treemap' ? buildTreemapOption : buildSankeyOption;
      chart(app, a.height ? Number(a.height) : 420).setOption(build({ rows, attrs: a, palette, dark }), true);
      return;
    }
    if (name === 'RelationGraph' || name === 'CollaborationGraph') {
      // Motor único dos grafos (shared/relationGraph.js) — o mesmo do editor e
      // do porte Svelte; aqui só o estado da seleção e o painel em DOM. O
      // CollaborationGraph é um adaptador de props (antes: Cytoscape só no
      // editor, e o publicado mostrava o texto "Componente: CollaborationGraph").
      const ga = name === 'CollaborationGraph' ? collabAttrs(a) : a;
      const edgeRows = ctx.dataFor(ga.data) || [];
      const nodeRows = ga.nodes ? ctx.dataFor(ga.nodes) || [] : [];
      const erro = edgeRows.__error || nodeRows.__error;
      if (erro) {
        app.appendChild(el('div', 'err', htmlesc(erro)));
        return;
      }
      const model = relationGraphModel({ nodeRows, edgeRows, attrs: ga });
      if (!model.nodes.length) {
        app.appendChild(el('div', 'muted', 'Sem dados para o grafo.'));
        return;
      }
      const layout = relationGraphLayout(model, ga); // uma vez: a seleção não move nós
      const box = el('div', 'relgraph');
      const canvas = el('div', 'relgraph-canvas');
      const panel = el('aside', 'relgraph-panel');
      box.appendChild(canvas);
      box.appendChild(panel);
      app.appendChild(box);
      const c = chart(canvas, Number(ga.height) || 480);
      c.getDom().style.border = '0';
      c.getDom().style.margin = '0';
      let sel = initialSelection(model, ga);
      const desenha = () => {
        // tamanho REAL do gráfico: o motor põe os nós em pixels (escala 1:1 no
        // ECharts — sem isso o nó vira elipse quando a largura muda)
        c.resize();
        const size = { width: c.getWidth(), height: c.getHeight() };
        c.setOption(buildRelationGraphOption({ model, layout, selected: sel, palette, dark, attrs: ga, size }), true);
        panel.innerHTML = '';
        const info = sel ? relationInspector(model, sel, ga) : null;
        if (!info) {
          panel.appendChild(el('p', 'muted', htmlesc(ga.hint || 'Clique num nó para isolar as relações dele.')));
          return;
        }
        if (info.group) panel.appendChild(el('span', 'relgraph-badge', htmlesc(info.group)));
        panel.appendChild(el('h3', '', htmlesc(info.label)));
        panel.appendChild(el('div', 'relgraph-value', htmlesc(info.valueText)));
        if (info.detail) panel.appendChild(el('p', '', htmlesc(info.detail)));
        // Link só com destino NESTE artefato (como os do texto): nunca um 404.
        const destino = info.link ? appHref(info.link) : null;
        if (destino) {
          const ln = el('a', 'relgraph-link', 'Abrir página ›');
          ln.href = destino;
          panel.appendChild(ln);
        }
        panel.appendChild(el('small', '', info.relations.length + ' relações diretas'));
        const ul = el('ul');
        for (const r of info.relations) {
          const li = el('li');
          const b = el('button', '', htmlesc(relationArrow(r.dir) + r.label));
          b.onclick = () => {
            sel = r.id;
            desenha();
          };
          li.appendChild(b);
          li.appendChild(el('span', '', htmlesc(r.valueText)));
          ul.appendChild(li);
        }
        panel.appendChild(ul);
        const reset = el('button', 'relgraph-reset', '↺ ver o grafo inteiro');
        reset.onclick = () => {
          sel = null;
          desenha();
        };
        panel.appendChild(reset);
      };
      c.on('click', (p) => {
        if (p.dataType !== 'node') return;
        sel = p.data.id === sel ? null : p.data.id;
        desenha();
      });
      desenha();
      // ResizeObserver, não só o resize da janela: o grafo que nasce oculto
      // (Details fechado, aba inativa) muda de tamanho sem evento de janela.
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => desenha()).observe(canvas);
      else window.addEventListener('resize', desenha);
      return;
    }
    if (name === 'DensityChart') {
      chart(app, densityHeight(rows, a)).setOption(buildDensityOption({ rows, attrs: a, palette, dark: ctx.theme && ctx.theme.mode === 'dark' }), true);
      return;
    }
    if (name === 'DumbbellChart') {
      chart(app, dumbbellHeight(rows, a)).setOption(buildDumbbellOption({ rows, attrs: a, palette, dark: ctx.theme && ctx.theme.mode === 'dark' }), true);
      return;
    }
    if (name === 'RangeChart') {
      chart(app).setOption(buildRangeOption({ rows, attrs: a, palette, dark: ctx.theme && ctx.theme.mode === 'dark' }), true);
      return;
    }
    if (name === 'BarChart' || name === 'LineChart' || name === 'BubbleChart') {
      const kind = name === 'BarChart' ? 'bar' : name === 'LineChart' ? 'line' : 'scatter';
      const attrs = Object.assign({}, a);
      if (typeof attrs.y === 'string' && attrs.y.indexOf('[') === 0) {
        try {
          attrs.y = JSON.parse(attrs.y.replace(/'/g, '"'));
        } catch {
          /* mantém string */
        }
      }
      // Nome de eixo ocupa altura própria (só barra e linha: a bolha já contava com o seu).
      const nomes = kind === 'scatter' ? 0 : alturaDosNomesDeEixo(attrs);
      const height = attrs.swapXY === 'true' ? Math.max(320, 40 + rows.length * 26) + nomes : nomes ? 320 + nomes : undefined;
      chart(app, height).setOption(buildChartOption({ kind, rows, attrs, palette, dark }), true);
      return;
    }

    if (name === 'ConnectionMap') {
      ensureMaps();
      chart(app, a.height ? Number(a.height) : 460).setOption(
        buildMapOption({ rows: rows || [], attrs: a, palette, dark }),
        true
      );
      return;
    }
    if (name === 'AreaMap') {
      renderAreaMap(app, a, rows);
      return;
    }
    if (name === 'PointMap') {
      ensureMaps();
      if (!(ctx.maps && ctx.maps.brazil)) {
        app.appendChild(el('div', 'err', 'Mapa indisponível.'));
        return;
      }
      chart(app, a.height ? Number(a.height) : 460).setOption(
        buildPointMapOption({ rows, attrs: a, palette, dark, mapName: 'brazil' }),
        true
      );
      return;
    }
    // <img>: a tag já era aceita pelo dialeto (HTML_TAGS do lint) mas nenhum
    // renderizador a desenhava. É o jeito PORTÁVEL de dimensionar uma imagem —
    // o markdown `![alt](src)` não expressa tamanho, e um SVG só com viewBox
    // (o logotipo da CAPES é assim) estica para a largura inteira da coluna.
    if (name === 'img') {
      app.appendChild(imgEl(a));
      return;
    }

    if (children && children.length) {
      const anon = el('div', null);
      renderItems(anon, children);
      app.appendChild(anon);
      return;
    }
    app.appendChild(el('div', 'muted', 'Componente: ' + htmlesc(name)));
  }

  function renderDataTable(app, a, rows, children) {
    if (!rows.length) {
      app.appendChild(el('div', 'muted', 'Sem dados.'));
      return;
    }
    const linkCol = a.link;
    let defs = (children || [])
      .filter((c) => c.type === 'component' && c.name === 'Column')
      .map((c) => c.attrs);
    if (!defs.length) defs = Object.keys(rows[0]).map((c) => ({ id: c }));
    defs = defs.filter((c) => c.id !== linkCol);
    const numCols = {};
    defs.forEach((c) => {
      if (typeof rows[0][c.id] === 'number') numCols[c.id] = 1;
    });
    const scaleMax = {};
    defs.forEach((c) => {
      if (c.contentType === 'colorscale') {
        let m = 1e-9;
        rows.forEach((r) => {
          const n = Number(r[c.id]) || 0;
          if (n > m) m = n;
        });
        scaleMax[c.id] = m;
      }
    });
    const lim = Math.max(1, a.rows ? Number(a.rows) : 50);
    let shown = rows;
    let page = 0; // paginação client-side (rows=N por página, padrão 50)
    // Ordenação client-side por clique no cabeçalho — mesmo contrato do
    // editor (web/src/render/components/DataTable.tsx): null = ordem do SQL.
    let sort = null;

    const tbl = (filterText) => {
      let data = filterText
        ? rows.filter((r) => {
            const t = filterText.toLowerCase();
            return Object.values(r).some((v) => String(v == null ? '' : v).toLowerCase().indexOf(t) >= 0);
          })
        : rows;
      if (sort) data = data.slice().sort((x, y) => cmpCell(x[sort.col], y[sort.col], sort.dir));
      shown = data;
      const pageCount = Math.max(1, Math.ceil(data.length / lim));
      if (page > pageCount - 1) page = pageCount - 1;
      let html =
        '<table class="grid"><thead><tr>' +
        defs
          .map((c) => {
            const ativa = sort && sort.col === c.id;
            let cls = c.align === 'center' ? 'ctr' : c.align === 'right' || numCols[c.id] ? 'num' : '';
            if (ativa) cls += (cls ? ' ' : '') + 'sorted';
            const ind = ativa ? (sort.dir === -1 ? ' ▼' : ' ▲') : '';
            return ('<th' + (cls ? ' class="' + cls + '"' : '') + ' data-sort="' + htmlesc(c.id) +
              '" title="ordenar por esta coluna">' + htmlesc(c.title || c.id) +
              '<span class="sort-ind">' + ind + '</span></th>');
          })
          .join('') +
        '</tr></thead><tbody>';
      data.slice(page * lim, page * lim + lim).forEach((r) => {
        let href = linkCol ? r[linkCol] : null;
        if (href) {
          const rh = appHref(String(href));
          // rota interna sem alvo NESTE artefato (📦 → página parametrizada):
          // linha fica sem link — nunca um href para 404.
          if (rh) href = rh;
          else if (String(href)[0] === '/' && String(href).slice(0, 2) !== '//') href = null;
        }
        html +=
          '<tr>' +
          defs
            .map((c, ci) => {
              const v = r[c.id];
              const disp = typeof v === 'number' || c.fmt ? fmt(v, c.fmt) : v == null ? '' : htmlesc(v);
              let cls = c.align === 'center' ? 'ctr' : c.align === 'right' || numCols[c.id] ? 'num' : '';
              if (c.wrap === 'true') cls += ' wrap';
              let style = '';
              if (c.contentType === 'colorscale' && typeof v === 'number') {
                const t = Math.max(0, Math.min(1, v / scaleMax[c.id]));
                style = ' style="background:rgba(35,106,164,' + (0.08 + 0.42 * t).toFixed(3) + ')"';
              }
              const td = '<td' + (cls ? ' class="' + cls + '"' : '') + style + '>';
              if (c.contentType === 'link' && v) {
                const lbl = c.linkLabel && r[c.linkLabel] !== undefined ? r[c.linkLabel] : c.linkLabel || v;
                return (
                  td +
                  '<a href="' +
                  htmlesc(v) +
                  '"' +
                  (c.openInNewTab === 'true' ? ' target="_blank" rel="noreferrer"' : '') +
                  '>' +
                  htmlesc(lbl) +
                  '</a></td>'
                );
              }
              if (href && ci === 0) return td + '<a href="' + htmlesc(href) + '">' + disp + '</a></td>';
              return td + disp + '</td>';
            })
            .join('') +
          '</tr>';
      });
      html += '</tbody></table>';
      if (pageCount > 1) {
        html +=
          '<div class="dt-pager"><button data-pg="prev"' + (page === 0 ? ' disabled' : '') + ' title="página anterior">‹</button>' +
          '<span class="muted small">página ' + (page + 1) + ' de ' + pageCount + ' · ' + data.length.toLocaleString('pt-BR') + ' linha(s), ' + lim + ' por página</span>' +
          '<button data-pg="next"' + (page >= pageCount - 1 ? ' disabled' : '') + ' title="próxima página">›</button></div>';
      }
      return html;
    };

    let filterText = '';
    const tdiv = el('div', null, '');
    const render = () => {
      tdiv.innerHTML = tbl(filterText);
      tdiv.querySelectorAll('th[data-sort]').forEach((th) => {
        th.onclick = () => {
          const col = th.getAttribute('data-sort');
          // 1º clique desc, 2º asc, 3º volta à ordem do SQL
          sort = !sort || sort.col !== col ? { col, dir: -1 } : sort.dir === -1 ? { col, dir: 1 } : null;
          page = 0;
          render();
        };
      });
      tdiv.querySelectorAll('button[data-pg]').forEach((bt) => {
        bt.onclick = () => {
          page += bt.getAttribute('data-pg') === 'next' ? 1 : -1;
          if (page < 0) page = 0;
          render();
        };
      });
    };
    render();
    if (a.search === 'true' || a.downloadable === 'true') {
      const bar = el('div', 'dt-toolbar');
      if (a.search === 'true') {
        const inp = document.createElement('input');
        inp.placeholder = 'buscar…';
        inp.oninput = () => {
          filterText = inp.value;
          page = 0;
          render();
        };
        bar.appendChild(inp);
      }
      if (a.downloadable === 'true') {
        const bt = el('button', null, '⬇ CSV');
        bt.onclick = () => {
          const lines = [defs.map((c) => c.title || c.id)]
            .concat(shown.map((r) => defs.map((c) => r[c.id])))
            .map((cells) => cells.map((v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';'));
          const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
          const aa = document.createElement('a');
          aa.href = URL.createObjectURL(blob);
          aa.download = (a.data || 'dados') + '.csv';
          aa.click();
          URL.revokeObjectURL(aa.href);
        };
        bar.appendChild(bt);
      }
      app.appendChild(bar);
    }
    app.appendChild(tdiv);
  }

  function renderAreaMap(app, a, rows) {
    ensureMaps();
    if (!ctx.maps || !ctx.maps.brazil) {
      app.appendChild(el('div', 'muted', 'Mapa indisponível.'));
      return;
    }
    chart(app, a.height ? Number(a.height) : 480).setOption(
      buildAreaMapOption({ rows: rows || [], attrs: a, palette, ramp, dark, mapName: 'brazil' }),
      true
    );
  }

  window.addEventListener('resize', () => charts.forEach((c) => c.resize()));

  return {
    appHref,
    /** Re-render completo: descarta gráficos anteriores e redesenha os itens. */
    render(container, items) {
      charts.forEach((c) => {
        try {
          c.dispose();
        } catch {
          /* já destruído */
        }
      });
      charts.length = 0;
      container.innerHTML = '';
      renderItems(container, items);
    },
  };
}
