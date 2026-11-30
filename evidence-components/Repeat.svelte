<script>
  // Repeat — porte Evidence.dev do contêiner Nested do Studio Console: UMA query
  // já particionada (o estilo `nested` emite row_number por grupo) vira um bloco
  // por grupo. Filho gráfico (graph.bar | graph.line) sai em GRADE de pequenos
  // múltiplos com a MESMA escala em todos os painéis — sem ela, uma barra de 100
  // ficaria do tamanho de uma de 10 no painel ao lado. Filho tabular sai empilhado.
  //
  // A conta (partição, escala comum, colunas, aviso de corte) é a mesma do editor,
  // do 📦 e do ☁: repeatPlan, em shared/smallMultiples.js. Os painéis usam
  // buildChartOption (shared/chartOption.js).
  //
  // Instalação: README desta pasta (Repeat.svelte, studioEvidence.js,
  // smallMultiples.js, chartOption.js, format.js e designTokens.js em components/).
  //
  // Uso: <Repeat data={q} by="regiao" childStyle=graph.bar x=servico y=faturamento maxGroups=12/>
  import { onDestroy } from 'svelte';
  import { buildChartOption } from './chartOption.js';
  import { repeatPlan, PANEL_HEIGHT } from './smallMultiples.js';
  import { chartPaletteOf } from './designTokens.js';
  import { acompanha, grafico } from './studioEvidence.js';

  export let data = []; // resultado da query (já particionada)
  export let palette = chartPaletteOf(); // a paleta padrão do console
  // Atributos, um a um (REPEAT_ATTRS em smallMultiples.js — o teste do console
  // confere). Não use $$restProps.
  export let by = undefined;
  export let maxGroups = undefined;
  export let childStyle = undefined;
  export let x = undefined;
  export let y = undefined;
  export let yFmt = undefined; // formato do eixo de valor, como nos gráficos de query única
  export let refLine = undefined; // referência literal repetida em cada painel (ano de quebra, faixa)

  let linhas = [];
  let solta = () => {};
  $: {
    solta();
    solta = acompanha(data, (r) => (linhas = r));
  }
  onDestroy(() => solta());

  $: plano = repeatPlan(linhas, { by, maxGroups, childStyle, x, y });
</script>

<div class="repeat" class:repeat-grid={plano.painel}>
  {#if plano.aviso}<div class="repeat-aviso">{plano.aviso}</div>{/if}
  {#each plano.grupos as g (g.key)}
    <div class="repeat-group">
      <div class="repeat-title">{g.key}</div>
      {#if plano.childStyle === 'tabular'}
        <table class="repeat-tabela">
          <thead>
            <tr>{#each g.cols as c}<th>{c}</th>{/each}</tr>
          </thead>
          <tbody>
            {#each g.rows as r}
              <tr>{#each g.cols as c}<td>{r[c] ?? ''}</td>{/each}</tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div
          class="repeat-painel"
          style="height:{PANEL_HEIGHT}px"
          use:grafico={buildChartOption({
            kind: plano.kind,
            rows: g.rows,
            attrs: { x, y, yFmt, refLine },
            palette,
            dark: false,
            yDomain: plano.domain,
          })}
        ></div>
      {/if}
    </div>
  {/each}
</div>

<style>
  /* o mesmo desenho do console (web/src/styles.css e server/publish/assets.js) */
  .repeat {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin: 12px 0;
  }
  .repeat.repeat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 10px;
  }
  .repeat.repeat-grid .repeat-group {
    padding: 8px 10px;
  }
  .repeat.repeat-grid .repeat-title {
    font-size: 12px;
    margin-bottom: 4px;
  }
  .repeat.repeat-grid .repeat-aviso {
    grid-column: 1 / -1;
  }
  .repeat-group {
    border: 1px solid #e5e7eb;
    border-radius: 10px;
    padding: 10px 14px;
    background: #fff;
  }
  .repeat-title {
    font-weight: 600;
    font-size: 13px;
    color: #236aa4;
    margin-bottom: 8px;
  }
  .repeat-aviso {
    color: #b91c1c;
    font-size: 13px;
  }
  .repeat-painel {
    width: 100%;
  }
  .repeat-tabela {
    border-collapse: collapse;
    width: 100%;
    font-size: 13px;
  }
  .repeat-tabela th,
  .repeat-tabela td {
    border-bottom: 1px solid #e5e7eb;
    padding: 7px 10px;
    text-align: left;
    white-space: nowrap;
  }
  .repeat-tabela th {
    background: #f8fafc;
    font-weight: 600;
  }
</style>
