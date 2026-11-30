<script>
  // RangeChart — porte Evidence.dev da marca de INTERVALO do Studio Console: uma
  // haste por categoria, do mínimo (low) ao máximo (high), com o centro (mid)
  // marcado — a forma que a dispersão do catálogo (p25 · mediana · p75) alimenta.
  // O motor é o mesmo do editor, do 📦 e do ☁ (buildRangeOption, em
  // shared/chartOption.js); este arquivo só acompanha a query e desenha.
  //
  // O equivalente mais próximo no Evidence core é <BoxPlot>, com outra premissa
  // de entrada (linhas cruas, não os três números já agregados).
  //
  // Instalação: README desta pasta (RangeChart.svelte, studioEvidence.js,
  // chartOption.js, format.js e designTokens.js em components/).
  //
  // Uso: <RangeChart data={q} x=unidade low=ticket_p25 mid=ticket_mediana high=ticket_p75 yFmt=brl/>
  import { onDestroy } from 'svelte';
  import { buildRangeOption } from './chartOption.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha, grafico } from './studioEvidence.js';

  export let data = []; // resultado da query
  export let height = 320;
  export let palette = chartPaletteOf(); // a paleta padrão do console
  // Atributos do motor, um a um (RANGE_ATTRS em chartOption.js — o teste do
  // console confere). Não use $$restProps.
  export let x = undefined;
  export let low = undefined;
  export let mid = undefined;
  export let high = undefined;
  export let yFmt = undefined;
  export let xAxisTitle = undefined;
  export let yAxisTitle = undefined;
  export let title = undefined;
  export let refLine = undefined;

  let linhas = [];
  let solta = () => {};
  $: {
    solta();
    solta = acompanha(data, (r) => (linhas = r));
  }
  onDestroy(() => solta());

  $: opcao = buildRangeOption({
    rows: linhas,
    attrs: { x, low, mid, high, yFmt, xAxisTitle, yAxisTitle, title, refLine },
    palette,
    dark: false,
  });
</script>

<div class="studio-grafico" style="height:{height}px" use:grafico={opcao}></div>

<style>
  .studio-grafico {
    width: 100%;
    margin: 12px 0;
  }
</style>
