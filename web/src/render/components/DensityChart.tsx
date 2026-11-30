import ReactECharts from 'echarts-for-react';
import { usePreview } from '../markdown';
import { buildDensityOption, densityHeight } from '../../../../shared/chartOption.js';
import { chartPaletteOf } from '../../../../shared/designTokens.js';

// <DensityChart data={q} xFmt? yFmt? log? xAxisTitle? yAxisTitle?/> — dispersão de
// MUITOS pontos como grade de densidade. A query é a da grade (compileDensitySql:
// cx0..cy1, x_ini..y_fim, observacoes, total_obs…); o motor é o mesmo do 📦 e do ☁.
export default function DensityChart(props: any) {
  const { dataMap, errors, settings } = usePreview();
  if (errors[props.data]) return <div className="error">{errors[props.data]}</div>;
  const rows = dataMap[props.data] || [];
  const option = buildDensityOption({
    rows,
    attrs: props,
    palette: chartPaletteOf(settings?.theme),
    dark: settings?.theme?.mode === 'dark',
  });
  return <ReactECharts option={option} style={{ height: densityHeight(rows, props) }} notMerge />;
}
