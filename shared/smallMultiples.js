// Pequenos múltiplos: partição dos grupos + ESCALA COMPARTILHADA.
//
// O estilo `nested` já entregava a metade difícil — UMA query particionada por
// row_number(), sem N+1. Faltava a metade que define a forma: painéis que se
// comparam. Sem domínio comum, cada painel calcula o próprio eixo e uma barra de
// 100 fica do mesmo tamanho de uma de 10 no painel ao lado — a leitura mente.
//
// Vive em shared/ porque o Repeat existe DUAS vezes (React no editor,
// runtime nos publicados). Antes deste módulo a partição estava copiada nos dois
// e a falha de escala também. Uma fonte, dois consumidores.

import { cmpCell } from './format.js';

/**
 * Agrupa as linhas pelas colunas `by`, PRESERVANDO a ordem que veio do SQL
 * (o compilador já emite `order by <pais>, _rn`).
 * @returns {{groups: {key: string, rows: object[]}[], total: number}}
 *          `groups` já cortado em maxGroups; `total` é a contagem antes do corte.
 */
export function partitionBy(rows, by, maxGroups) {
  const cols = (Array.isArray(by) ? by : String(by || '').split(','))
    .map((s) => String(s).trim())
    .filter(Boolean);
  const groups = [];
  const idx = new Map();
  for (const r of rows || []) {
    const key = cols.map((c) => String(r[c])).join(' · ');
    if (!idx.has(key)) {
      idx.set(key, groups.length);
      groups.push({ key, rows: [] });
    }
    groups[idx.get(key)].rows.push(r);
  }
  const lim = Math.max(1, Number(maxGroups) || 50);
  return { groups: groups.slice(0, lim), total: groups.length };
}

/**
 * Domínio Y comum a TODOS os painéis — o que transforma gráficos repetidos em
 * pequenos múltiplos.
 *
 * Barras ancoram no zero (altura é proporção: sem o zero a comparação de
 * tamanhos é falsa). Linhas usam o intervalo dos dados com folga de 5%, porque
 * ali o que se compara é a FORMA da série, e ancorar no zero achataria todas.
 *
 * @returns {{min: number, max: number}|null} null quando não há número algum.
 */
export function sharedDomain(groups, yCols, kind) {
  const cols = (Array.isArray(yCols) ? yCols : [yCols]).filter(Boolean);
  let min = Infinity;
  let max = -Infinity;
  for (const g of groups || []) {
    for (const r of g.rows || []) {
      for (const c of cols) {
        const v = Number(r[c]);
        if (!Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (kind === 'line') {
    const pad = (max - min) * 0.05 || Math.abs(max) * 0.05 || 1;
    return { min: min - pad, max: max + pad };
  }
  return { min: Math.min(0, min), max: max === 0 ? 1 : niceCeil(max) };
}

// Teto "redondo" para o eixo fixo: com `max` explícito o ECharts rotula o próprio
// valor (0,47293473 virava "7293473" cortado na margem). Sobe para o primeiro de
// 1 · 1,5 · 2 · 2,5 · 3 · 4 · 5 · 6 · 8 · 10 vezes a potência de 10 do valor.
export function niceCeil(v) {
  if (!Number.isFinite(v) || v <= 0) return v;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  const passo = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s >= m - 1e-9);
  return passo * p;
}

/** Painéis de gráfico vão em GRADE (varre-se de uma vez); tabela segue empilhada. */
export function isPanelChart(childStyle) {
  return childStyle === 'graph.bar' || childStyle === 'graph.line';
}

/** Altura do painel: menor que um gráfico solto — o ponto é ver muitos juntos. */
export const PANEL_HEIGHT = 156;

/** Atributos que o Repeat lê — fonte única para o porte Svelte declarar as props. */
export const REPEAT_ATTRS = ['by', 'maxGroups', 'childStyle', 'x', 'y', 'refLine'];

/**
 * Tudo o que um renderizador do <Repeat> precisa, calculado num lugar só — o
 * editor, os publicados e o porte Svelte do Evidence só desenham o resultado.
 * Antes, editor e publicados repetiam a conta (e o aviso de corte saía com
 * textos diferentes nos dois).
 *
 * @returns {{childStyle, painel, kind, maxGroups, total, domain,
 *            aviso: string|null, grupos: {key, rows, cols}[]}}
 *   `cols`: colunas da tabela-filha, sem as de partição (`by`) e sem `_rn`.
 */
export function repeatPlan(rows, attrs) {
  const a = attrs || {};
  const by = String(a.by || '').split(',').map((s) => s.trim()).filter(Boolean);
  const maxGroups = Number(a.maxGroups) || 50;
  const childStyle = a.childStyle || 'tabular';
  const painel = isPanelChart(childStyle);
  const kind = childStyle === 'graph.line' ? 'line' : 'bar';
  const { groups, total } = partitionBy(rows, by, maxGroups);
  // Filho LINHA: o eixo é tempo e tem de sair cronológico. O SQL do nested ordena cada
  // grupo por MÉTRICA desc (é o top-N por grupo), o que embaralha a série — 2024 antes de
  // 2017 se o valor for maior. Reordena pelo x aqui, nos dois ambientes, sem tocar no corte.
  if (kind === 'line' && a.x) for (const g of groups) g.rows = [...g.rows].sort((p, q) => cmpCell(p[a.x], q[a.x]));
  const ocultas = new Set([...by, '_rn']);
  return {
    childStyle,
    painel,
    kind,
    maxGroups,
    total,
    // UMA escala para todos os painéis, calculada sobre o que será exibido
    domain: painel ? sharedDomain(groups, a.y, kind) : null,
    aviso: total > maxGroups ? `⚠ ${total} grupos — mostrando os primeiros ${maxGroups} (maxGroups). Filtre ou aumente o limite.` : null,
    grupos: groups.map((g) => ({ key: g.key, rows: g.rows, cols: Object.keys(g.rows[0] || {}).filter((c) => !ocultas.has(c)) })),
  };
}
