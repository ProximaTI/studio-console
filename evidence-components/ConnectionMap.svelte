<script>
  // ConnectionMap — porte Evidence.dev do mapa de conexões do Studio Console:
  // arcos entre pontos geográficos (largura ∝ volume) e pontos com tamanho ∝
  // soma das ligações. O MOTOR é o mesmo do editor, do 📦 e do ☁
  // (shared/mapOption.js) — este arquivo só carrega o contorno e desenha.
  //
  // Instalação: README desta pasta (ConnectionMap.svelte, studioEvidence.js,
  // mapOption.js, format.js e designTokens.js em components/; os contornos
  // web/public/maps/*.geo.json em static/maps/).
  //
  // Uso no markdown — as mesmas props do console:
  //   <ConnectionMap data={colab} map=brazil fromName=ies_a fromLat=lat_a fromLon=lon_a
  //     toName=ies_b toLat=lat_b toLon=lon_b weight=projetos title="Colaboração entre IES"/>
  import { onMount, onDestroy } from 'svelte';
  import * as echarts from 'echarts';
  import { buildMapOption } from './mapOption.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha } from './studioEvidence.js';

  export let data = []; // resultado da query de ARESTAS (com coordenadas das pontas)
  export let height = 460;
  export let palette = chartPaletteOf(); // a paleta padrão do console
  export let mapsBase = '/maps/'; // onde o Evidence serve static/maps/
  // Atributos do motor, um a um (lista em CONNECTION_MAP_ATTRS de mapOption.js;
  // o teste do console exige que todos estejam aqui). Não use $$restProps.
  export let map = 'world';
  export let fromLat = undefined;
  export let fromLon = undefined;
  export let toLat = undefined;
  export let toLon = undefined;
  export let fromName = undefined;
  export let from = undefined;
  export let toName = undefined;
  export let to = undefined;
  export let weight = undefined;
  export let animated = undefined;
  export let title = undefined;

  // Query do Evidence: fetch() + assinatura até dataLoaded (acompanha, em
  // studioEvidence.js — a mesma cola de todos os portes).
  let linhas = [];
  let solta = () => {};
  $: {
    solta();
    solta = acompanha(data, (r) => (linhas = r));
  }

  let el;
  let chart;
  let montado = false;
  let pronto = false;
  let erro = '';
  $: nomeMapa = map === 'brazil' ? 'brazil' : 'world';
  $: attrs = { map, fromLat, fromLon, toLat, toLon, fromName, from, toName, to, weight, animated, title };

  // Contorno: uma vez por mapa (registro global do ECharts), e só no navegador —
  // na pré-renderização do Evidence não há onde buscar /maps/...
  async function carrega(nome, base) {
    pronto = false;
    erro = '';
    if (echarts.getMap(nome)) {
      pronto = true;
      return;
    }
    try {
      const r = await fetch(base + nome + '.geo.json');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      echarts.registerMap(nome, await r.json());
      pronto = true;
    } catch (e) {
      erro = `Falha ao carregar o mapa ${nome} (${base}${nome}.geo.json): ${e.message}`;
    }
  }
  $: if (montado) carrega(nomeMapa, mapsBase);
  $: if (chart && pronto) chart.setOption(buildMapOption({ rows: linhas, attrs, palette, dark: false }), true);

  onMount(() => {
    chart = echarts.init(el);
    montado = true;
    const ro = new ResizeObserver(() => chart && chart.resize());
    ro.observe(el);
    return () => ro.disconnect();
  });
  onDestroy(() => {
    solta();
    if (chart) chart.dispose();
  });
</script>

{#if erro}<p class="connmap-erro">{erro}</p>{/if}
<div class="connmap" bind:this={el} style="width:100%;height:{height}px"></div>

<style>
  .connmap {
    background: #fff;
    border: 1px solid #e5e7eb;
    border-radius: 10px;
    margin: 12px 0;
  }
  .connmap-erro {
    color: #b91c1c;
    font-size: 13px;
  }
</style>
