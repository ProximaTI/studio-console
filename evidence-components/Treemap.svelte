<script>
  // Treemap — porte Evidence.dev do Treemap do Studio Console: composição em
  // retângulos (área ∝ valor), em 1 nível ou 2 (`inner` aninha dentro de `x`).
  // O motor é o mesmo do editor, do 📦 e do ☁ (buildTreemapOption, em
  // shared/chartOption.js); este arquivo só acompanha a query e desenha.
  //
  // Instalação: README desta pasta (Treemap.svelte, studioEvidence.js,
  // chartOption.js, format.js e designTokens.js em components/).
  //
  // Uso: <Treemap data={q} x=regiao inner=servico y=faturamento yFmt=brl title="..."/>
  import { onDestroy } from 'svelte';
  import { buildTreemapOption } from './chartOption.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha, grafico } from './studioEvidence.js';

  export let data = []; // resultado da query
  export let height = 420;
  export let palette = chartPaletteOf(); // a paleta padrão do console
  // Atributos do motor, um a um (TREEMAP_ATTRS em chartOption.js — o teste do
  // console confere). Não use $$restProps: no Svelte 4 o `$:` que o lê roda em
  // toda atualização.
  export let x = undefined;
  export let inner = undefined;
  export let y = undefined;
  export let yFmt = undefined;
  export let title = undefined;

  let linhas = [];
  let solta = () => {};
  $: {
    solta();
    solta = acompanha(data, (r) => (linhas = r));
  }
  onDestroy(() => solta());

  $: opcao = buildTreemapOption({ rows: linhas, attrs: { x, inner, y, yFmt, title }, palette, dark: false });
</script>

<div class="studio-grafico" style="height:{height}px" use:grafico={opcao}></div>

<style>
  .studio-grafico {
    width: 100%;
    margin: 12px 0;
  }
</style>
