// Peças comuns aos portes Svelte do Studio Console para Evidence.dev (o legado,
// @evidence-dev/evidence 40.x). Copie para components/ junto com os .svelte.
//
// Vive aqui, e não em shared/, porque é cola com o Evidence (a Query do SDK e o
// ciclo de vida do ECharts num componente Svelte); os motores de desenho continuam
// em shared/ e são os mesmos do editor, do snapshot 📦 e do app ☁.
import * as echarts from 'echarts';

/** Linhas de um array ou de um iterável comum. */
export const rowsOf = (q) => (Array.isArray(q) ? q : q ? [...q] : []);

/** Resultado de query do Evidence: store + Proxy de array (@evidence-dev/sdk). */
export const ehQuery = (q) => !!q && typeof q === 'object' && q.isQuery === true;

/**
 * Entrega as linhas de `q` a `guarda`. Array ou iterável comum: na hora. Query do
 * Evidence: pede o fetch() e assina até dataLoaded, como o QueryLoad dos
 * componentes oficiais — a query termina de carregar DEPOIS do primeiro render no
 * navegador, e sem o fetch() ela nem começa. Devolve a função que desfaz a
 * assinatura (chame no onDestroy e antes de acompanhar outra query).
 */
export function acompanha(q, guarda) {
  if (!ehQuery(q)) {
    guarda(rowsOf(q));
    return () => {};
  }
  q.fetch();
  return q.subscribe((v) => guarda(v && v.dataLoaded && !v.error ? [...v] : []));
}

/**
 * Ação Svelte — um gráfico ECharts no nó com a opção dada: `use:grafico={opcao}`.
 * Redesenha quando a opção muda, acompanha o tamanho do contêiner e descarta o
 * gráfico ao sair. Ações só rodam no navegador: a pré-renderização do Evidence
 * nunca chama o ECharts.
 */
export function grafico(node, opcao) {
  const chart = echarts.init(node);
  if (opcao) chart.setOption(opcao, true);
  const ro = new ResizeObserver(() => chart.resize());
  ro.observe(node);
  return {
    update(nova) {
      if (nova) chart.setOption(nova, true);
    },
    destroy() {
      ro.disconnect();
      chart.dispose();
    },
  };
}
