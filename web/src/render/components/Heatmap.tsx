import ReactECharts from 'echarts-for-react';
import { usePreview } from '../markdown';
import { buildHeatmapOption, heatmapHeight } from '../../../../shared/chartOption.js';
import { chartPaletteOf } from '../../../../shared/designTokens.js';

// <Heatmap data x y value valueFmt? refLine? xSort? margin? marginFmt? marginLabel?/> — matriz linhas × colunas lida
// pela cor. Mesmo motor do 📦 e do ☁ (shared/chartOption.js).
export default function Heatmap(props: any) {
  const { dataMap, errors, settings } = usePreview();
  if (errors[props.data]) return <div className="error">{errors[props.data]}</div>;
  const rows = dataMap[props.data] || [];
  const option = buildHeatmapOption({
    rows,
    attrs: props,
    palette: chartPaletteOf(settings?.theme),
    dark: settings?.theme?.mode === 'dark',
  });
  return <ReactECharts option={option} style={{ height: heatmapHeight(rows, props) }} notMerge />;
}
