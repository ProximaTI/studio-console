<script>
  // RelationGraph — porte Evidence.dev do grafo de relações do Studio Console.
  //
  // O MOTOR é o mesmo do console (studio-console/shared/relationGraph.js): modelo,
  // layouts determinísticos (camadas, força, círculo, concêntrico, grade), opção
  // ECharts e painel. Este arquivo só guarda a seleção e desenha o painel — por
  // isso o grafo sai igual no editor, no 📦, no ☁ e no Evidence.
  //
  // Instalação: README desta pasta (RelationGraph.svelte, studioEvidence.js,
  // relationGraph.js, format.js e designTokens.js em components/).
  //
  // Uso no markdown — as mesmas props do console:
  //   <RelationGraph data={arestas} source=origem target=destino edgeValue=valor
  //     sourceLabel=origem_rotulo sourceGroup=origem_grupo sourceLayer=origem_camada
  //     targetLabel=destino_rotulo targetGroup=destino_grupo targetLayer=destino_camada
  //     fmt="R$#,##0.0" />
  // ou com uma query de nós: <RelationGraph data={arestas} nodes={nos} nodeId=id .../>
  import { onMount, onDestroy } from 'svelte';
  import * as echarts from 'echarts';
  import {
    relationGraphModel,
    relationGraphLayout,
    buildRelationGraphOption,
    relationInspector,
    relationArrow,
    initialSelection,
  } from './relationGraph.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha } from './studioEvidence.js';

  export let data = []; // resultado da query de ARESTAS
  export let nodes = null; // resultado da query de NÓS (opcional)
  export let palette = chartPaletteOf(); // a paleta padrão do console
  // Atributos do motor, um a um (lista em RELATION_GRAPH_ATTRS do motor; o
  // teste do console exige que todos estejam aqui). NÃO troque por
  // $$restProps: no Svelte 4 um `$:` que o lê roda em toda atualização — o
  // layout seria refeito a cada clique e a seleção voltaria ao foco.
  export let source = undefined;
  export let target = undefined;
  export let edgeValue = undefined;
  export let sourceFallback = undefined;
  export let unweighted = undefined;
  export let directed = undefined;
  export let nodeId = undefined;
  export let nodeLabel = undefined;
  export let nodeGroup = undefined;
  export let nodeLayer = undefined;
  export let nodeValue = undefined;
  export let nodeDetail = undefined;
  export let sourceLabel = undefined;
  export let sourceGroup = undefined;
  export let sourceLayer = undefined;
  export let sourceValue = undefined;
  export let sourceDetail = undefined;
  export let targetLabel = undefined;
  export let targetGroup = undefined;
  export let targetLayer = undefined;
  export let targetValue = undefined;
  export let targetDetail = undefined;
  export let layout = undefined;
  export let height = 480;
  export let focus = undefined;
  export let fmt = undefined;
  export let linkBase = undefined;
  export let hint = undefined;

  // Query do Evidence: fetch() + assinatura até dataLoaded (acompanha, em
  // studioEvidence.js — a mesma cola de todos os portes).
  let linhasArestas = [];
  let linhasNos = [];
  let soltaArestas = () => {};
  let soltaNos = () => {};
  $: {
    soltaArestas();
    soltaArestas = acompanha(data, (r) => (linhasArestas = r));
  }
  $: {
    soltaNos();
    soltaNos = acompanha(nodes, (r) => (linhasNos = r));
  }
  onDestroy(() => {
    soltaArestas();
    soltaNos();
  });

  let el;
  let chart;
  let selected = null;
  $: attrs = {
    source, target, edgeValue, sourceFallback, unweighted, directed,
    nodeId, nodeLabel, nodeGroup, nodeLayer, nodeValue, nodeDetail,
    sourceLabel, sourceGroup, sourceLayer, sourceValue, sourceDetail,
    targetLabel, targetGroup, targetLayer, targetValue, targetDetail,
    layout, height, focus, fmt, linkBase, hint,
  };
  $: model = relationGraphModel({ nodeRows: linhasNos, edgeRows: linhasArestas, attrs });
  // o layout (o de força custa O(n²) por iteração) é refeito só quando os dados mudam
  $: posicoes = relationGraphLayout(model, attrs);
  // dados novos (troca de input) recomeçam do foco declarado
  $: selected = initialSelection(model, attrs);
  $: info = selected ? relationInspector(model, selected, attrs) : null;
  // tamanho REAL do gráfico: o motor põe os nós em pixels para a escala do
  // ECharts ficar 1:1 (senão o nó vira elipse quando a largura muda)
  let tamanho = null;
  $: if (chart) chart.setOption(buildRelationGraphOption({ model, layout: posicoes, selected, palette, dark: false, attrs, size: tamanho }), true);

  onMount(() => {
    chart = echarts.init(el);
    const mede = () => {
      chart.resize();
      tamanho = { width: chart.getWidth(), height: chart.getHeight() };
    };
    mede();
    chart.on('click', (p) => {
      if (p.dataType === 'node') selected = p.data.id === selected ? null : p.data.id;
    });
    const ro = new ResizeObserver(mede);
    ro.observe(el);
    return () => ro.disconnect();
  });
  onDestroy(() => chart && chart.dispose());
</script>

<div class="relgraph">
  <div class="relgraph-canvas">
    <div bind:this={el} style="width:100%;height:{height}px"></div>
  </div>
  <aside class="relgraph-panel">
    {#if info}
      {#if info.group}<span class="relgraph-badge">{info.group}</span>{/if}
      <h3>{info.label}</h3>
      <div class="relgraph-value">{info.valueText}</div>
      {#if info.detail}<p>{info.detail}</p>{/if}
      {#if info.link}<a class="relgraph-link" href={info.link}>Abrir página ›</a>{/if}
      <small>{info.relations.length} relações diretas</small>
      <ul>
        {#each info.relations as r (r.dir + r.id)}
          <li>
            <button on:click={() => (selected = r.id)}>{relationArrow(r.dir)}{r.label}</button>
            <span>{r.valueText}</span>
          </li>
        {/each}
      </ul>
      <button class="relgraph-reset" on:click={() => (selected = null)}>↺ ver o grafo inteiro</button>
    {:else}
      <p class="muted">{hint || 'Clique num nó para isolar as relações dele.'}</p>
    {/if}
  </aside>
</div>

<style>
  /* mesmo desenho do console (web/src/styles.css e server/publish/assets.js) */
  /* flex com quebra: quem decide é a largura do contêiner, não a da janela */
  .relgraph {
    display: flex;
    flex-wrap: wrap;
    background: #fff;
    border: 1px solid #e5e7eb;
    border-radius: 10px;
    margin: 12px 0;
    overflow: hidden;
  }
  .relgraph-canvas {
    flex: 3 1 420px;
    min-width: 0;
    padding: 6px;
  }
  .relgraph-panel {
    flex: 1 0 240px;
    /* ao lado: fica a linha da esquerda; quebrado para baixo: a de cima */
    box-shadow: -1px 0 0 #e5e7eb, 0 -1px 0 #e5e7eb;
    padding: 16px;
    font-size: 13px;
    overflow: auto;
    max-height: 520px;
  }
  .relgraph-panel h3 {
    margin: 8px 0 4px;
    font-size: 16px;
  }
  .relgraph-value {
    font-size: 22px;
    font-weight: 700;
    margin: 2px 0 8px;
    font-variant-numeric: tabular-nums;
  }
  .relgraph-badge {
    display: inline-block;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #5b6170;
    border: 1px solid #e5e7eb;
    border-radius: 100px;
    padding: 1px 8px;
  }
  .relgraph-link {
    display: inline-block;
    margin: 0 0 8px;
    font-size: 12px;
    font-weight: 600;
  }
  .relgraph-panel ul {
    list-style: none;
    margin: 8px 0;
    padding: 0;
  }
  .relgraph-panel li {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 3px 0;
    border-bottom: 1px solid #e5e7eb;
  }
  .relgraph-panel li button {
    background: none;
    border: 0;
    padding: 0;
    text-align: left;
    color: inherit;
    cursor: pointer;
    font-size: 12px;
  }
  .relgraph-panel li button:hover {
    text-decoration: underline;
  }
  .relgraph-panel li span {
    font-size: 12px;
    color: #5b6170;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .relgraph-reset {
    margin-top: 8px;
    font-size: 12px;
    cursor: pointer;
    background: none;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    padding: 3px 8px;
    color: inherit;
  }
  .muted {
    color: #5b6170;
  }
</style>
