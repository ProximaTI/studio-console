// `breaks` verificados (SPEC_breaks_verificados.md): o registro declara, o
// breakChecks avalia, o menu do prompt não muda um byte.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DuckDBInstance } from '@duckdb/node-api';
import { STYLES, styleMenuLines } from '../shared/viewStyles.js';
import { PLANNABLE } from '../server/routes/agent.js';
import { MEDIR, naturezaMetrica, medidasDe, sqlMedidas, avaliarBreaks, metricasPlotadas, blocosDaPagina } from '../shared/breakChecks.js';
import { loadCatalogs } from '../server/semantic.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const CAT = loadCatalogs('exemplo').find((m) => m.model === 'comissoes').catalog;

describe('registro (D-B1, D-B2, D-B5)', () => {
  it('D-B5: o menu do prompt sai byte-idêntico ao gravado ANTES dos checks', () => {
    const fixture = fs.readFileSync(path.join(aqui, 'fixtures', 'styleMenu.PLANNABLE.txt'), 'utf8');
    expect(styleMenuLines(PLANNABLE).join('\n') + '\n').toBe(fixture);
  });

  const todos = STYLES.flatMap((s) => (s.breaks || []).map((b) => ({ s, b })));

  it('D-B1: todo break tem check OU naoVerificavel (com motivo) — nunca os dois, nunca nenhum', () => {
    expect(todos.length).toBe(30);
    for (const { s, b } of todos) {
      const tem = [Boolean(b.check), Boolean(b.naoVerificavel)];
      expect(tem.filter(Boolean).length, `${s.id}: ${b.quando}`).toBe(1);
      if (b.naoVerificavel) expect(String(b.naoVerificavel).length, s.id).toBeGreaterThan(10);
      if (b.check) {
        expect(['estatico', 'dado'], s.id).toContain(b.check.classe);
        expect(MEDIR, s.id).toContain(b.check.medir);
      }
    }
  });

  it('D-B2: o ~N do texto é o limite do check (fonte única do número)', () => {
    let vistos = 0;
    for (const { s, b } of todos) {
      const m = String(b.quando).match(/~(\d+)/);
      if (!m) continue;
      vistos++;
      expect(b.check, `${s.id}: "${b.quando}" tem ~${m[1]} mas não tem check`).toBeTruthy();
      expect(b.check.limite, `${s.id}: ~${m[1]} no texto`).toBe(Number(m[1]));
    }
    expect(vistos).toBe(11); // bar ×2, line, bubble, group, sankey, network, nested, heatmap, dumbbell, density
  });
});

describe('natureza da métrica (§4) contra o catálogo do exemplo', () => {
  const esperado = {
    faturamento: 'extensiva',
    comissoes: 'extensiva',
    ticket_medio: 'intensiva',
    margem_comissao: 'intensiva',
    pct_faturamento: 'intensiva',
    faturamento_yoy: 'intensiva',
    faturamento_acum: 'extensiva',
    faturamento_movel: 'extensiva',
  };
  for (const [nome, nat] of Object.entries(esperado)) {
    it(`${nome} → ${nat}`, () => expect(naturezaMetrica(CAT, nome)).toBe(nat));
  }
  it('posicao/variacao_posicao são ordinais; métrica inexistente, null', () => {
    expect(naturezaMetrica(CAT, 'posicao_unidade')).toBe('ordinal');
    expect(naturezaMetrica(CAT, 'subiu_caiu')).toBe('ordinal');
    expect(naturezaMetrica(CAT, 'nao_existe')).toBeNull();
  });
  it('min/max não têm regra no §4: sem classificação (o check não roda)', () => {
    expect(naturezaMetrica({ metrics: { x: { agg: 'max', column: 'v' } } }, 'x')).toBeNull();
  });
});

// Blocos mínimos, como o marcador os carrega.
const dim = (alias, column = alias) => ({ dim: alias, alias, column });
const met = (name) => ({ name, alias: name });
const linhaCom = (vb, valores) => {
  const l = { n: valores.n ?? 10 };
  for (const it of medidasDe(vb) || []) l[it.chave] = valores[it.tipo === 'interseccao' ? 'inter' : it.tipo === 'min' ? 'min' : JSON.stringify(it.col)];
  return l;
};
const avisos = (vb, valores, catalog = CAT) => avaliarBreaks(vb, { medidas: medidasDe(vb), linha: valores ? linhaCom(vb, valores) : null, catalog }).avisos;

describe('checks na fronteira', () => {
  it('graph.line: 5 séries não dispara, 6 dispara; métrica só de referência não conta', () => {
    const vb = (n) => ({ id: 'b', style: 'graph.line', dims: [dim('mes')], metrics: Array.from({ length: n }, (_, i) => met('m' + i)) });
    expect(avisos(vb(5))).toHaveLength(0);
    expect(avisos(vb(6))).toHaveLength(1);
    expect(avisos(vb(6))[0].use).toBe('nested');
    const comRef = { ...vb(6), reference: [{ from: 'm5', label: 'meta' }] };
    expect(metricasPlotadas(comRef)).toHaveLength(5);
    expect(avisos(comRef)).toHaveLength(0);
  });

  it('graph.bar: 40 categorias não dispara, 41 dispara (os dois breaks de ~40)', () => {
    const vb = { id: 'b', style: 'graph.bar', dims: [dim('unidade')], metrics: [met('faturamento')] };
    expect(medidasDe(vb)).toHaveLength(1); // a mesma medida serve aos dois breaks
    expect(avisos(vb, { '"unidade"': 40 })).toHaveLength(0);
    expect(avisos(vb, { '"unidade"': 41 }).map((a) => a.use).sort()).toEqual(['graph.treemap', 'tabular']);
  });

  it('graph.bar com métrica avg/median: aviso de várias observações por grupo', () => {
    const vb = (m) => ({ id: 'b', style: 'graph.bar', dims: [dim('unidade')], metrics: [met(m)] });
    const a = avisos(vb('ticket_medio'), { '"unidade"': 5 });
    expect(a).toHaveLength(1);
    expect(a[0].use).toBe('graph.range');
    expect(a[0].medido).toMatch(/ticket_medio: avg/);
    expect(avisos(vb('faturamento'), { '"unidade"': 5 })).toHaveLength(0);
    expect(avisos(vb('ticket_mediana'), { '"unidade"': 5 })).toHaveLength(1);
  });

  it('group: 8 na 2ª dimensão não dispara, 9 dispara — só no cruzamento simples', () => {
    const vb = { id: 'b', style: 'group', dims: [dim('regiao'), dim('servico')], metrics: [met('faturamento')] };
    expect(avisos(vb, { '"servico"': 8 })).toHaveLength(0);
    expect(avisos(vb, { '"servico"': 9 })).toHaveLength(1);
    const tabela = { ...vb, metrics: [met('faturamento'), met('comissoes')] };
    expect(medidasDe(tabela)).toBeNull(); // fora do cruzamento simples o group é tabela
  });

  it('sankey: 15 nós não dispara, 16 dispara; interseção vazia não, não-vazia sim', () => {
    const vb = { id: 'b', style: 'graph.sankey', dims: [dim('origem'), dim('destino')], metrics: [met('faturamento')] };
    const base = { '"origem"': 10, '"destino"': 15, inter: 0 };
    expect(avisos(vb, base)).toHaveLength(0);
    expect(avisos(vb, { ...base, '"destino"': 16 })).toHaveLength(1);
    expect(avisos(vb, { ...base, inter: 1 })[0].quando).toMatch(/MESMO conjunto/);
  });

  it('bump: 1 período dispara, 2 não', () => {
    const vb = { id: 'b', style: 'graph.bump', dims: [dim('unidade'), dim('ano')], metrics: [met('posicao_unidade')] };
    expect(medidasDe(vb)[0].col).toBe('ano'); // a dimensão TEMPORAL, não a primeira
    expect(avisos(vb, { '"ano"': 1 })).toHaveLength(1);
    expect(avisos(vb, { '"ano"': 2 })).toHaveLength(0);
  });

  it('nested: 2 grupos dispara, 3 não', () => {
    const vb = { id: 'b', style: 'nested', dims: [dim('regiao'), dim('unidade')], metrics: [met('faturamento')], nested: { parent: ['regiao'], child: ['unidade'], childStyle: 'graph.bar' } };
    expect(avisos(vb, { '["regiao"]': 2 })).toHaveLength(1);
    expect(avisos(vb, { '["regiao"]': 3 })).toHaveLength(0);
  });

  it('treemap: mínimo 0 não dispara, −0,01 dispara', () => {
    const vb = { id: 'b', style: 'graph.treemap', dims: [dim('unidade')], metrics: [met('faturamento')] };
    expect(avisos(vb, { min: 0 })).toHaveLength(0);
    expect(avisos(vb, { min: -0.01 })).toHaveLength(1);
  });

  it('areamap com contagem absoluta avisa; pointmap com taxa avisa; o inverso não', () => {
    const mapa = (style, m) => ({ id: 'b', style, dims: [dim('uf')], metrics: [met(m)] });
    const a = avisos(mapa('areamap', 'faturamento'));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ use: 'pointmap', medido: 'extensiva (sum)', limite: 'extensiva' });
    expect(avisos(mapa('areamap', 'margem_comissao'))).toHaveLength(0);
    expect(avisos(mapa('pointmap', 'ticket_medio'))).toHaveLength(1);
    expect(avisos(mapa('pointmap', 'faturamento'))).toHaveLength(0);
    expect(avisos(mapa('areamap', 'posicao_unidade'))).toHaveLength(0); // ordinal: ignorado
  });

  it('amostra vazia: checks de DADO não rodam — nao_verificado, nunca falso positivo', () => {
    const vb = { id: 'b', style: 'graph.bump', dims: [dim('unidade'), dim('ano')], metrics: [met('posicao_unidade')] };
    const r = avaliarBreaks(vb, { medidas: medidasDe(vb), linha: linhaCom(vb, { n: 0, '"ano"': 0 }), catalog: CAT });
    expect(r.avisos).toHaveLength(0);
    expect(r.naoVerificado).toBe('amostra vazia');
  });

  it('sem check de dado, o bloco não custa query', () => {
    expect(medidasDe({ id: 'b', style: 'tabular', dims: [dim('unidade')], metrics: [met('faturamento')] })).toBeNull();
    expect(medidasDe({ id: 'b', style: 'areamap', dims: [dim('uf')], metrics: [met('faturamento')] })).toBeNull();
  });
});

describe('sqlMedidas no DuckDB', () => {
  it('uma query mede n, distintos, mínimo e interseção', async () => {
    const conn = await (await DuckDBInstance.create(':memory:')).connect();
    const vb = { id: 'b', style: 'graph.sankey', dims: [dim('origem'), dim('destino')], metrics: [met('v')] };
    const base = "select * from (values ('A','B',1), ('A','C',2), ('B','C',3)) x(origem, destino, v)";
    const medidas = medidasDe(vb);
    const r = await conn.runAndReadAll(sqlMedidas(base, medidas));
    const linha = Object.fromEntries(Object.entries(r.getRowObjects()[0]).map(([k, v]) => [k, Number(v)]));
    expect(linha.n).toBe(3);
    const a = avaliarBreaks(vb, { medidas, linha, catalog: null }).avisos;
    expect(a).toHaveLength(1); // B está na origem e no destino
    expect(a[0].medido).toBe('1 em comum');
  });
});

describe('blocosDaPagina (lê o marcador, não o plano — D-B3)', () => {
  it('acha meta, SQL do fence e título da página do exemplo', () => {
    const md = fs.readFileSync(path.join(aqui, '..', 'projects', 'exemplo', 'pages', 'painel_rede.md'), 'utf8');
    const bs = blocosDaPagina(md);
    expect(bs.length).toBeGreaterThan(0);
    for (const b of bs) {
      expect(b.meta.style).toBeTruthy();
      expect(b.sql, b.meta.id).toMatch(/select/i);
    }
  });
});
