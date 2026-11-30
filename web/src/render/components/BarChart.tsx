import ReactECharts from 'echarts-for-react';
import { usePreview } from '../markdown';
import { alturaDosNomesDeEixo, buildChartOption } from '../../../../shared/chartOption.js';
import { chartPaletteOf } from '../../../../shared/designTokens.js';

export default function BarChart(props: any) {
  const { dataMap, errors, settings } = usePreview();
  if (errors[props.data]) return <div className="error">{errors[props.data]}</div>;
  const rows = dataMap[props.data] || [];
  const option = buildChartOption({
    kind: 'bar',
    rows,
    attrs: props,
    palette: chartPaletteOf(settings?.theme),
    dark: settings?.theme?.mode === 'dark',
  });
  // Barras horizontais com muitas categorias precisam de mais altura.
  // Nome de eixo ocupa altura própria, a mesma que a grade reserva para ele.
  const h = (String(props.swapXY) === 'true' ? Math.max(320, 40 + rows.length * 26) : 320) + alturaDosNomesDeEixo(props);
  return <ReactECharts option={option} style={{ height: h }} notMerge />;
}
