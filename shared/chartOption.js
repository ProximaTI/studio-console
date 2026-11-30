// Construtor ÚNICO de opções ECharts para BarChart/LineChart/BubbleChart.
// Consumido por: componentes React (web) e runtimes de publish via StudioRuntime.
//
// Atributos do dialeto Evidence suportados:
//   x, y (string ou array p/ multi-série), title, yAxisTitle,
//   swapXY=true (barras horizontais), type=stacked|stacked100,
//   series=<coluna> (agrupa em séries), size=<coluna> (bubble),
//   yFmt=<fmt> (formato do eixo de valor e do tooltip: pct1, num0, brl…),
//   seriesLabels={["A","B"]} (rótulos das séries de y, na ordem — a legenda
//   deixa de mostrar o nome cru da coluna),
//   refLine={[{axis,value|from,label}]} (linhas de corte — ver refsOf).
import { formatNumber, compactAxisFormatter } from './format.js';
import { contrastRatio } from './designTokens.js';
import { niceCeil } from './smallMultiples.js';

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null || v === '') return [];
  return [String(v)];
}

function labelsOf(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.trim().startsWith('[')) {
    try {
      return JSON.parse(v);
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Linhas de referência do bloco. Cada item é {axis, label?} mais UMA origem do
 * valor: `value` (literal — limiares que são constantes de verdade, como 0 ou
 * 80%) ou `from` (coluna do resultado, lida na 1ª linha — é como uma mediana
 * entra no gráfico sem ninguém digitá-la).
 *   axis: 'y' = eixo de VALOR · 'x' = eixo de CATEGORIA.
 * Valor ausente ou não numérico não vira linha: referência inventada é pior
 * que referência ausente.
 */
function refsOf(raw, rows) {
  let list = raw;
  if (typeof raw === 'string') {
    if (!raw.trim().startsWith('[')) return [];
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const primeira = rows[0] || {};
  // ARRAY de dois = FAIXA (markArea); escalar = linha (markLine). Sem chave
  // nova: `from` já significa "ler de uma métrica" e reusá-la como "início do
  // intervalo" seria ambíguo. As mesmas duas chaves cobrem os dois casos.
  const num = (r, v) => Number(r && r.from !== undefined ? primeira[v] : v);
  return list
    .map((r) => {
      const bruto = r && r.from !== undefined ? r.from : r && r.value;
      const eixo = r && r.axis === 'x' ? 'x' : 'y';
      if (Array.isArray(bruto)) {
        if (bruto.length !== 2) return null;
        const [a, b] = bruto.map((v) => num(r, v));
        if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
        return { axis: eixo, de: Math.min(a, b), ate: Math.max(a, b), label: (r && r.label) || '', faixa: true };
      }
      const valor = num(r, bruto);
      return Number.isFinite(valor) ? { axis: eixo, value: valor, label: (r && r.label) || '' } : null;
    })
    .filter(Boolean);
}

/** Eixo do ECharts para uma referência: 'y' é sempre o eixo de VALOR. */
const eixoDe = (r, swap) => (r.axis === 'y' ? (swap ? 'xAxis' : 'yAxis') : swap ? 'yAxis' : 'xAxis');

/**
 * No eixo CATEGÓRICO o ECharts posiciona por índice, não por valor: o número
 * declarado é a categoria (n_areas_80 = 7), não a sétima barra.
 */
const posDe = (r, valor, catData) => {
  if (r.axis !== 'x') return valor;
  const i = (catData || []).findIndex((v) => Number(v) === valor);
  return i >= 0 ? i : valor;
};

/**
 * markArea do ECharts a partir das referências de FAIXA.
 *
 * É o que `SPEC_narrativa_relatorios.md` §7.3 mandava contornar com "um bloco
 * extra com `filters` no período": duas visões do mesmo dado no lugar de uma
 * marca. A faixa é silenciosa e fica ATRÁS das séries — ela é contexto, não
 * mais um dado competindo com o que o gráfico mostra.
 */
function markAreaOf(refs, { swap, catData, txt }) {
  return {
    silent: true,
    itemStyle: { color: txt, opacity: 0.08 },
    label: { show: true, position: 'insideTop', color: txt, opacity: 0.75, fontSize: 11 },
    data: refs.map((r) => {
      const chave = eixoDe(r, swap);
      return [
        { [chave]: posDe(r, r.de, catData), name: r.label || undefined },
        { [chave]: posDe(r, r.ate, catData) },
      ];
    }),
  };
}

/** markLine do ECharts a partir das referências já resolvidas. */
function markLineOf(refs, { swap, catData, txt, fmtVal, rank }) {
  const data = refs.map((r) => {
    const chave = eixoDe(r, swap);
    // No bump os nomes das entidades ficam à direita da última coluna, onde a
    // marca vertical de um ano de quebra costuma cair: o rótulo dela sai na
    // horizontal, acima do gráfico, alinhado pela direita na linha.
    const noBump = rank && r.axis === 'x' && !swap;
    return {
      [chave]: posDe(r, r.value, catData),
      name: r.label || undefined,
      label: noBump
        ? { show: !!r.label, formatter: r.label, color: txt, position: 'start', rotate: 0, align: 'right', distance: 6 } // eixo invertido: o início da linha vertical é o TOPO
        : { show: !!r.label, formatter: r.label, color: txt, position: 'insideEndTop' },
    };
  });
  return {
    silent: true,
    symbol: 'none',
    lineStyle: { type: 'dashed', width: 1.5, color: txt, opacity: 0.85 },
    label: { color: txt },
    tooltip: { formatter: (p) => (p.name ? p.name + ': ' : '') + fmtVal(p.value) },
    data,
  };
}

/**
 * Limites de um eixo de VALOR que alcançam as referências dele. O ECharts não
 * conta markLine/markArea na extensão do eixo: a linha acima do maior dado sumia
 * sem aviso (a SciELO a 25% num gráfico de barras que ia até 13%). Em função, o
 * ECharts entrega a extensão dos DADOS; devolver null mantém o eixo automático,
 * com o arredondamento dele, sempre que a marca já cabe — o zero conta como
 * dentro, porque o eixo automático o inclui. Só a referência que sai da faixa
 * fixa o limite: 5% de folga para o rótulo e teto redondo.
 */
function alcanceDasRefs(refs, eixo) {
  const vals = refs.filter((r) => r.axis === eixo).flatMap((r) => (r.faixa ? [r.de, r.ate] : [r.value]));
  if (!vals.length) return {};
  const hi = Math.max(...vals);
  const lo = Math.min(...vals);
  return {
    min: (ext) => (lo < Math.min(0, ext.min) ? -niceCeil(-lo * 1.05) : null),
    max: (ext) => (hi > Math.max(0, ext.max) ? niceCeil(hi * 1.05) : null),
  };
}

function axisLabelColor(dark) {
  return dark ? '#cfd3dc' : '#4b5563';
}

/**
 * Topo de um eixo de VALOR para escolher a unidade compacta dos ticks
 * (compactAxisFormatter): o maior valor absoluto entre os dados e as marcas que o
 * eixo precisa alcançar, arredondado como o teto do eixo (niceCeil) — dado de
 * 999 mil cai num eixo que vai a 1 mi, e o rótulo do topo tem de dizer "1 mi".
 */
function topoDoEixo(valores) {
  const abs = valores.map(Number).filter(Number.isFinite).map(Math.abs);
  return abs.length ? niceCeil(Math.max(...abs)) : 0;
}

/** Barra empilhada: o eixo alcança a SOMA da coluna (positivos e negativos à parte), não cada série. */
function somasEmpilhadas(series) {
  const n = Math.max(0, ...series.map((s) => (s.data || []).length));
  const out = [];
  for (let c = 0; c < n; c++) {
    let pos = 0;
    let neg = 0;
    for (const s of series) {
      const v = Number(s.data[c]);
      if (Number.isFinite(v)) v >= 0 ? (pos += v) : (neg += v);
    }
    out.push(pos, neg);
  }
  return out;
}

/**
 * Folga entre o eixo de categoria e o NOME dele quando os rótulos estão inclinados
 * a 30°: o nome tem de ficar abaixo do rótulo mais comprido, e o ECharts 5 não
 * afasta um do outro sozinho. Estimativa: ≈6,2 px por caractere a 12 px; a 30° o
 * rótulo desce metade da largura, mais a altura da linha. Teto de 150 px.
 */
export function folgaSobInclinados(rotulos) {
  const maior = Math.max(0, ...rotulos.map((r) => String(r ?? '').length));
  return Math.min(150, Math.round(3.1 * maior) + 26);
}

/**
 * Altura a MAIS (px) que um BarChart/LineChart pede quando os eixos têm nome: a
 * mesma que a grade reserva para eles em buildChartOption. Sem isso o nome sairia
 * da área das barras — num gráfico em pé de 320 px, com legenda e rótulo
 * inclinado, sobravam 75 px para o dado. Histograma (contiguous) e bump
 * (yInverted) já tinham nome de eixo e a altura deles não muda.
 */
export function alturaDosNomesDeEixo(attrs) {
  const a = attrs || {};
  if (String(a.contiguous) === 'true' || String(a.yInverted) === 'true') return 0;
  const swap = String(a.swapXY) === 'true';
  // em pé: nome do valor no topo (24) e da categoria embaixo (16, o que a grade
  // cresce); deitado: categoria no topo (20) e valor embaixo (16)
  return (a.yAxisTitle ? (swap ? 16 : 24) : 0) + (a.xAxisTitle ? (swap ? 20 : 16) : 0);
}

/** Valores que as referências de um eixo marcam (linha = valor, faixa = as duas pontas). */
const valoresDasRefs = (refs, eixo) => refs.filter((r) => r.axis === eixo).flatMap((r) => (r.faixa ? [r.de, r.ate] : [r.value]));

/** Luminância relativa (WCAG) de uma cor #rrggbb; NaN se não for hex. */
function luminancia(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return NaN;
  const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/**
 * Cores para LINHAS: a paleta é pensada para barras e áreas, onde um tom claro
 * (#adcdff) funciona como superfície; num traço de 2px sobre fundo branco ele
 * some — a 2ª série da história "pesa-menos" (28/10/2026) era quase invisível.
 * Mantém a ordem da paleta, mas manda para o fim os tons sem contraste com o
 * fundo (claros demais no claro, escuros demais no escuro). Exportada para teste.
 */
export function lineColorsOf(palette, dark) {
  const p = Array.isArray(palette) ? palette : [];
  const fraco = (c) => {
    const l = luminancia(c);
    return Number.isNaN(l) ? false : dark ? l < 0.06 : l > 0.35;
  };
  return [...p.filter((c) => !fraco(c)), ...p.filter((c) => fraco(c))];
}

/** Nome de entidade para a ponta da linha do bump: até 44 caracteres (cabe "Universidade Federal do Rio Grande do Sul"), com reticência. */
export function encurta(nome, max = 44) {
  const s = String(nome || '');
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

// Pista de série além da cor (traço + marcador), para a legenda e para quem não
// distingue os tons: a 1ª série é contínua com círculo, a 2ª tracejada com
// quadrado, a 3ª pontilhada com triângulo…
const TRACOS = ['solid', 'dashed', 'dotted'];
const MARCADORES = ['circle', 'rect', 'triangle', 'diamond', 'roundRect', 'pin'];
export function pistaDeSerie(i) {
  return { symbol: MARCADORES[i % MARCADORES.length], symbolSize: 7, lineStyle: { width: 2, type: TRACOS[i % TRACOS.length] } };
}

/** Até quantos pontos a bolha escreve o nome de cada um ao lado (ver o scatter). */
export const BUBBLE_LABEL_MAX = 30;

/** kind: 'bar' | 'line' | 'scatter'. Retorna option ECharts pronta. */
// `yDomain` ({min, max}) fixa o eixo de valor por fora — é o que faz painéis de
// pequenos múltiplos compartilharem escala (ver shared/smallMultiples.js).
// Ausente, o eixo segue automático, como sempre foi.
export function buildChartOption({ kind, rows, attrs, palette, dark, yDomain }) {
  rows = rows || [];
  const a = attrs || {};
  const x = a.x;
  const ys = asArray(a.y);
  const stacked = a.type === 'stacked' || a.type === 'stacked100';
  const pct100 = a.type === 'stacked100';
  const swap = String(a.swapXY) === 'true';
  const txt = axisLabelColor(dark);
  const yFmt = a.yFmt ? String(a.yFmt) : '';
  // Empilhado em 100%: to100 já devolve 0–100, então o número NÃO passa por
  // formatNumber (dividiria de novo) — leva o sinal de % direto. Sem isto o
  // eixo mostrava "80" sem dizer 80 de quê.
  // Sem fmt (métricas de formatos diferentes no mesmo eixo, ou métrica sem fmt) o eixo
  // saía no padrão do ECharts — "250,000", em inglês. O padrão aqui é o pt-BR do
  // formatNumber (milhar com ponto, até 2 casas); valor não numérico passa como está.
  const fmtVal = pct100
    ? (v) => String(Number(v)).replace('.', ',') + '%'
    : (v) => (yFmt ? formatNumber(Number(v), yFmt) : Number.isFinite(Number(v)) && v !== '' && v !== null ? formatNumber(Number(v)) : v);
  const temFmt = pct100 || !!yFmt;
  const labels = labelsOf(a.seriesLabels);

  // Histograma: as barras se encostam porque o eixo é uma escala CONTÍNUA
  // fatiada, não categorias independentes. É o que sinaliza isso ao leitor.
  const contiguous = String(a.contiguous) === 'true';
  // Mais de 8 categorias em pé: o rótulo inclina 30°, e o da PRIMEIRA barra passa
  // da borda esquerda do gráfico ("Estados Unidos" saía cortado) — a grade passa
  // a conter os rótulos, como já faz com a barra deitada.
  // Rótulo de até 4 caracteres (ano) não precisa inclinar: se faltar espaço, o ECharts pula rótulos.
  const rotulosCurtos = rows.every((r) => String(r[x] ?? '').length <= 4);
  const inclina = !swap && !contiguous && rows.length > 8 && !rotulosCurtos;
  // Barra deitada (fora do histograma): o nome do eixo de categoria vai ao TOPO
  // do eixo, alinhado à direita, em cima da coluna de rótulos — como o cabeçalho
  // de uma coluna de tabela. Ao lado dos rótulos ele precisaria de uma folga do
  // tamanho do maior nome de instituição, que ninguém sabe de antemão.
  const nomeNoTopo = swap && !contiguous && !!a.xAxisTitle;
  const catAxis = {
    type: 'category',
    name: a.xAxisTitle || undefined,
    nameLocation: a.xAxisTitle ? (nomeNoTopo ? 'end' : 'middle') : undefined,
    // Deitado o eixo de categoria vira o Y e o nome fica DO LADO dos rótulos,
    // que num histograma são intervalos formatados e longos: 30px encostaria o
    // nome neles. A folga grande vale só nesse caso. Em pé, com rótulo inclinado,
    // o nome desce para baixo do rótulo mais comprido.
    nameGap: a.xAxisTitle ? (nomeNoTopo ? 10 : swap ? 96 : inclina ? folgaSobInclinados(rows.map((r) => r[x])) : 30) : undefined,
    ...(nomeNoTopo ? { nameTextStyle: { align: 'right' } } : {}),
    data: rows.map((r) => r[x]),
    axisLabel: { color: txt, rotate: inclina ? 30 : 0 },
    axisTick: contiguous ? { alignWithLabel: true } : undefined,
  };
  // Eixo de POSIÇÃO (bump): 1º lugar no topo, passo inteiro, sem suavização.
  // Inverter um eixo de valor só faz sentido para ranking — e curva suave num
  // bump inventaria posições fracionárias entre os períodos.
  const rankAxis = String(a.yInverted) === 'true';
  // Com o eixo automático o ECharts começava os ticks no 2: a 1ª posição, que é
  // a linha que o leitor procura, ficava sem marca. Num ranking curto cada
  // posição vira um tick.
  const rankMax = rankAxis ? Math.max(1, ...rows.map((r) => Number(r[ys[0]])).filter((v) => Number.isFinite(v))) : 0;
  const refs = refsOf(a.refLine, rows);
  // Domínio já decidido por fora (posição, 100%, escala compartilhada) vence a
  // referência — ela continua desenhada, e o leitor vê o eixo que escolheu.
  const alcance = rankAxis || pct100 || yDomain ? {} : alcanceDasRefs(refs, 'y');
  const valAxis = {
    type: 'value',
    inverse: rankAxis || undefined,
    interval: rankAxis && rankMax <= 12 ? 1 : undefined,
    minInterval: rankAxis ? 1 : undefined,
    name: a.yAxisTitle || undefined,
    // Eixo invertido: o "fim" do eixo é embaixo, e o título caía sobre os anos.
    // No bump ele vai ao início (o topo, onde está o 1º lugar). Fora dele as chaves
    // não podem existir: `undefined` explícito apaga o padrão do ECharts, e o título
    // cai no MEIO do eixo, em cima dos números.
    ...(rankAxis ? { nameLocation: 'start', nameGap: 12 } : {}),
    // Deitado, o eixo de valor é o de baixo: o nome vai ao MEIO dele, sob os
    // números. No "fim" (o padrão) ele sairia pela borda direita do gráfico.
    ...(!rankAxis && swap && a.yAxisTitle ? { nameLocation: 'middle', nameGap: 30 } : {}),
    // Em pé, o nome fica no topo do eixo. Centrado no eixo (o padrão) metade dele
    // passa da borda esquerda assim que tem mais de ~18 caracteres ("Acessos a
    // texto completo" saía cortado): começa junto da borda e segue para a direita.
    ...(!rankAxis && !swap && a.yAxisTitle ? { nameTextStyle: { align: 'left', padding: [0, 0, 0, -44] } } : {}),
    axisLabel: { color: txt, formatter: (v) => fmtVal(v) },
    // pct100 já tem domínio próprio (0–100) e vence o compartilhado.
    // Num eixo de posição o piso é 1: não existe "lugar zero".
    min: rankAxis ? 1 : !pct100 && yDomain ? yDomain.min : alcance.min,
    max: rankAxis ? rankMax : pct100 ? 100 : yDomain ? yDomain.max : alcance.max,
  };

  let series;
  // Bolha rotulada: o nome sai À DIREITA do ponto, e o da bolha mais à direita
  // precisa de margem para não ser cortado na borda do gráfico.
  const rotulos = kind === 'scatter' && !!a.label && rows.length <= BUBBLE_LABEL_MAX;
  if (kind === 'scatter') {
    // Bubble: agrupa por a.series; size = coluna opcional (escala por raiz).
    const sizeCol = a.size;
    const sizes = sizeCol ? rows.map((r) => Number(r[sizeCol]) || 0) : [];
    const maxS = Math.max(1, ...sizes);
    // Com poucos pontos o NOME vai ao lado da bolha: sem ele o leitor só identifica
    // o ponto passando o mouse — e numa apresentação ninguém passa o mouse. Acima
    // de BUBBLE_LABEL_MAX vira nuvem de texto; rótulos que colidem são escondidos.
    const mk = (rs) => ({
      type: 'scatter',
      ...(rotulos
        ? {
            label: { show: true, formatter: (p) => p.name ?? '', position: 'right', fontSize: 11, color: txt },
            labelLayout: { hideOverlap: true },
          }
        : {}),
      data: rs.map((r) => ({
        value: [Number(r[x]), Number(r[ys[0]])],
        name: a.label ? r[a.label] : undefined,
        symbolSize: sizeCol ? 8 + 32 * Math.sqrt((Number(r[sizeCol]) || 0) / maxS) : 12,
        // O valor bruto do tamanho fica no ponto para o tooltip nomeá-lo —
        // a área da bolha só ordena, o número é que se lê.
        size: sizeCol ? Number(r[sizeCol]) : undefined,
      })),
    });
    if (a.series) {
      const groups = {};
      for (const r of rows) (groups[r[a.series]] = groups[r[a.series]] || []).push(r);
      series = Object.entries(groups).map(([name, rs]) => ({ name, ...mk(rs) }));
    } else {
      series = [mk(rows)];
    }
  } else if (a.series && ys.length <= 1) {
    // Uma métrica quebrada em séries por coluna categórica.
    const yCol = ys[0];
    const cats = [...new Set(rows.map((r) => r[x]))];
    const groups = {};
    for (const r of rows) (groups[r[a.series]] = groups[r[a.series]] || {})[r[x]] = Number(r[yCol]);
    series = Object.entries(groups).map(([name, byCat], i) => ({
      name,
      type: kind,
      stack: stacked ? 'total' : undefined,
      // Linha RETA entre os pontos: a curva suave inventa valores entre os anos e
      // arredonda picos (2020) que a prosa nomeia. Só o bump segue com a sua.
      smooth: false,
      // Bump: sem dado no período a linha se INTERROMPE. Zero seria "caiu para
      // a posição 0", que não existe.
      data: cats.map((c) => (rankAxis ? byCat[c] ?? null : byCat[c] ?? 0)),
      ...(kind === 'line' && !rankAxis ? pistaDeSerie(i) : {}),
      // Bump: o nome da entidade vai na PONTA da linha, não numa legenda — com dez
      // ou mais nomes longos a legenda ocupava três linhas e caía sobre o gráfico,
      // e ainda obrigava o leitor a casar cor com nome. labelLayout afasta rótulos
      // de linhas que terminam na mesma posição.
      ...(rankAxis
        ? {
            symbolSize: 7,
            lineStyle: { width: 2.5 },
            endLabel: { show: true, formatter: (p) => encurta(p.seriesName), color: txt, fontSize: 11, distance: 10 },
            labelLayout: { moveOverlap: 'shiftY' },
          }
        : {}),
      connectNulls: rankAxis ? false : undefined,
    }));
    catAxis.data = cats;
    if (pct100) to100(series, cats.length);
  } else {
    // Uma série por coluna de y (multi-série via y={["a","b"]}).
    series = ys.map((col, i) => ({
      name: labels[i] || col,
      type: kind,
      stack: stacked ? 'total' : undefined,
      smooth: false,
      ...(kind === 'line' && !rankAxis ? pistaDeSerie(i) : {}),
      areaStyle: kind === 'line' && !rankAxis && ys.length === 1 ? { opacity: 0.12 } : undefined,
      barCategoryGap: contiguous ? 0 : undefined,
      itemStyle: kind === 'bar' && !swap && !contiguous ? { borderRadius: [3, 3, 0, 0] } : undefined,
      // NULL fica sem ponto, e a linha se interrompe: Number(null) daria 0, e um período
      // sem dado viraria "caiu a zero".
      data: rows.map((r) => (r[col] === null || r[col] === undefined ? null : Number(r[col]))),
    }));
    if (pct100) to100(series, rows.length);
  }

  // Referências vão na PRIMEIRA série: o markLine é desenhado uma vez, sobre a
  // grade inteira, e não uma por série.
  const linhas = refs.filter((r) => !r.faixa);
  const faixas = refs.filter((r) => r.faixa);
  // Na bolha o X é eixo de VALOR: a referência se posiciona pelo número (IE = 1),
  // nunca pelo índice de uma categoria — sem catData, posDe devolve o valor.
  const catData = kind === 'scatter' ? undefined : catAxis.data;
  if (refs.length && series.length)
    series[0] = {
      ...series[0],
      ...(linhas.length ? { markLine: markLineOf(linhas, { swap, catData, txt, fmtVal, rank: rankAxis }) } : {}),
      ...(faixas.length ? { markArea: markAreaOf(faixas, { swap, catData, txt }) } : {}),
    };

  // Ticks do eixo de valor em notação compacta ("R$ 50 mi") quando o fmt e a
  // escala pedem — só o EIXO: tooltip e markLine seguem com fmtVal inteiro.
  // Posição (bump) e 100% têm escala própria e ficam de fora.
  if (!pct100 && !rankAxis) {
    const dados =
      kind === 'scatter'
        ? series.flatMap((s) => s.data.map((d) => d.value[1]))
        : stacked
          ? somasEmpilhadas(series)
          : series.flatMap((s) => s.data);
    const extras = [...valoresDasRefs(refs, 'y'), ...(yDomain ? [yDomain.min, yDomain.max] : [])];
    const compacto = compactAxisFormatter(yFmt, topoDoEixo([...dados, ...extras]));
    if (compacto) valAxis.axisLabel = { ...valAxis.axisLabel, formatter: compacto };
  }

  // Bolha: o X também é eixo de VALOR e recebe fmt e título próprios (xFmt,
  // xAxisTitle), como o Y recebe yFmt/yAxisTitle. Sem isso os eixos saíam crus
  // (0,1…0,7, sem nome) enquanto a legenda já trazia o rótulo do país.
  const xFmt = a.xFmt ? String(a.xFmt) : '';
  // Mesmo padrão pt-BR do eixo de valor quando a métrica do X não tem fmt.
  const fmtX = (v) => (xFmt ? formatNumber(Number(v), xFmt) : Number.isFinite(Number(v)) && v !== '' && v !== null ? formatNumber(Number(v)) : v);
  const compactoX =
    kind === 'scatter'
      ? compactAxisFormatter(xFmt, topoDoEixo([...series.flatMap((s) => s.data.map((d) => d.value[0])), ...valoresDasRefs(refs, 'x')]))
      : null;
  const xAxis =
    kind === 'scatter'
      ? {
          type: 'value',
          name: a.xAxisTitle || undefined,
          nameLocation: a.xAxisTitle ? 'middle' : undefined,
          nameGap: a.xAxisTitle ? 30 : undefined,
          axisLabel: { color: txt, formatter: compactoX || ((v) => fmtX(v)) },
          // na bolha 'x' também é eixo de valor: a referência nele também o alcança
          ...alcanceDasRefs(refs, 'x'),
        }
      : swap
        ? valAxis
        : catAxis;
  const yAxis = kind === 'scatter' ? { ...valAxis, max: alcance.max } : swap ? catAxis : valAxis;
  const showLegend = series.length > 1 && !rankAxis;
  // Margem direita do bump: cabe o maior nome encurtado (≈6,5 px por caractere a 11 px).
  const maiorNome = rankAxis ? Math.max(0, ...series.map((s) => encurta(String(s.name || '')).length)) : 0;
  const margemNomes = rankAxis ? Math.min(300, 24 + Math.round(6.5 * maiorNome)) : 0;

  return {
    // Linhas comuns: ordem com contraste. No bump a identificação vem do nome na ponta,
    // e a variedade da paleta (tons claros inclusive) distingue mais linhas do que
    // quatro azuis-marinho em sequência.
    color: kind === 'line' && !rankAxis ? lineColorsOf(palette, dark) : palette,
    backgroundColor: 'transparent',
    title: a.title
      ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } }
      : undefined,
    tooltip:
      kind === 'scatter'
        ? { trigger: 'item', formatter: (p) => bubbleTip(p, a, fmtX, fmtVal) }
        : { trigger: 'axis', valueFormatter: (v) => fmtVal(v) },
    legend: showLegend ? { top: a.title ? 28 : 4, textStyle: { color: txt } } : undefined,
    grid: {
      // Deitado, o espaço que o título do eixo pede é à ESQUERDA (junto dos
      // rótulos de categoria), não embaixo.
      left: swap ? (a.xAxisTitle && !nomeNoTopo ? 168 : 140) : 56,
      // Deitado, o último rótulo do eixo de valor ("150 mi") passa do fim da grade.
      right: rotulos ? 88 : rankAxis ? margemNomes : swap ? 32 : 16,
      // O título do eixo vertical fica no topo do eixo (no bump, no 1º lugar): sem
      // espaço reservado ele saía do quadro, e a bolha ficava sem nome no Y. No bump,
      // também o rótulo horizontal de uma marca de ano fica acima do 1º lugar.
      top:
        (a.title ? 44 : 16) +
        (showLegend ? 24 : 0) +
        (a.yAxisTitle && !swap ? 24 : 0) +
        (nomeNoTopo ? 20 : 0) +
        (rankAxis && linhas.some((r) => r.axis === 'x') ? 18 : 0),
      // O nome do eixo de BAIXO pede espaço: o da categoria em pé, o do valor deitado.
      bottom: (!swap && a.xAxisTitle) || (swap && a.yAxisTitle && !rankAxis) ? 64 : 48,
      containLabel: swap || inclina,
    },
    xAxis,
    yAxis,
    series,
  };
}

// Tooltip da bolha: cada eixo com o próprio rótulo e formato, e o tamanho
// nomeado. O valueFormatter genérico receberia o par [x, y] e imprimiria NaN.
export function bubbleTip(p, a, fmtX, fmtY) {
  const [vx, vy] = Array.isArray(p.value) ? p.value : [p.value, undefined];
  const linhas = [`${a.xAxisTitle || a.x}: ${fmtX(vx)}`, `${a.yAxisTitle || a.y}: ${fmtY(vy)}`];
  if (a.size && p.data && p.data.size !== undefined) {
    const s = a.sizeFmt ? formatNumber(Number(p.data.size), String(a.sizeFmt)) : p.data.size;
    linhas.push(`${a.sizeLabel || a.size}: ${s}`);
  }
  const nome = p.name || p.seriesName || '';
  return (nome ? `<b>${nome}</b><br/>` : '') + linhas.join('<br/>');
}

// Converte séries empilhadas em percentual (cada categoria soma 100).
function to100(series, nCats) {
  for (let c = 0; c < nCats; c++) {
    let sum = 0;
    for (const s of series) sum += Number(s.data[c]) || 0;
    if (sum > 0) for (const s of series) s.data[c] = Math.round(((Number(s.data[c]) || 0) / sum) * 1000) / 10;
  }
}

// ---------------------------------------------------------------------------
// MARCA DE INTERVALO — a forma que faltava para a dispersão.
//
// O catálogo aprendeu a calcular p25/mediana/p75, mas o produto só sabia
// desenhá-los como três colunas de tabela ou três barras lado a lado — que
// mostram três números e escondem a única coisa que importa: a FAIXA onde a
// maioria cai, e onde o centro está dentro dela.
//
// Cada categoria vira uma haste do mínimo ao máximo, com tampas nas pontas e um
// ponto no centro. Uma marca por categoria, não três.
//
// attrs: x (categoria), low, mid, high (colunas), yFmt, title, xAxisTitle, yAxisTitle.
/** Atributos que o RangeChart lê — fonte única para o porte Svelte declarar as props. */
export const RANGE_ATTRS = ['x', 'low', 'mid', 'high', 'yFmt', 'xAxisTitle', 'yAxisTitle', 'title', 'refLine'];

export function buildRangeOption({ rows, attrs, palette, dark }) {
  const a = attrs || {};
  const txt = axisLabelColor(dark);
  const cor = (palette && palette[0]) || '#2c8a4a';
  const yFmt = a.yFmt ? String(a.yFmt) : '';
  const fmtVal = (v) => (yFmt ? formatNumber(Number(v), yFmt) : v);
  const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));

  // [categoria, mínimo, centro, máximo] — encode informa ao ECharts que os três
  // valores entram no domínio do eixo, senão a faixa sai cortada.
  const data = (rows || [])
    .map((r) => [String(r[a.x]), num(r[a.low]), num(r[a.mid]), num(r[a.high])])
    .filter((d) => Number.isFinite(d[1]) && Number.isFinite(d[2]) && Number.isFinite(d[3]));

  return {
    color: palette,
    backgroundColor: 'transparent',
    title: a.title
      ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } }
      : undefined,
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const [cat, lo, mid, hi] = p.value;
        return `${cat}<br/>máximo: <b>${fmtVal(hi)}</b><br/>centro: <b>${fmtVal(mid)}</b><br/>mínimo: <b>${fmtVal(lo)}</b>`;
      },
    },
    // Mesmas regras do BarChart em pé: o nome do eixo de valor no topo, começando
    // na borda esquerda, e o da categoria embaixo, sob os rótulos (inclinados ou não).
    grid: {
      left: 56,
      right: 16,
      top: (a.title ? 44 : 16) + (a.yAxisTitle ? 24 : 0),
      bottom: a.xAxisTitle ? (data.length > 8 ? folgaSobInclinados(data.map((d) => d[0])) + 22 : 64) : 48,
    },
    xAxis: {
      type: 'category',
      name: a.xAxisTitle || undefined,
      nameLocation: a.xAxisTitle ? 'middle' : undefined,
      nameGap: a.xAxisTitle ? (data.length > 8 ? folgaSobInclinados(data.map((d) => d[0])) : 30) : undefined,
      data: data.map((d) => d[0]),
      axisLabel: { color: txt, rotate: data.length > 8 ? 30 : 0 },
    },
    yAxis: {
      type: 'value',
      name: a.yAxisTitle || undefined,
      ...(a.yAxisTitle ? { nameTextStyle: { align: 'left', padding: [0, 0, 0, -44] } } : {}),
      // mesma notação compacta do BarChart/LineChart; o tooltip segue inteiro
      axisLabel: {
        color: txt,
        formatter:
          compactAxisFormatter(yFmt, topoDoEixo([...data.flatMap((d) => d.slice(1)), ...valoresDasRefs(refsOf(a.refLine, rows || []), 'y')])) ||
          (yFmt ? (v) => fmtVal(v) : undefined),
      },
      ...alcanceDasRefs(refsOf(a.refLine, rows || []), 'y'),
    },
    series: [
      {
        type: 'custom',
        encode: { x: 0, y: [1, 2, 3] },
        data,
        // mesma semântica do BarChart/LineChart: 'y' = eixo de valor
        markLine: (() => {
          const refs = refsOf(a.refLine, rows || []).filter((r) => !r.faixa);
          return refs.length ? markLineOf(refs, { swap: false, catData: data.map((d) => d[0]), txt, fmtVal }) : undefined;
        })(),
        markArea: (() => {
          const refs = refsOf(a.refLine, rows || []).filter((r) => r.faixa);
          return refs.length ? markAreaOf(refs, { swap: false, catData: data.map((d) => d[0]), txt }) : undefined;
        })(),
        renderItem: (params, api) => {
          const i = api.value(0);
          const pLo = api.coord([i, api.value(1)]);
          const pMid = api.coord([i, api.value(2)]);
          const pHi = api.coord([i, api.value(3)]);
          // tampa proporcional à faixa da categoria, com limites legíveis
          const cap = Math.max(5, Math.min(16, (api.size([1, 0])[0] || 20) * 0.26));
          const haste = { stroke: cor, lineWidth: 2 };
          return {
            type: 'group',
            children: [
              { type: 'line', shape: { x1: pLo[0], y1: pLo[1], x2: pHi[0], y2: pHi[1] }, style: haste },
              { type: 'line', shape: { x1: pLo[0] - cap, y1: pLo[1], x2: pLo[0] + cap, y2: pLo[1] }, style: haste },
              { type: 'line', shape: { x1: pHi[0] - cap, y1: pHi[1], x2: pHi[0] + cap, y2: pHi[1] }, style: haste },
              { type: 'circle', shape: { cx: pMid[0], cy: pMid[1], r: 4.5 }, style: { fill: cor } },
            ],
          };
        },
      },
    ],
  };
}


// ---------------------------------------------------------------------------
// HALTERES — quanto cada um mudou entre DOIS pontos (SPEC_halteres.md).
//
// Duas formas de entrada, uma marca:
//   A) uma linha por entidade, com as colunas `start` e `end` (dotação × pago);
//   B) uma linha por entidade × período (`y` + `series`): o MENOR período é o
//      início e o MAIOR é o fim — o pivô é aqui porque os períodos são valores
//      do dado, que o compilador não conhece.
// Deitado: entidades no eixo vertical, ordenadas pela variação (maior ganho no
// topo), salvo sort=query (o bloco ordenou pela dimensão). Lado ausente é
// LACUNA: desenha só o ponto que existe, nunca zero.
//
// attrs: x (entidade), start, end (forma A) | y, series (forma B), startLabel,
//   endLabel, yFmt, sort, title, xAxisTitle (entidades), yAxisTitle (valor), height.
/** Atributos que o DumbbellChart lê — fonte única para o porte Svelte declarar as props. */
export const DUMBBELL_ATTRS = ['x', 'start', 'end', 'y', 'series', 'startLabel', 'endLabel', 'yFmt', 'sort', 'title', 'xAxisTitle', 'yAxisTitle', 'height'];

const numOuNaN = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
// Ordem dos períodos: numérica quando dá (ano, Date), senão a do texto (ISO).
const comparaTempo = (p, q) => {
  const a = Number(p);
  const b = Number(q);
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  return String(p) < String(q) ? -1 : String(p) > String(q) ? 1 : 0;
};
const rotuloTempo = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));
const completa = (l) => Number.isFinite(l.ini) && Number.isFinite(l.fim);

/** Uma linha {cat, ini, fim} por entidade, já na ordem de desenho, e os rótulos das pontas. */
export function dumbbellLinhas(rows, attrs) {
  const a = attrs || {};
  const ordem = [];
  const porCat = new Map();
  const linha = (cat) => {
    if (!porCat.has(cat)) {
      const l = { cat, ini: NaN, fim: NaN };
      porCat.set(cat, l);
      ordem.push(l);
    }
    return porCat.get(cat);
  };
  let startLabel = a.startLabel ? String(a.startLabel) : '';
  let endLabel = a.endLabel ? String(a.endLabel) : '';
  let periodos = 0;
  if (a.series) {
    const vistos = new Map();
    for (const r of rows || []) {
      const v = r[a.series];
      if (v !== null && v !== undefined && !vistos.has(String(v))) vistos.set(String(v), v);
    }
    const ps = [...vistos.values()].sort(comparaTempo);
    periodos = ps.length;
    const kIni = ps.length ? String(ps[0]) : null;
    const kFim = ps.length > 1 ? String(ps[ps.length - 1]) : null;
    for (const r of rows || []) {
      const k = String(r[a.series]);
      if (k !== kIni && k !== kFim) continue; // períodos do meio: o aviso do build manda para graph.line
      const l = linha(String(r[a.x]));
      if (k === kIni) l.ini = numOuNaN(r[a.y]);
      else l.fim = numOuNaN(r[a.y]);
    }
    startLabel = startLabel || (ps.length ? rotuloTempo(ps[0]) : 'início');
    endLabel = endLabel || (ps.length > 1 ? rotuloTempo(ps[ps.length - 1]) : 'fim');
  } else {
    for (const r of rows || []) {
      const l = linha(String(r[a.x]));
      l.ini = numOuNaN(r[a.start]);
      l.fim = numOuNaN(r[a.end]);
    }
    startLabel = startLabel || String(a.start || 'início');
    endLabel = endLabel || String(a.end || 'fim');
  }
  // entidade sem nenhum dos dois lados não tem o que desenhar
  const comDado = ordem.filter((l) => Number.isFinite(l.ini) || Number.isFinite(l.fim));
  const linhas =
    String(a.sort || '') === 'query'
      ? comDado
      : [
          // sort é estável: empate mantém a ordem da query
          ...comDado.filter(completa).sort((p, q) => q.fim - q.ini - (p.fim - p.ini)),
          ...comDado.filter((l) => !completa(l)),
        ];
  return { linhas, startLabel, endLabel, periodos };
}

/** Altura que acomoda uma linha por entidade, a legenda e os nomes dos eixos. */
export function dumbbellHeight(rows, attrs) {
  const a = attrs || {};
  if (a.height) return Number(a.height);
  const n = dumbbellLinhas(rows || [], a).linhas.length;
  return Math.max(240, 96 + n * 24) + (a.xAxisTitle ? 20 : 0) + (a.yAxisTitle ? 20 : 0);
}

function dumbbellTip(l, startLabel, endLabel, fmtVal) {
  const linhas = [`<b>${l.cat}</b>`];
  linhas.push(`${startLabel}: ${Number.isFinite(l.ini) ? `<b>${fmtVal(l.ini)}</b>` : 'sem dado'}`);
  linhas.push(`${endLabel}: ${Number.isFinite(l.fim) ? `<b>${fmtVal(l.fim)}</b>` : 'sem dado'}`);
  if (completa(l)) {
    const d = l.fim - l.ini;
    let v = `variação: <b>${d > 0 ? '+' : ''}${fmtVal(d)}</b>`;
    // % só com base diferente de zero; sobre o módulo, para o sinal seguir a direção
    if (l.ini !== 0) {
      const pct = (d / Math.abs(l.ini)) * 100;
      v += ` (${pct > 0 ? '+' : ''}${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)`;
    }
    linhas.push(v);
  }
  return linhas.join('<br/>');
}

export function buildDumbbellOption({ rows, attrs, palette, dark }) {
  const a = attrs || {};
  const txt = axisLabelColor(dark);
  const cor = (palette && palette[0]) || '#1351b4';
  const cinza = dark ? '#9ca3af' : '#8a8f98';
  const haste = dark ? '#4b5563' : '#cfd4dc';
  const yFmt = a.yFmt ? String(a.yFmt) : '';
  const fmtVal = (v) => (yFmt ? formatNumber(Number(v), yFmt) : String(v));
  const { linhas, startLabel, endLabel } = dumbbellLinhas(rows || [], a);
  const porCat = new Map(linhas.map((l) => [l.cat, l]));
  const valores = linhas.flatMap((l) => [l.ini, l.fim]).filter(Number.isFinite);
  // '-' é o "vazio" do ECharts: mantém o ponto alinhado com a sua linha sem desenhá-lo
  const pontos = (campo) => linhas.map((l) => (Number.isFinite(l[campo]) ? [l[campo], l.cat] : ['-', l.cat]));

  return {
    color: [cinza, cor],
    backgroundColor: 'transparent',
    title: a.title
      ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } }
      : undefined,
    // a legenda É a leitura da direção: ○ início → ● fim
    legend: { top: a.title ? 28 : 4, data: [startLabel, endLabel], textStyle: { color: txt } },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps) => {
        const p = Array.isArray(ps) ? ps[0] : ps;
        const l = p && porCat.get(String(p.axisValue ?? p.name));
        return l ? dumbbellTip(l, startLabel, endLabel, fmtVal) : '';
      },
    },
    grid: {
      left: 8,
      right: 32,
      top: (a.title ? 44 : 16) + 24 + (a.xAxisTitle ? 20 : 0),
      bottom: a.yAxisTitle ? 56 : 28,
      containLabel: true,
    },
    // Como no Evidence, xAxisTitle nomeia o eixo da coluna x (as entidades) e
    // yAxisTitle o do valor, mesmo deitado: quem troca os eixos de lugar é o motor.
    yAxis: {
      type: 'category',
      inverse: true, // a 1ª linha (maior ganho) no topo
      data: linhas.map((l) => l.cat),
      name: a.xAxisTitle || undefined,
      // Eixo invertido: o "início" é o topo. Em 'end' o nome caía embaixo, em
      // cima dos números do eixo de valor. No topo, sobre a coluna de rótulos,
      // como o cabeçalho de uma coluna de tabela (mesma regra da barra deitada).
      ...(a.xAxisTitle ? { nameLocation: 'start', nameGap: 10, nameTextStyle: { align: 'right' } } : {}),
      axisTick: { show: false },
      axisLabel: { color: txt, formatter: (v) => encurta(String(v)) },
    },
    xAxis: {
      type: 'value',
      // Compara a POSIÇÃO de dois pontos, não o comprimento a partir da base:
      // o zero não precisa estar no eixo (forçá-lo achataria as hastes).
      scale: true,
      name: a.yAxisTitle || undefined,
      ...(a.yAxisTitle ? { nameLocation: 'middle', nameGap: 30 } : {}),
      // Rótulo monetário é largo: com o passo padrão, "R$ 10 mil" encostava em
      // "R$ 11 mil" numa coluna de ~580 px. Menos divisões; hideOverlap de reserva.
      splitNumber: 4,
      axisLabel: { color: txt, hideOverlap: true, formatter: compactAxisFormatter(yFmt, topoDoEixo(valores)) || (yFmt ? (v) => fmtVal(v) : undefined) },
    },
    series: [
      {
        type: 'custom',
        name: 'variação',
        silent: true,
        z: 1,
        encode: { x: [1, 2], y: 0 },
        data: linhas.filter(completa).map((l) => [l.cat, l.ini, l.fim]),
        renderItem: (params, api) => {
          const p1 = api.coord([api.value(1), api.value(0)]);
          const p2 = api.coord([api.value(2), api.value(0)]);
          return { type: 'line', shape: { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] }, style: { stroke: haste, lineWidth: 3 } };
        },
      },
      {
        type: 'scatter',
        name: startLabel,
        z: 3,
        symbolSize: 11,
        data: pontos('ini'),
        itemStyle: { color: dark ? '#111827' : '#ffffff', borderColor: cinza, borderWidth: 2 },
      },
      { type: 'scatter', name: endLabel, z: 3, symbolSize: 11, data: pontos('fim'), itemStyle: { color: cor } },
    ],
  };
}

// ---------------------------------------------------------------------------
// TREEMAP — composição: quanto cada parte representa do todo.
//
// Consome a MESMA tabela de contingência dos outros estilos: 1 dimensão (lista
// plana) ou 2 (a 2ª aninha dentro da 1ª). Sem SQL novo.
//
// attrs: x (dimensão externa), inner (dimensão aninhada, opcional),
//   y (métrica), yFmt, title.
/** Atributos que o Treemap lê — fonte única para o porte Svelte declarar as props. */
export const TREEMAP_ATTRS = ['x', 'inner', 'y', 'yFmt', 'title'];

export function buildTreemapOption({ rows, attrs, palette, dark }) {
  const a = attrs || {};
  rows = rows || [];
  const txt = axisLabelColor(dark);
  const yFmt = a.yFmt ? String(a.yFmt) : '';
  const fmtVal = (v) => (yFmt ? formatNumber(Number(v), yFmt) : Number(v).toLocaleString('pt-BR'));

  // Valor negativo NÃO tem área: um retângulo não representa sinal, e desenhá-lo
  // do mesmo tamanho de um positivo seria mentira gráfica. Some — e é por isso
  // que o `breaks` manda usar barra quando a métrica pode ser negativa.
  const val = (r) => Number(r[a.y]);
  const positivos = rows.filter((r) => Number.isFinite(val(r)) && val(r) > 0);

  // A cor de cada retângulo de 1º nível é FIXADA aqui, na ordem das linhas (a do
  // `order` do bloco), e o texto escolhe branco ou escuro pelo contraste com ela:
  // rótulo branco fixo sumia nos tons claros da paleta (#adcdff).
  //
  // Aninhado, a cor é do GRUPO e vale igual para todos os filhos dele; o que
  // separa um filho do outro é a borda da cor da superfície. Antes os filhos
  // variavam pelo `colorSaturation` do ECharts — que, apesar do nome, mexe na
  // LUMINOSIDADE: todo filho saía num azul vivo fora da paleta, qualquer que
  // fosse a cor do grupo, e o texto calculado para o grupo perdia o contraste.
  const cores = palette && palette.length ? palette : null;
  const superficie = dark ? '#11151c' : '#fff';
  const pinta = (i) => {
    if (!cores) return {};
    const cor = cores[i % cores.length];
    const texto = contrastRatio(cor, '#ffffff') >= contrastRatio(cor, '#1d1d20') ? '#fff' : '#1d1d20';
    return { itemStyle: { color: cor }, label: { color: texto } };
  };
  let data;
  if (a.inner) {
    const grupos = new Map();
    for (const r of positivos) {
      const pai = String(r[a.x] ?? '');
      if (!grupos.has(pai)) grupos.set(pai, []);
      grupos.get(pai).push({ name: String(r[a.inner] ?? ''), value: val(r) });
    }
    data = [...grupos].map(([name, children], i) => {
      const p = pinta(i);
      if (!p.itemStyle) return { name, children };
      const cor = p.itemStyle.color;
      // Grupo de um filho só vira retângulo simples: a faixa de título repetiria
      // o nome e comeria a altura do único filho (o Brasil saía uma tira de 6px).
      if (children.length === 1) {
        const [c] = children;
        return { ...c, name: c.name === name ? name : name + ' · ' + c.name, itemStyle: { color: cor, borderColor: cor }, label: p.label };
      }
      return {
        name,
        // borderColor do grupo = a faixa do título e a moldura: na cor do grupo,
        // com o texto no mesmo contraste (cinza de eixo sobre azul escuro não se lia).
        itemStyle: { color: cor, borderColor: cor },
        upperLabel: { color: p.label.color },
        children: children.map((c) => ({ ...c, itemStyle: { color: cor, borderColor: superficie }, label: p.label })),
      };
    });
  } else {
    data = positivos.map((r, i) => ({ name: String(r[a.x] ?? ''), value: val(r), ...pinta(i) }));
  }

  return {
    color: palette,
    backgroundColor: 'transparent',
    title: a.title ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } } : undefined,
    tooltip: { formatter: (p) => `${p.name}: ${fmtVal(p.value)}` },
    series: [
      {
        type: 'treemap',
        roam: false,
        // O treemap do ECharts navega ao clique e mostra trilha no topo. Num
        // relatório isso é estado escondido: quem lê o snapshot impresso não vê
        // o mesmo que quem clicou.
        breadcrumb: { show: false },
        nodeClick: false,
        label: { show: true, formatter: (p) => `${p.name}\n${fmtVal(p.value)}`, color: '#fff', fontSize: 11 },
        upperLabel: a.inner ? { show: true, height: 20, color: txt, fontSize: 11 } : undefined,
        // levels[0] é a RAIZ (o gap dela separa os grupos), [1] os grupos, [2] os
        // filhos. Sem paleta, o aninhado mantém a variação antiga do ECharts.
        levels: a.inner
          ? cores
            ? [
                { itemStyle: { borderColor: superficie, borderWidth: 3, gapWidth: 3 } },
                { itemStyle: { borderWidth: 2, gapWidth: 0 } },
                { itemStyle: { borderWidth: 1 } },
              ]
            : [
                { itemStyle: { borderColor: superficie, borderWidth: 3, gapWidth: 3 } },
                { colorSaturation: [0.35, 0.6], itemStyle: { borderWidth: 1, gapWidth: 1, borderColorSaturation: 0.5 } },
              ]
          : [{ itemStyle: { borderColor: superficie, borderWidth: 2, gapWidth: 2 } }],
        data,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// HEATMAP — onde a intensidade se concentra numa matriz linhas × colunas.
//
// attrs: x (coluna), y (linha), value (a cor), valueFmt?, refLine? e xSort?.
// A escala vem da `reference` do bloco, sem chave nova:
//   - um VALOR é o centro de uma escala divergente (branco no centro, azul
//     abaixo, vermelho acima) — o 1 de um quociente locacional (LQ);
//   - um PAR é o domínio da cor: fora dele a cor satura (o "saturado em 3").
// Sem referência, a escala é sequencial: do branco ao 1º tom da paleta.
// xSort=diagonal põe cada coluna na linha em que ela atinge o máximo: com as
// linhas agrupadas, os blocos de cor se alinham numa diagonal legível.
export const HEATMAP_DIVERGENTE = ['#2166AC', '#FFFFFF', '#B2182B'];

const hexRgb = (h) => {
  const s = String(h).replace('#', '');
  const t = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16));
};
const rgbHex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** Cor do valor v numa escala linear por trechos: stops [[valor, cor], …] crescentes. */
export function corNaEscala(v, stops) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i];
    if (v <= v1) {
      const [v0, c0] = stops[i - 1];
      const t = v1 === v0 ? 1 : (v - v0) / (v1 - v0);
      const a = hexRgb(c0);
      const b = hexRgb(c1);
      return rgbHex(a.map((x, k) => x + (b[k] - x) * t));
    }
  }
  return stops[stops.length - 1][1];
}

/** Ordem das linhas e colunas (a das linhas é a dos dados). */
function heatmapEixos(rows, a) {
  const ys = [...new Set(rows.map((r) => String(r[a.y] ?? '')))];
  let xs = [...new Set(rows.map((r) => String(r[a.x] ?? '')))];
  if (String(a.xSort) === 'diagonal') {
    const yi = new Map(ys.map((y, i) => [y, i]));
    const pico = new Map(); // coluna -> [linha do máximo, máximo]
    for (const r of rows) {
      const v = Number(r[a.value]);
      if (!Number.isFinite(v)) continue;
      const x = String(r[a.x] ?? '');
      const p = pico.get(x);
      if (!p || v > p[1]) pico.set(x, [yi.get(String(r[a.y] ?? '')), v]);
    }
    const pos = new Map(xs.map((x, i) => [x, i]));
    xs = [...xs].sort((p, q) => {
      const a1 = pico.get(p) || [Infinity, 0];
      const b1 = pico.get(q) || [Infinity, 0];
      return a1[0] - b1[0] || b1[1] - a1[1] || pos.get(p) - pos.get(q);
    });
  }
  return { xs, ys };
}

// Faixas que os nomes dos eixos ocupam no mapa de calor (px): o das linhas em
// cima da coluna de rótulos, o das colunas embaixo da matriz.
const HEATMAP_NOME_Y = 16;
const HEATMAP_NOME_X = 24;

/** Altura que acomoda as linhas, os rótulos deitados das colunas e a legenda. */
export function heatmapHeight(rows, attrs) {
  const a = attrs || {};
  if (a.height) return Number(a.height);
  const { xs, ys } = heatmapEixos(rows || [], a);
  const celula = ys.length > 40 ? 12 : 18;
  const rotulo = xs.length > 12 ? Math.min(220, 6.5 * Math.max(0, ...xs.map((x) => x.length))) : 30;
  // os nomes dos eixos ocupam uma faixa própria, em cima e embaixo da matriz
  const nomes = (a.yAxisTitle ? HEATMAP_NOME_Y : 0) + (a.xAxisTitle ? HEATMAP_NOME_X : 0);
  const margens = a.margin ? HEATMAP_MARGEM_TOPO + HEATMAP_MARGEM_GAP : 0;
  return Math.max(240, 60 + ys.length * celula + rotulo) + nomes + margens;
}

// BARRAS NAS MARGENS (attr `margin`, a 2ª métrica do bloco): o total de cada
// coluna em cima da matriz e o de cada linha à direita. Resolvem o defeito do
// mapa de calor — a cor mostra o PERFIL (uma taxa) e esconde o TAMANHO de cada
// linha e coluna; a margem devolve o tamanho sem misturar as duas leituras.
// Os totais são SOMAS das células, então a métrica da margem tem de ser aditiva
// (sum/count) — quem confere é o reportPlan, que tem o catálogo.
const HEATMAP_MARGEM_TOPO = 64; // altura das barras das colunas
const HEATMAP_MARGEM_GAP = 6;
const HEATMAP_MARGEM_DIR = 72; // largura das barras das linhas
const HEATMAP_MARGEM_ROTULO = 52; // folga à direita para o número da barra

/** Totais da margem por linha e por coluna (soma das células; nulo não conta). */
export function heatmapMargens(rows, attrs) {
  const a = attrs || {};
  const porLinha = new Map();
  const porColuna = new Map();
  for (const r of rows || []) {
    const v = Number(r[a.margin]);
    if (r[a.margin] === null || r[a.margin] === undefined || !Number.isFinite(v)) continue;
    const y = String(r[a.y] ?? '');
    const x = String(r[a.x] ?? '');
    porLinha.set(y, (porLinha.get(y) || 0) + v);
    porColuna.set(x, (porColuna.get(x) || 0) + v);
  }
  return { porLinha, porColuna };
}

/**
 * Acrescenta as duas grades das margens à opção do mapa de calor. Com três
 * grades a matriz não pode usar containLabel (as barras de cima precisam da
 * MESMA borda esquerda que ela): as folgas dos rótulos são estimadas e os
 * rótulos das linhas cortados com reticência na largura reservada.
 */
function comMargens(opcao, { rows, a, xs, ys, txt, dark }) {
  const { porLinha, porColuna } = heatmapMargens(rows, a);
  const mf = a.marginFmt ? String(a.marginFmt) : '';
  const fmtM = (v) => (mf ? formatNumber(Number(v), mf) : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
  const totLin = ys.map((y) => porLinha.get(y) ?? 0);
  const totCol = xs.map((x) => porColuna.get(x) ?? 0);
  const compacto = compactAxisFormatter(mf, topoDoEixo([...totLin, ...totCol])) || fmtM;
  const pxLinha = ys.length > 40 ? 5.4 : 6.4; // ≈ px por caractere na fonte dos rótulos das linhas
  const esquerda = 16 + Math.min(240, Math.ceil(pxLinha * Math.max(1, ...ys.map((y) => y.length))));
  const rot = opcao.xAxis.axisLabel.rotate;
  const maiorX = Math.max(1, ...xs.map((x) => x.length));
  const embaixo = (rot === 90 ? Math.min(220, 6 * maiorX) : rot ? Math.min(160, 3.3 * maiorX + 16) : 24) + 8 + (a.xAxisTitle ? HEATMAP_NOME_X : 0);
  const topoBarras = opcao.grid.top;
  const topoMatriz = topoBarras + HEATMAP_MARGEM_TOPO + HEATMAP_MARGEM_GAP;
  const direita = 8 + HEATMAP_MARGEM_ROTULO + HEATMAP_MARGEM_DIR + HEATMAP_MARGEM_GAP;
  const cinza = dark ? '#6b7280' : '#aab3bf';
  const comNumero = (n) => n <= 30;
  const graphic = (opcao.graphic || []).map((g) =>
    // o nome das linhas fica logo acima dos rótulos delas, agora abaixo das barras de cima
    a.yAxisTitle && g.style && g.style.text === String(a.yAxisTitle) ? { ...g, top: topoMatriz - 18 } : g,
  );
  // cabeçalho da coluna de totais: diz o que as barras somam
  graphic.push({
    type: 'text',
    right: 8,
    top: topoMatriz - 18,
    style: { text: a.marginLabel ? `Total · ${a.marginLabel}` : 'Total', fill: txt, fontSize: 11, width: HEATMAP_MARGEM_DIR + HEATMAP_MARGEM_ROTULO, overflow: 'truncate', align: 'right' },
  });
  const tipMargem = (nome, v) => `${nome}<br/>${a.marginLabel || 'Total'}: <b>${fmtM(v)}</b>`;
  return {
    ...opcao,
    tooltip: {
      formatter: (p) =>
        p.seriesIndex === 0 ? opcao.tooltip.formatter(p) : p.seriesIndex === 1 ? tipMargem(xs[p.dataIndex], p.value) : tipMargem(ys[p.dataIndex], p.value),
    },
    graphic,
    // sem seriesIndex o visualMap pinta (e esconde, fora do domínio) as barras também
    visualMap: { ...opcao.visualMap, seriesIndex: 0 },
    grid: [
      { left: esquerda, right: direita, top: topoMatriz, bottom: embaixo },
      { left: esquerda, right: direita, top: topoBarras, height: HEATMAP_MARGEM_TOPO },
      { right: 8 + HEATMAP_MARGEM_ROTULO, width: HEATMAP_MARGEM_DIR, top: topoMatriz, bottom: embaixo },
    ],
    xAxis: [
      { ...opcao.xAxis, gridIndex: 0 },
      { type: 'category', gridIndex: 1, data: xs, show: false },
      { type: 'value', gridIndex: 2, show: false, min: 0 },
    ],
    yAxis: [
      { ...opcao.yAxis, gridIndex: 0, axisLabel: { ...opcao.yAxis.axisLabel, width: esquerda - 16, overflow: 'truncate' } },
      { type: 'value', gridIndex: 1, show: false, min: 0 },
      { type: 'category', gridIndex: 2, data: ys, inverse: true, show: false },
    ],
    series: [
      { ...opcao.series[0], xAxisIndex: 0, yAxisIndex: 0 },
      {
        type: 'bar',
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: totCol,
        barCategoryGap: '20%',
        itemStyle: { color: cinza },
        label: comNumero(xs.length) ? { show: true, position: 'top', fontSize: 9, color: txt, formatter: (p) => compacto(p.value) } : { show: false },
      },
      {
        type: 'bar',
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: totLin,
        barCategoryGap: '20%',
        itemStyle: { color: cinza },
        label: comNumero(ys.length) ? { show: true, position: 'right', fontSize: 9, color: txt, formatter: (p) => compacto(p.value) } : { show: false },
      },
    ],
  };
}

export function buildHeatmapOption({ rows, attrs, palette, dark }) {
  const a = attrs || {};
  rows = rows || [];
  const txt = axisLabelColor(dark);
  const vf = a.valueFmt ? String(a.valueFmt) : '';
  const fmtV = (v) => (vf ? formatNumber(Number(v), vf) : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
  const { xs, ys } = heatmapEixos(rows, a);
  const xi = new Map(xs.map((x, i) => [x, i]));
  const yi = new Map(ys.map((y, i) => [y, i]));
  const valores = rows.map((r) => Number(r[a.value])).filter((v) => Number.isFinite(v));
  const refs = refsOf(a.refLine, rows);
  const centro = refs.find((r) => !r.faixa);
  const faixa = refs.find((r) => r.faixa);
  const vmin = valores.length ? Math.min(...valores) : 0;
  const vmax = valores.length ? Math.max(...valores) : 1;
  let lo = faixa ? faixa.de : Math.min(0, vmin);
  let hi = faixa ? faixa.ate : vmax;
  if (centro) {
    // o centro precisa estar DENTRO do domínio, senão um dos lados some
    if (!(lo < centro.value)) lo = Math.min(vmin, centro.value - 1);
    if (!(hi > centro.value)) hi = Math.max(vmax, centro.value + 1);
  }
  if (hi === lo) hi = lo + 1;
  const meio = dark ? '#1f2430' : '#FFFFFF';
  const stops = centro
    ? [[lo, HEATMAP_DIVERGENTE[0]], [centro.value, meio], [hi, HEATMAP_DIVERGENTE[2]]]
    : [[lo, dark ? '#1f2430' : '#FFFFFF'], [hi, (palette && palette[0]) || '#1351b4']];
  // A legenda contínua do ECharts interpola em passos IGUAIS: amostrar a escala
  // por trechos em 21 pontos reproduz o centro fora do meio (0 · 1 · 3).
  const amostras = Array.from({ length: 21 }, (_, i) => corNaEscala(lo + ((hi - lo) * i) / 20, stops));
  const clamp = (v) => Math.max(lo, Math.min(hi, v));
  const data = rows
    .filter((r) => Number.isFinite(Number(r[a.value])))
    .map((r) => {
      const v = Number(r[a.value]);
      // a COR satura no domínio; o número do tooltip é o verdadeiro
      return { value: [xi.get(String(r[a.x] ?? '')), yi.get(String(r[a.y] ?? '')), clamp(v)], real: v };
    });
  const muitasCol = xs.length > 12;
  const comRotuloNaCelula = xs.length * ys.length <= 150;
  const opcao = {
    backgroundColor: 'transparent',
    title: a.title ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } } : undefined,
    tooltip: {
      formatter: (p) => `${ys[p.value[1]]} · ${xs[p.value[0]]}<br/><b>${fmtV(p.data.real)}</b>`,
    },
    grid: {
      left: 8,
      right: 16,
      top: (a.title ? 64 : 40) + (a.yAxisTitle ? HEATMAP_NOME_Y : 0),
      bottom: 8 + (a.xAxisTitle ? HEATMAP_NOME_X : 0),
      containLabel: true,
    },
    xAxis: {
      type: 'category',
      data: xs,
      position: 'bottom',
      splitArea: { show: false },
      axisTick: { show: false },
      axisLabel: { color: txt, interval: 0, rotate: muitasCol ? 90 : xs.length > 6 ? 30 : 0, fontSize: muitasCol ? 10 : 11 },
    },
    yAxis: {
      type: 'category',
      data: ys,
      inverse: true, // 1ª linha dos dados no TOPO, como numa tabela
      axisTick: { show: false },
      axisLabel: { color: txt, interval: 0, fontSize: ys.length > 40 ? 9 : 11 },
    },
    visualMap: {
      type: 'continuous',
      min: lo,
      max: hi,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      top: a.title ? 30 : 4,
      itemHeight: 220,
      itemWidth: 10,
      text: [fmtV(hi) + (vmax > hi ? '+' : ''), fmtV(lo)],
      textStyle: { color: txt, fontSize: 11 },
      inRange: { color: amostras },
    },
    // Os nomes dos eixos são texto solto, e não `name` do eixo: os rótulos das
    // colunas podem estar a 90° e ter qualquer comprimento, e a grade (containLabel)
    // já os mantém acima da faixa reservada embaixo. O nome das linhas fica em cima
    // da coluna de rótulos, como cabeçalho; o das colunas, centrado sob a matriz.
    graphic: (() => {
      const g = [];
      if (centro)
        g.push({ type: 'text', right: 16, top: a.title ? 32 : 6, style: { text: `branco = ${centro.label || fmtV(centro.value)} (${fmtV(centro.value)})`, fill: txt, fontSize: 11 } });
      if (a.yAxisTitle) g.push({ type: 'text', left: 8, top: (a.title ? 64 : 40) - 4, style: { text: String(a.yAxisTitle), fill: txt, fontSize: 12 } });
      if (a.xAxisTitle) g.push({ type: 'text', left: 'center', bottom: 6, style: { text: String(a.xAxisTitle), fill: txt, fontSize: 12 } });
      return g.length ? g : undefined;
    })(),
    series: [
      {
        type: 'heatmap',
        data,
        label: comRotuloNaCelula ? { show: true, fontSize: 10, formatter: (p) => fmtV(p.data.real) } : { show: false },
        itemStyle: { borderColor: dark ? '#11151c' : '#FFFFFF', borderWidth: xs.length * ys.length > 1500 ? 0.5 : 1 },
        emphasis: { itemStyle: { borderColor: txt, borderWidth: 1 } },
      },
    ],
  };
  return a.margin ? comMargens(opcao, { rows, a, xs, ys, txt, dark }) : opcao;
}

// ---------------------------------------------------------------------------
// DENSIDADE 2D — onde MUITOS pontos se concentram em duas medidas.
//
// Consome a grade que compileDensitySql monta no DuckDB (colunas fixas, como o
// histograma): cada linha é uma célula com bordas no espaço desenhado (cx0..cx1,
// cy0..cy1 — log10(1+v) quando log=true), as bordas originais (x_ini..x_fim,
// y_ini..y_fim), a contagem e o N total. Só as células com observação vêm.
//
// A cor é a contagem, em escala de RAIZ: com cauda longa, uma escala linear
// deixa uma célula escura e todo o resto branco. A legenda diz as contagens das
// pontas, não a raiz. O total de observações — e quantas ficaram de fora — é
// escrito no gráfico: o denominador nunca fica implícito.
//
// attrs: xFmt, yFmt, log, xAxisTitle, yAxisTitle, title, height.
/** Atributos que o DensityChart lê — fonte única para o porte Svelte declarar as props. */
export const DENSITY_ATTRS = ['xFmt', 'yFmt', 'log', 'xAxisTitle', 'yAxisTitle', 'title', 'height'];

/** Altura padrão: a grade é quadrada, então a altura acompanha a largura típica. */
export function densityHeight(rows, attrs) {
  const a = attrs || {};
  return a.height ? Number(a.height) : 420;
}

/**
 * Marcas do eixo em escala log1p, dentro do domínio desenhado: 0, 1, 10, 100…;
 * com até duas décadas de domínio, também 2 e 5 de cada década (de 1 a 6
 * atendimentos só a marca "1" cairia no eixo).
 */
function marcasLog(t0, t1) {
  const decadas = Math.log10(1 + Math.pow(10, t1) - 1) - Math.log10(Math.max(1, Math.pow(10, t0) - 1));
  const passos = decadas <= 2 ? [1, 2, 5] : [1];
  const out = [];
  const dentro = (t) => t >= t0 - 1e-9 && t <= t1 + 1e-9;
  if (dentro(0)) out.push(0);
  for (let k = 0; k <= 12; k++)
    for (const p of passos) {
      const t = Math.log10(1 + p * Math.pow(10, k));
      if (dentro(t)) out.push(t);
    }
  return out;
}

export function buildDensityOption({ rows, attrs, palette, dark }) {
  const a = attrs || {};
  rows = rows || [];
  const txt = axisLabelColor(dark);
  const log = String(a.log) === 'true';
  const num = (v) => Number(v);
  const xf = a.xFmt ? String(a.xFmt) : '';
  const yf = a.yFmt ? String(a.yFmt) : '';
  const fmt = (f) => (v) => (f ? formatNumber(Number(v), f) : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
  const fmtX = fmt(xf);
  const fmtY = fmt(yf);
  const celulas = rows
    .map((r) => ({
      cx0: num(r.cx0), cx1: num(r.cx1), cy0: num(r.cy0), cy1: num(r.cy1),
      xi: num(r.x_ini), xf: num(r.x_fim), yi: num(r.y_ini), yf: num(r.y_fim),
      xa: r.x_aberta === true || r.x_aberta === 'true', ya: r.y_aberta === true || r.y_aberta === 'true',
      n: num(r.observacoes),
    }))
    .filter((c) => [c.cx0, c.cx1, c.cy0, c.cy1, c.n].every(Number.isFinite) && c.n > 0);
  const r0 = rows[0] || {};
  const total = num(r0.total_obs) || celulas.reduce((s, c) => s + c.n, 0);
  const semValor = num(r0.sem_valor) || 0;
  const negativos = num(r0.negativos) || 0;
  const maxN = Math.max(1, ...celulas.map((c) => c.n));
  const ext = (k0, k1) => {
    const lo = Math.min(...celulas.map((c) => c[k0]));
    let hi = Math.max(...celulas.map((c) => c[k1]));
    if (!(hi > lo)) hi = lo + 1; // todos no mesmo valor: uma faixa visível
    return [lo, hi];
  };
  const [xlo, xhi] = celulas.length ? ext('cx0', 'cx1') : [0, 1];
  const [ylo, yhi] = celulas.length ? ext('cy0', 'cy1') : [0, 1];
  // Eixos no espaço desenhado; os rótulos voltam ao valor original. No log, as
  // marcas caem em 0, 1, 10, 100… — a escala se lê pelas potências.
  const deVolta = (t) => (log ? Math.pow(10, t) - 1 : t);
  const eixo = (lo, hi, f, nome) => {
    const compacto = compactAxisFormatter(f, topoDoEixo([deVolta(lo), deVolta(hi)]));
    const rotulo = (t) => {
      const v = deVolta(t);
      const r = log ? Math.round(v) : v;
      return compacto ? compacto(r) : fmt(f)(r);
    };
    const marcas = log ? marcasLog(lo, hi) : null;
    return {
      type: 'value',
      min: lo,
      max: hi,
      name: nome ? (log ? `${nome} (escala log)` : nome) : undefined,
      nameLocation: 'middle',
      nameGap: 30,
      splitLine: { show: false },
      // No linear, min e max são as bordas da grade (valores quebrados, "R$ 262,15")
      // e o ECharts os rotularia colados nas marcas redondas: só as redondas ficam.
      axisLabel: {
        color: txt,
        hideOverlap: true,
        formatter: rotulo,
        ...(marcas ? { customValues: marcas } : { showMinLabel: false, showMaxLabel: false }),
      },
      axisTick: marcas ? { customValues: marcas } : undefined,
    };
  };
  const pct = (n) => (total ? ((100 * n) / total).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '0');
  // a célula aberta (a última, a cauda além do p99) diz onde começa e até onde vai
  const faixa = (i, f, aberta, fm) => (aberta ? `${fm(i)} ou mais (até ${fm(f)})` : `${fm(i)} – ${fm(f)}`);
  const fora = [semValor ? `${semValor.toLocaleString('pt-BR')} sem valor` : '', negativos ? `${negativos.toLocaleString('pt-BR')} negativas (escala log)` : '']
    .filter(Boolean)
    .join(' · ');
  const nota = `${total.toLocaleString('pt-BR')} observações${fora ? ` · fora do gráfico: ${fora}` : ''}`;
  const claro = dark ? '#243042' : '#e6eefb';
  return {
    backgroundColor: 'transparent',
    title: a.title ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } } : undefined,
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const c = celulas[p.dataIndex];
        if (!c) return '';
        return [
          `${a.xAxisTitle || 'x'}: ${faixa(c.xi, c.xf, c.xa, fmtX)}`,
          `${a.yAxisTitle || 'y'}: ${faixa(c.yi, c.yf, c.ya, fmtY)}`,
          `<b>${c.n.toLocaleString('pt-BR')}</b> observações (${pct(c.n)}%)`,
        ].join('<br/>');
      },
    },
    visualMap: {
      type: 'continuous',
      seriesIndex: 0,
      dimension: 4,
      min: 1,
      max: Math.max(1.0001, Math.sqrt(maxN)),
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      top: a.title ? 30 : 4,
      itemHeight: 200,
      itemWidth: 10,
      text: [maxN.toLocaleString('pt-BR'), '1'],
      textStyle: { color: txt, fontSize: 11 },
      inRange: { color: [claro, (palette && palette[0]) || '#1351b4'] },
    },
    graphic: [{ type: 'text', right: 16, bottom: 4, style: { text: nota, fill: txt, fontSize: 11 } }],
    grid: { left: 16, right: 24, top: (a.title ? 64 : 40) + 8, bottom: 64, containLabel: true },
    xAxis: eixo(xlo, xhi, xf, a.xAxisTitle),
    yAxis: { ...eixo(ylo, yhi, yf, a.yAxisTitle), nameLocation: 'end', nameGap: 12, nameTextStyle: { align: 'left' } },
    series: [
      {
        type: 'custom',
        encode: { x: [0, 1], y: [2, 3] },
        // [cx0, cx1, cy0, cy1, raiz(n) (a cor), n]
        data: celulas.map((c) => [c.cx0, c.cx1, c.cy0, c.cy1, Math.sqrt(c.n), c.n]),
        renderItem: (params, api) => {
          const p0 = api.coord([api.value(0), api.value(2)]);
          const p1 = api.coord([api.value(1), api.value(3)]);
          const x = Math.min(p0[0], p1[0]);
          const y = Math.min(p0[1], p1[1]);
          return {
            type: 'rect',
            shape: { x, y, width: Math.max(2, Math.abs(p1[0] - p0[0])), height: Math.max(2, Math.abs(p1[1] - p0[1])) },
            style: { fill: api.visual('color'), stroke: dark ? '#11151c' : '#FFFFFF', lineWidth: 0.5 },
          };
        },
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// SANKEY — para onde vai, de onde vem.
//
// 2 dimensões + 1 métrica, e a ORDEM das dimensões é o papel delas: a primeira
// é a origem, a segunda o destino. Mesma convenção de `graph.range` (mínimo ·
// centro · máximo), e evita um mecanismo de papéis só para dizer o óbvio —
// papéis validam contra COLUNAS CRUAS, que não existem no vocabulário do
// catálogo, e prendem o estilo ao wizard manual.
//
// attrs: x (origem), inner (destino), y (métrica), yFmt, title.
export const SANKEY_SEP = String.fromCharCode(0);

export function buildSankeyOption({ rows, attrs, palette, dark }) {
  const a = attrs || {};
  rows = rows || [];
  const txt = axisLabelColor(dark);
  const yFmt = a.yFmt ? String(a.yFmt) : '';
  const fmtVal = (v) => (yFmt ? formatNumber(Number(v), yFmt) : Number(v).toLocaleString('pt-BR'));

  // O sankey do ECharts exige GRAFO ACÍCLICO. Se o mesmo valor aparece na
  // origem e no destino ("Corte" como serviço de entrada e de saída), o nó
  // fecharia ciclo e o gráfico inteiro quebra. Por isso a identidade do nó
  // carrega o LADO; o rótulo mostra só o nome, e o leitor não vê a marca.
  const idDe = (lado, nome) => lado + SANKEY_SEP + nome;
  const nomeDe = (id) => {
    const p = String(id).split(SANKEY_SEP);
    return p.length > 1 ? p[1] : p[0];
  };

  const nos = new Map();
  const links = [];
  for (const r of rows) {
    const o = String(r[a.x] ?? '').trim();
    const d = String(r[a.inner] ?? '').trim();
    const v = Number(r[a.y]);
    // Fluxo sem valor positivo não é fluxo: uma fita de largura zero ocuparia
    // nome nos dois lados sem transportar nada.
    if (!o || !d || !Number.isFinite(v) || v <= 0) continue;
    const io = idDe('0', o);
    const iD = idDe('1', d);
    nos.set(io, { name: io, depth: 0 });
    nos.set(iD, { name: iD, depth: 1 });
    links.push({ source: io, target: iD, value: v });
  }

  return {
    color: palette,
    backgroundColor: 'transparent',
    title: a.title ? { text: a.title, textStyle: { fontSize: 14, fontWeight: 600, color: dark ? '#e5e7eb' : '#1d1d20' } } : undefined,
    tooltip: {
      trigger: 'item',
      formatter: (p) =>
        p.dataType === 'edge'
          ? `${nomeDe(p.data.source)} → ${nomeDe(p.data.target)}: ${fmtVal(p.data.value)}`
          : `${nomeDe(p.name)}: ${fmtVal(p.value)}`,
    },
    series: [
      {
        type: 'sankey',
        emphasis: { focus: 'adjacency' },
        nodeAlign: 'justify',
        label: { formatter: (p) => nomeDe(p.name), color: txt, fontSize: 11 },
        lineStyle: { color: 'gradient', opacity: 0.45, curveness: 0.5 },
        data: [...nos.values()],
        links,
      },
    ],
  };
}
