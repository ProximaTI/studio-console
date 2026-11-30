<script>
  // DumbbellChart — porte Evidence.dev do HALTERES do Studio Console: quanto cada
  // entidade mudou entre dois pontos, com o início (○) e o fim (●) ligados por
  // uma haste e as linhas ordenadas pela variação. Duas formas de entrada:
  //   A) uma linha por entidade, colunas start e end (dotação × pago);
  //   B) uma linha por entidade × período (y + series): o menor período é o
  //      início e o maior é o fim.
  // O motor é o mesmo do editor, do 📦 e do ☁ (buildDumbbellOption, em
  // shared/chartOption.js); este arquivo só acompanha a query e desenha.
  //
  // Não há equivalente no Evidence core: o <BarChart> agrupado mostra os dois
  // valores, mas deixa a variação para o leitor calcular.
  //
  // Instalação: README desta pasta (DumbbellChart.svelte, studioEvidence.js,
  // chartOption.js, smallMultiples.js, format.js e designTokens.js em components/).
  //
  // Uso: <DumbbellChart data={q} x=contrato y=acessos series=ano yFmt=num0/>
  import { onDestroy } from 'svelte';
  import { buildDumbbellOption, dumbbellHeight } from './chartOption.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha, grafico } from './studioEvidence.js';

  export let data = []; // resultado da query
  export let palette = chartPaletteOf(); // a paleta padrão do console
  // Atributos do motor, um a um (DUMBBELL_ATTRS em chartOption.js — o teste do
  // console confere). Não use $$restProps.
  export let x = undefined;
  export let start = undefined;
  export let end = undefined;
  export let y = undefined;
  export let series = undefined;
  export let startLabel = undefined;
  export let endLabel = undefined;
  export let yFmt = undefined;
  export let sort = undefined;
  export let title = undefined;
  export let xAxisTitle = undefined;
  export let yAxisTitle = undefined;
  export let height = undefined; // sem ele, cresce com o número de linhas

  let linhas = [];
  let solta = () => {};
  $: {
    solta();
    solta = acompanha(data, (r) => (linhas = r));
  }
  onDestroy(() => solta());

  $: attrs = { x, start, end, y, series, startLabel, endLabel, yFmt, sort, title, xAxisTitle, yAxisTitle, height };
  $: opcao = buildDumbbellOption({ rows: linhas, attrs, palette, dark: false });
  $: altura = dumbbellHeight(linhas, attrs);
</script>

<div class="studio-grafico" style="height:{altura}px" use:grafico={opcao}></div>

<style>
  .studio-grafico {
    width: 100%;
    margin: 12px 0;
  }
</style>
