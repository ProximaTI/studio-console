<script>
  // DensityChart — porte Evidence.dev da DISPERSÃO COM DENSIDADE do Studio
  // Console: onde muitos pontos se concentram em duas medidas, como uma grade
  // de células coloridas pela contagem de observações. A query é a da grade, que
  // o compilador do console monta no banco (compileDensitySql: colunas cx0..cy1,
  // x_ini..y_fim, x_aberta, y_aberta, observacoes, total_obs, sem_valor,
  // negativos). O motor é o mesmo do editor, do 📦 e do ☁ (buildDensityOption,
  // em shared/chartOption.js); este arquivo só acompanha a query e desenha.
  //
  // Não há equivalente no Evidence core: o <ScatterPlot> desenha cada ponto, e
  // com milhares deles a concentração some debaixo da mancha.
  //
  // Instalação: README desta pasta (DensityChart.svelte, studioEvidence.js,
  // chartOption.js, smallMultiples.js, format.js e designTokens.js em components/).
  //
  // Uso: <DensityChart data={grade} xFmt=num0 yFmt=num0 log=true xAxisTitle="Acessos" yAxisTitle="Citações"/>
  import { onDestroy } from 'svelte';
  import { buildDensityOption, densityHeight } from './chartOption.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha, grafico } from './studioEvidence.js';

  export let data = []; // resultado da query da grade
  export let palette = chartPaletteOf(); // a paleta padrão do console
  // Atributos do motor, um a um (DENSITY_ATTRS em chartOption.js — o teste do
  // console confere). Não use $$restProps.
  export let xFmt = undefined;
  export let yFmt = undefined;
  export let log = undefined;
  export let xAxisTitle = undefined;
  export let yAxisTitle = undefined;
  export let title = undefined;
  export let height = undefined;

  let linhas = [];
  let solta = () => {};
  $: {
    solta();
    solta = acompanha(data, (r) => (linhas = r));
  }
  onDestroy(() => solta());

  $: attrs = { xFmt, yFmt, log, xAxisTitle, yAxisTitle, title, height };
  $: opcao = buildDensityOption({ rows: linhas, attrs, palette, dark: false });
  $: altura = densityHeight(linhas, attrs);
</script>

<div class="studio-grafico" style="height:{altura}px" use:grafico={opcao}></div>

<style>
  .studio-grafico {
    width: 100%;
    margin: 12px 0;
  }
</style>
