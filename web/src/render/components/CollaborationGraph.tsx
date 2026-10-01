import RelationGraph from './RelationGraph';
import { collabAttrs } from '../../../../shared/relationGraph.js';

// <CollaborationGraph> — mesmo contrato de antes (nodes/edges, nodeId,
// nodeLabel, nodeWeight, nodeColorBy, edgeWeight, focusNodeId, layout,
// linkBase), desenhado pelo motor único dos grafos (shared/relationGraph.js).
// Antes era Cytoscape só no editor: no 📦/☁ o grafo virava o texto
// "Componente: CollaborationGraph", e o layout de força mudava a cada abertura.
export default function CollaborationGraph(props: any) {
  return <RelationGraph {...collabAttrs(props)} />;
}
