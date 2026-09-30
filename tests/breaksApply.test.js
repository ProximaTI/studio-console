// applyReport, passo 4b (SPEC_breaks_verificados §3.3): o build devolve
// `avisos` e as páginas saem byte-idênticas às do compilador (D-B4).
// Projeto TEMPORÁRIO com o catálogo e a fonte do exemplo — nada toca projetos reais.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { applyReport } from '../server/reportApply.js';
import { registerProjectSources, dropProjectSchema, PROJECTS_DIR } from '../server/db.js';
import { loadCatalogs, factColumnsFor } from '../server/semantic.js';
import { compileReport } from '../shared/reportCompiler.js';

const PROJ = 'zz_teste_breaks_apply';
const DIR = path.join(PROJECTS_DIR, PROJ);
const EXEMPLO = path.join(PROJECTS_DIR, 'exemplo');

beforeAll(async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  for (const d of ['semantic', 'sources', 'pages']) fs.mkdirSync(path.join(DIR, d), { recursive: true });
  fs.copyFileSync(path.join(EXEMPLO, 'semantic', 'comissoes.yaml'), path.join(DIR, 'semantic', 'comissoes.yaml'));
  fs.copyFileSync(path.join(EXEMPLO, 'sources', 'comissoes.csv'), path.join(DIR, 'sources', 'comissoes.csv'));
  await registerProjectSources(PROJ, path.join(DIR, 'sources'));
});
afterAll(async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  await dropProjectSchema(PROJ);
});

const plano = (pages) => ({ version: 1, title: 'Teste breaks', purpose: 'p', visibility: 'public', catalog: 'comissoes', globalParams: [], pages, warnings: [] });

async function compiladas(plan) {
  const entry = loadCatalogs(PROJ).find((m) => m.model === 'comissoes');
  const factColumns = await factColumnsFor(PROJ, entry.catalog.fact);
  return compileReport(plan, { catalog: entry.catalog, hash: entry.hash, factColumns: factColumns || [] });
}

describe('applyReport devolve avisos sem mexer nas páginas', () => {
  it('graph.line com 6 séries: 1 aviso, e as páginas são as do compilador, byte a byte', async () => {
    const plan = plano([
      {
        path: 'serie.md',
        title: 'Série',
        blocks: [
          {
            title: 'Seis séries',
            metrics: ['faturamento', 'comissoes', 'ticket_medio', 'ticket_p25', 'ticket_mediana', 'ticket_p75'],
            dims: [{ dim: 'tempo', level: 'mes' }],
            filters: [],
            style: 'graph.line',
          },
        ],
      },
    ]);
    const r = await applyReport(PROJ, plan, []);
    expect(r.error, r.error).toBeUndefined();
    expect(r.errors, JSON.stringify(r.errors)).toBeUndefined();
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0]).toMatchObject({ pagina: 'serie.md', estilo: 'graph.line', medido: '6 séries', use: 'nested' });
    expect(r.avisos[0].quando).toMatch(/~5 séries/);
    for (const f of await compiladas(plan)) {
      expect(fs.readFileSync(path.join(DIR, 'pages', f.path), 'utf8'), f.path).toBe(f.content);
    }
  });

  it('página parametrizada com amostra vazia: nao_verificado, zero avisos', async () => {
    const plan = plano([
      {
        path: '[unidade].md',
        title: 'Unidade',
        parameter: { name: 'unidade', dimension: 'unidade' },
        blocks: [{ metrics: ['faturamento'], dims: [{ dim: 'servico' }], filters: [], style: 'graph.bar' }],
      },
    ]);
    const r = await applyReport(PROJ, plan, []);
    expect(r.error, r.error).toBeUndefined();
    expect(r.errors, JSON.stringify(r.errors)).toBeUndefined();
    expect(r.avisos).toEqual([]);
    expect(r.naoVerificados.map((x) => x.motivo)).toContain('amostra vazia');
  });
});
