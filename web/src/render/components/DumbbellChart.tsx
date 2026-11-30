import ReactECharts from 'echarts-for-react';
import { usePreview } from '../markdown';
import { buildDumbbellOption, dumbbellHeight } from '../../../../shared/chartOption.js';
import { chartPaletteOf } from '../../../../shared/designTokens.js';

// <DumbbellChart data={q} x=contrato start=dotacao end=pago yFmt=brl/>       (forma A)
// <DumbbellChart data={q} x=contrato y=acessos series=ano yFmt=num0/>         (forma B)
// HALTERES: quanto cada um mudou entre dois pontos (SPEC_halteres.md). A opção
// vem de shared/chartOption.js, a mesma dos publicados e do porte Evidence.
export default function DumbbellChart(props: any) {
  const { dataMap, errors, settings } = usePreview();
  if (errors[props.data]) return <div className="error">{errors[props.data]}</div>;
  const rows = dataMap[props.data] || [];
  const option = buildDumbbellOption({
    rows,
    attrs: props,
    palette: chartPaletteOf(settings?.theme),
    dark: settings?.theme?.mode === 'dark',
  });
  return <ReactECharts option={option} style={{ height: dumbbellHeight(rows, props) }} notMerge />;
}
