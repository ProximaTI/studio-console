<script>
  // CollaborationGraph — componente customizado para Evidence.dev (deploy on-premise).
  //
  // Desde 01/10/2026 é um invólucro do RelationGraph (motor único dos grafos do
  // Studio Console): o mesmo desenho do console, layout de força DETERMINÍSTICO
  // (o Cytoscape sorteava a posição inicial e mudava o desenho a cada abertura),
  // clique que isola as relações de um nó e painel com os vizinhos.
  //
  // Instalação no projeto Evidence (na MESMA pasta <projeto-evidence>/components/):
  //   CollaborationGraph.svelte (este arquivo), RelationGraph.svelte,
  //   relationGraph.js e format.js (de studio-console/shared/).
  // O cytoscape deixou de ser necessário.
  //
  // Contrato (o mesmo de antes, igual ao da Studio Console e às queries redes_nodes/redes_edges):
  //   <CollaborationGraph nodes={nodes} edges={edges}
  //     focusNodeId={inputs.focus_inst.value}
  //     nodeLabel="institution_name" nodeWeight="share_total"
  //     nodeColorBy="region" edgeWeight="collab_score"
  //     layout="force-directed" />
  //   nodes: institution_id, institution_name, region (ou país), share_total/n_works
  //   edges: source_id, target_id (ou inst_a, inst_b), target_name, collab_score, shared_works
  //
  // Mudança de comportamento: o clique no nó ISOLA as relações; a navegação para
  // `${linkBase}<id>/` (padrão /instituicao/) virou o link "Abrir página ›" no painel.
  import RelationGraph from './RelationGraph.svelte';
  import { collabAttrs } from './relationGraph.js';

  export let nodes = []; // resultado da query 'nodes'
  export let edges = []; // resultado da query 'edges'
  export let linkBase = '/instituicao/'; // as páginas Evidence que usavam o grafo navegavam para cá
  // O contrato antigo, prop a prop (não $$restProps: no Svelte 4 ele faz o `$:`
  // rodar em toda atualização).
  export let focusNodeId = undefined;
  export let nodeId = undefined;
  export let nodeLabel = undefined;
  export let nodeWeight = undefined;
  export let nodeColorBy = undefined;
  export let edgeWeight = undefined;
  export let layout = undefined;
  export let height = undefined;
  export let fmt = undefined;
  export let hint = undefined;

  // collabAttrs devolve NOMES de query (data/nodes) — aqui os resultados vêm direto nas props
  $: ga = collabAttrs({ focusNodeId, nodeId, nodeLabel, nodeWeight, nodeColorBy, edgeWeight, layout, height, fmt, hint, linkBase });
  $: resto = Object.fromEntries(Object.entries(ga).filter(([k]) => k !== 'data' && k !== 'nodes'));
</script>

<RelationGraph data={edges} {nodes} {...resto} />
