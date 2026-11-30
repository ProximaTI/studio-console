// `breaks` VERIFICADOS (SPEC_breaks_verificados.md) — avaliação PURA, sem I/O.
//
// O `check` de cada break mora no registro (viewStyles.js), ao lado do `quando`.
// Aqui ficam: a natureza da métrica (§4), o que medir num bloco, o SQL da
// medição e a avaliação. Quem executa a medição é o servidor (applyReport,
// scripts/audit_breaks.mjs) — este módulo só diz o que medir e o que concluir.
//
// A entrada é o MARCADOR de viewblock da página compilada (D-B3), não o plano:
// o mesmo código serve ao spec-driven, ao wizard e às páginas artesanais.
// Aviso nunca bloqueia nem altera a saída (D-B4).
import { styleById, dimAlias, metricAlias, isTemporalDim } from './viewStyles.js';
import { findViewblocks } from './viewblock.js';
import { parseBlocks } from './parser.js';

/** Vocabulário FECHADO de `check.medir` (D-B1). */
export const MEDIR = ['metricasPlotadas', 'agregacao', 'natureza', 'distinct', 'min', 'interseccao'];

const EXTENSIVAS = new Set(['sum', 'count', 'count_distinct']);
const INTENSIVAS = new Set(['avg', 'median', 'p25', 'p75', 'p90', 'stddev']);
const ORDINAL_RE = /\b(posicao|variacao_posicao)\s*\(/;

/** Há `/` fora de qualquer parêntese? (`x / lag(x) - 1` sim; `acum(a / b)` não) */
function divisaoNoTopo(expr) {
  let prof = 0;
  for (const ch of String(expr)) {
    if (ch === '(') prof++;
    else if (ch === ')') prof--;
    else if (ch === '/' && prof === 0) return true;
  }
  return false;
}

/**
 * Natureza de uma métrica do catálogo (§4):
 *   'extensiva' — soma com o tamanho do grupo: sum, count, count_distinct; derivadas
 *                 acum/movel/lag (e total) herdam da base;
 *   'intensiva' — não cresce com o tamanho: avg, median, p25/p75/p90, stddev; derivada
 *                 com `/` no topo (inclui x / total(x)); qualquer métrica com fmt pct*;
 *   'ordinal'   — posicao/variacao_posicao (não entra em mapa; os checks a ignoram);
 *   null        — sem regra (ex.: min/max, que o §4 não classifica): o check não roda.
 */
export function naturezaMetrica(catalog, nome, _visitados = new Set()) {
  const m = catalog?.metrics?.[nome];
  if (!m || _visitados.has(nome)) return null;
  _visitados.add(nome);
  if (m.derived && ORDINAL_RE.test(m.derived)) return 'ordinal';
  if (/^pct/i.test(String(m.fmt || ''))) return 'intensiva';
  if (m.agg) return EXTENSIVAS.has(m.agg) ? 'extensiva' : INTENSIVAS.has(m.agg) ? 'intensiva' : null;
  if (!m.derived) return null;
  if (divisaoNoTopo(m.derived)) return 'intensiva';
  // Sem divisão no topo: herda das métricas citadas (acum/movel/lag/total e
  // aritmética entre elas). Só concorda se todas tiverem a mesma natureza.
  const citadas = [...new Set(String(m.derived).match(/[A-Za-z_]\w*/g) || [])].filter((w) => catalog.metrics[w] && w !== nome);
  const naturezas = [...new Set(citadas.map((w) => naturezaMetrica(catalog, w, new Set(_visitados))))];
  return naturezas.length === 1 ? naturezas[0] : null;
}

/**
 * A métrica SOMA entre células? Só soma e contagem simples, não derivadas: a
 * soma de taxas, médias ou medianas não é o total de nada, e a contagem
 * distinta conta duas vezes quem aparece em duas células (um autor em duas
 * áreas). Regra única do mapa de calor com margens: o reportPlan a aplica e o
 * resumo do catálogo a mostra ao agente (`somável`).
 */
export function metricaSomavel(catalog, nome) {
  const m = catalog?.metrics?.[nome];
  return !!m && !m.derived && (m.agg === 'sum' || m.agg === 'count');
}

/** Métricas que viram marca: as do bloco menos as que só alimentam referência (`reference[].from`). */
export function metricasPlotadas(vb) {
  const soRef = new Set((vb.reference || []).flatMap((r) => (Array.isArray(r.from) ? r.from : [r.from])).filter(Boolean));
  return (vb.metrics || []).filter((m) => !soRef.has(metricAlias(m)));
}

const cruzamentoSimples = (vb) => (vb.dims || []).length === 2 && (vb.metrics || []).length === 1;

/** Colunas (aliases da saída do bloco) que o `de` do check nomeia. */
function colunasDe(vb, de) {
  const uma = (x) => {
    const dims = vb.dims || [];
    if (x === 'dim0') return dims[0] ? [dimAlias(dims[0])] : [];
    if (x === 'dim1') return dims[1] ? [dimAlias(dims[1])] : [];
    if (x === 'dimTemporal') {
      const t = dims.find((d) => isTemporalDim(d)) || dims[0]; // mesma escolha do compilador do bump
      return t ? [dimAlias(t)] : [];
    }
    // A dimensão que NÃO é o tempo (a entidade). `dim0` não serve: no plano, a
    // primeira dimensão pode ser o ano. Sem dimensão temporal, é a primeira.
    if (x === 'dimCategoria') {
      const t = dims.find((d) => isTemporalDim(d));
      const c = (t && dims.find((d) => d !== t)) || dims[0];
      return c ? [dimAlias(c)] : [];
    }
    // graph.density: o bloco devolve CÉLULAS, não observações; o N vem pronto na
    // coluna total_obs (a mesma em todas as linhas — o `min` dela é o N).
    if (x === 'totalObs') return ['total_obs'];
    if (x === 'nestedParent') return (vb.nested?.parent || []).length ? [vb.nested.parent] : [];
    if (x === 'metric0') {
      const m = metricasPlotadas(vb)[0];
      return m ? [metricAlias(m)] : [];
    }
    return [];
  };
  return Array.isArray(de) ? de.flatMap(uma) : uma(de);
}

/** Os breaks do estilo cujo check se aplica a este bloco (condição `so` atendida). */
function checksDo(vb) {
  const style = styleById(vb.style);
  return (style?.breaks || []).filter((b) => b.check && (b.check.so !== 'cruzamentoSimples' || cruzamentoSimples(vb)));
}

/**
 * O que medir no DADO para os checks deste bloco — null se nenhum check de dado
 * se aplica (o bloco não custa query). Cada item tem uma `chave` que vira coluna
 * do resultado de sqlMedidas.
 */
export function medidasDe(vb) {
  const itens = [];
  for (const b of checksDo(vb).filter((x) => x.check.classe === 'dado')) {
    const cols = colunasDe(vb, b.check.de);
    if (!cols.length) continue;
    const k = itens.length;
    if (b.check.medir === 'distinct') cols.forEach((c, i) => itens.push({ chave: `d${k}_${i}`, tipo: 'distinct', col: c }));
    else if (b.check.medir === 'min') itens.push({ chave: `m${k}`, tipo: 'min', col: cols[0] });
    else if (b.check.medir === 'interseccao' && cols.length === 2) itens.push({ chave: `i${k}`, tipo: 'interseccao', cols });
  }
  // A mesma medida pedida por dois breaks (bar: ~40 → treemap e → tabular) roda uma vez.
  const unicos = [];
  const vistos = new Set();
  for (const it of itens) {
    const assinatura = JSON.stringify([it.tipo, it.col, it.cols]);
    if (vistos.has(assinatura)) continue;
    vistos.add(assinatura);
    unicos.push(it);
  }
  return unicos.length ? unicos : null;
}

const qi = (c) => '"' + String(c).replace(/"/g, '""') + '"';
const expr = (c) => (Array.isArray(c) ? `concat_ws(chr(31), ${c.map(qi).join(', ')})` : qi(c));

/** SQL de UMA query por bloco (§3.2): `n` + só as colunas que os checks pedem. */
export function sqlMedidas(sqlDoBloco, medidas) {
  const cols = ['count(*) as n'];
  for (const it of medidas || []) {
    if (it.tipo === 'distinct') cols.push(`count(distinct ${expr(it.col)}) as ${it.chave}`);
    else if (it.tipo === 'min') cols.push(`min(${qi(it.col)}) as ${it.chave}`);
    else if (it.tipo === 'interseccao')
      cols.push(`(select count(*) from (select ${qi(it.cols[0])} from t intersect select ${qi(it.cols[1])} from t)) as ${it.chave}`);
  }
  return `with t as (\n${String(sqlDoBloco).trim().replace(/;\s*$/, '')}\n)\nselect ${cols.join(', ')}\nfrom t`;
}

/** Valor medido de um check de dado, a partir da linha devolvida por sqlMedidas. */
function valorMedido(vb, check, medidas, linha) {
  const cols = colunasDe(vb, check.de);
  const acha = (tipo, col) => (medidas || []).find((it) => it.tipo === tipo && JSON.stringify(it.col ?? it.cols) === JSON.stringify(col));
  if (check.medir === 'distinct') {
    const vals = cols.map((c) => Number(linha[acha('distinct', c)?.chave]));
    return vals.length ? Math.max(...vals) : null;
  }
  if (check.medir === 'min') {
    const v = linha[acha('min', cols[0])?.chave];
    return v === null || v === undefined ? null : Number(v);
  }
  if (check.medir === 'interseccao') return Number(linha[acha('interseccao', cols)?.chave]);
  return null;
}

function dispara(op, medido, limite) {
  if (medido === null || medido === undefined || Number.isNaN(medido)) return false;
  if (op === '>') return medido > limite;
  if (op === '<') return medido < limite;
  if (op === '=') return medido === limite;
  if (op === 'em') return (Array.isArray(medido) ? medido : [medido]).some((v) => limite.includes(v));
  if (op === 'naoVazia') return medido > 0;
  return false;
}

const textoLimite = (c) => (c.op === 'naoVazia' ? 'vazia' : c.op === 'em' ? c.limite.join(' | ') : `${c.op === '=' ? '' : c.op + ' '}${c.limite}`);

/**
 * Avalia os breaks de UM bloco.
 *   vb      — meta do marcador
 *   linha   — resultado de sqlMedidas (null se o bloco não tem check de dado ou não mediu)
 *   catalog — catálogo semântico da fonte (natureza/agregação); sem ele, os checks
 *             estáticos que dependem do catálogo não rodam
 * Devolve { avisos: [{bloco, estilo, quando, medido, limite, use}], naoVerificado?: motivo }.
 * Amostra vazia (n = 0): os checks de DADO não rodam — nunca falso positivo (§3.4).
 */
export function avaliarBreaks(vb, { medidas = null, linha = null, catalog = null, erroMedicao = null } = {}) {
  const avisos = [];
  let naoVerificado = null;
  const aviso = (b, medido) =>
    avisos.push({ bloco: vb.id, estilo: vb.style, quando: b.quando, medido: String(medido), limite: textoLimite(b.check), use: b.use });

  for (const b of checksDo(vb)) {
    const c = b.check;
    if (c.classe === 'estatico') {
      if (c.medir === 'metricasPlotadas') {
        const n = metricasPlotadas(vb).length;
        if (dispara(c.op, n, c.limite)) aviso(b, `${n} séries`);
      } else if (c.medir === 'agregacao' && catalog) {
        const aggs = metricasPlotadas(vb).map((m) => [m.name, catalog.metrics?.[m.name]?.agg]).filter(([, a]) => a);
        const hit = aggs.filter(([, a]) => c.limite.includes(a));
        if (hit.length) aviso(b, hit.map(([n, a]) => `${n}: ${a}`).join(', '));
      } else if (c.medir === 'natureza' && catalog) {
        const m = metricasPlotadas(vb)[0];
        const nat = m ? naturezaMetrica(catalog, m.name) : null;
        if (nat && dispara(c.op, nat, c.limite)) {
          const def = catalog.metrics[m.name];
          aviso(b, `${nat} (${def.agg || 'derivada: ' + def.derived})`);
        }
      }
      continue;
    }
    // classe 'dado'
    if (erroMedicao) {
      naoVerificado = `medição falhou: ${erroMedicao}`;
      continue;
    }
    if (!linha) continue;
    if (Number(linha.n) === 0) {
      naoVerificado = 'amostra vazia';
      continue;
    }
    const v = valorMedido(vb, c, medidas, linha);
    if (dispara(c.op, v, c.limite)) aviso(b, c.medir === 'interseccao' ? `${v} em comum` : c.medir === 'min' ? `mínimo ${v}` : `${v} distintos`);
  }
  return naoVerificado ? { avisos, naoVerificado } : { avisos };
}

/**
 * Blocos semânticos de UMA página, prontos para verificar: meta do marcador,
 * SQL do fence de `queries[0].name` e o título (## logo acima do marcador).
 * Percorre também viewblocks aninhados.
 */
export function blocosDaPagina(md) {
  const texto = String(md);
  const linhas = texto.split(/\r?\n/);
  const sqlPorNome = new Map();
  const colhe = (bs) => {
    for (const b of bs || []) {
      if (b.type === 'sql') sqlPorNome.set(b.name, b.sql);
      if (b.children) colhe(b.children);
    }
  };
  colhe(parseBlocks(texto));
  const out = [];
  const anda = (nodes) => {
    for (const node of nodes) {
      const meta = node.meta;
      if (meta?.source?.kind === 'semantic' && meta.style) {
        let titulo;
        for (let i = node.openLine - 1; i >= 0; i--) {
          const t = linhas[i].trim();
          if (!t) continue;
          if (t.startsWith('## ')) titulo = t.slice(3).trim();
          break;
        }
        const nome = meta.queries?.[0]?.name || meta.id;
        out.push({ meta, sql: sqlPorNome.get(nome) || null, titulo });
      }
      anda(node.children || []);
    }
  };
  anda(findViewblocks(texto));
  return out;
}
