import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { usePreview } from '../markdown';
import {
  relationGraphModel,
  relationGraphLayout,
  buildRelationGraphOption,
  relationInspector,
  relationArrow,
  initialSelection,
} from '../../../../shared/relationGraph.js';
import { chartPaletteOf } from '../../../../shared/designTokens.js';

// Grafo de relações — a lógica toda está em shared/relationGraph.js (a mesma
// que o snapshot 📦, o app ☁ e o porte Svelte usam); aqui só o estado da
// seleção e o painel. Clique num nó isola as relações dele; clique de novo no
// mesmo nó devolve o grafo inteiro.
export default function RelationGraph(props: any) {
  const { dataMap, errors, settings, onLink } = usePreview();
  const edgesQ = props.data;
  const nodesQ = props.nodes;
  const err = errors[edgesQ] || (nodesQ && errors[nodesQ]);
  const edgeRows = dataMap[edgesQ] || [];
  const nodeRows = nodesQ ? dataMap[nodesQ] || [] : [];
  const chave = JSON.stringify([nodeRows, edgeRows, props.layout, props.height]);
  const model = useMemo(
    () => relationGraphModel({ nodeRows, edgeRows, attrs: props }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chave]
  );
  // O layout (o de força custa O(n²) por iteração) é calculado UMA vez por
  // modelo: a seleção só muda opacidades.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => relationGraphLayout(model, props), [model]);
  const [selected, setSelected] = useState<string | null | undefined>(undefined);
  const sel = selected === undefined ? initialSelection(model, props) : selected;
  // Largura REAL do gráfico: o motor põe os nós em pixels para a escala do
  // ECharts ficar 1:1 (senão o nó vira elipse). Ref de callback porque o
  // contêiner só existe depois que os dados chegam.
  const [largura, setLargura] = useState(0);
  const observador = useRef<ResizeObserver | null>(null);
  const mede = useCallback((el: HTMLDivElement | null) => {
    observador.current?.disconnect();
    if (!el) return;
    const f = () => setLargura(Math.round(el.clientWidth));
    f();
    observador.current = new ResizeObserver(f);
    observador.current.observe(el);
  }, []);
  useEffect(() => () => observador.current?.disconnect(), []);
  const altura = Number(props.height) || 480;
  const dark = settings?.theme?.mode === 'dark';
  const option = buildRelationGraphOption({
    model,
    layout,
    selected: sel,
    palette: chartPaletteOf(settings?.theme),
    dark,
    attrs: props,
    size: largura ? { width: largura, height: altura } : undefined,
  });
  const info = sel ? relationInspector(model, sel, props) : null;

  if (err) return <div className="error">{err}</div>;
  if (!model.nodes.length) return <div className="muted">Sem dados para o grafo.</div>;
  return (
    <div className="relgraph">
      <div className="relgraph-canvas">
        <div ref={mede}>
          <ReactECharts
            option={option}
            notMerge
            style={{ height: altura }}
            onEvents={{
              click: (p: any) => {
                if (p.dataType === 'node') setSelected(p.data.id === sel ? null : p.data.id);
              },
            }}
          />
        </div>
      </div>
      <aside className="relgraph-panel">
        {info ? (
          <>
            {info.group && <span className="relgraph-badge">{info.group}</span>}
            <h3>{info.label}</h3>
            <div className="relgraph-value">{info.valueText}</div>
            {info.detail && <p>{info.detail}</p>}
            {info.link && onLink && (
              <a className="relgraph-link" href={info.link} onClick={(e) => { e.preventDefault(); onLink(info.link); }}>
                Abrir página ›
              </a>
            )}
            <small>{info.relations.length} relações diretas</small>
            <ul>
              {info.relations.map((r) => (
                <li key={r.dir + r.id}>
                  <button onClick={() => setSelected(r.id)}>
                    {relationArrow(r.dir)}
                    {r.label}
                  </button>
                  <span>{r.valueText}</span>
                </li>
              ))}
            </ul>
            <button className="relgraph-reset" onClick={() => setSelected(null)}>
              ↺ ver o grafo inteiro
            </button>
          </>
        ) : (
          <p className="muted">{props.hint || 'Clique num nó para isolar as relações dele.'}</p>
        )}
      </aside>
    </div>
  );
}
