import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { usePreview } from '../markdown';
import { buildChartOption } from '../../../../shared/chartOption.js';
import { chartPaletteOf } from '../../../../shared/designTokens.js';
import { repeatPlan, PANEL_HEIGHT } from '../../../../shared/smallMultiples.js';

// <Repeat data={q} by="regiao" childStyle=tabular x=servico y=faturamento maxGroups=50/>
// Container do estilo Nested (F3 §5): recebe a query ÚNICA particionada
// (row_number por grupo já aplicado no SQL) e injeta cada partição no bloco-filho.
//
// Filho GRÁFICO vira PEQUENO MÚLTIPLO: grade + escala compartilhada entre todos
// os painéis (shared/smallMultiples.js). Sem o domínio comum seriam só gráficos
// repetidos, e comparar painéis induziria ao erro. Filho TABELA segue empilhado
// em largura cheia, onde a coluna precisa de espaço.
export default function Repeat(props: any) {
  const { dataMap, errors } = usePreview();
  const rows = dataMap[props.data] || [];
  const err = errors[props.data];
  if (err) return <div className="error">{err}</div>;

  // Partição, escala comum e aviso de corte: repeatPlan (shared/smallMultiples.js),
  // a mesma conta dos publicados e do porte Svelte.
  const plano = repeatPlan(rows, props);

  return (
    <div className={plano.painel ? 'repeat repeat-grid' : 'repeat'}>
      {plano.aviso && <div className="error">{plano.aviso}</div>}
      {plano.grupos.map((g) => (
        <div key={g.key} className="repeat-group">
          <div className="repeat-title">{g.key}</div>
          {plano.childStyle === 'tabular' ? (
            <table className="grid">
              <thead>
                <tr>
                  {g.cols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r, i) => (
                  <tr key={i}>
                    {g.cols.map((c) => (
                      <td key={c}>{String(r[c] ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <GroupChart rows={g.rows} x={props.x} y={props.y} yFmt={props.yFmt} refLine={props.refLine} line={plano.kind === 'line'} domain={plano.domain} />
          )}
        </div>
      ))}
    </div>
  );
}

function GroupChart({
  rows,
  x,
  y,
  yFmt,
  refLine,
  line,
  domain,
}: {
  rows: any[];
  x: string;
  y: string;
  yFmt?: string;
  refLine?: any;
  line: boolean;
  domain: { min: number; max: number } | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const { settings } = usePreview();
  useEffect(() => {
    if (!el.current) return;
    const chart = echarts.init(el.current);
    chart.setOption(
      buildChartOption({
        kind: line ? 'line' : 'bar',
        rows,
        attrs: { x, y, yFmt, refLine },
        palette: chartPaletteOf(settings?.theme),
        dark: settings?.theme?.mode === 'dark',
        yDomain: domain,
      }) as any
    );
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [rows, x, y, yFmt, refLine, line, settings, domain]);
  return <div ref={el} style={{ height: PANEL_HEIGHT, width: '100%' }} />;
}
