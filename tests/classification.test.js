// Classificação LGPD para o gatellm (contrato v1 — gatellm/docs/CONTRATO_STUDIO_CONSOLE.md).
// tests/fixtures/gatellm-classification.json é cópia da fixture do gatellm: a
// forma do retrato que o console publica tem de bater com a que o gateway lê.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { classifyProject, validateProjectClassification, normalizeValue, eligibleValue } from '../shared/classification.js';
import { validateProjectConfig } from '../server/projectConfig.js';
import { validateConnectionsText } from '../server/connections.js';
import { looksPersonal } from '../server/publish/prune.js';
import { createApp } from '../server/app.js';
import { PROJECTS_DIR, registerProjectSources } from '../server/db.js';

const cols = (...names) => names.map((n) => ({ name: n, type: 'VARCHAR' }));
const comissoesCat = {
  file: 'comissoes.yaml',
  catalog: {
    model: 'comissoes',
    fact: 'comissoes',
    dimensions: { unidade: { column: 'unidade' }, cliente: { column: 'cliente', pii: true } },
    policies: { cliente: { expose: 'internal' } },
  },
};

describe('derivação (shared/classification.js)', () => {
  it('nada declarado + coluna pii → arquivo pessoal, coluna pessoal', () => {
    const r = classifyProject({ project: 'p', catalogs: [comissoesCat], sources: [{ name: 'comissoes', kind: 'file', files: ['projects/p/sources/comissoes.csv'], columns: cols('unidade', 'cliente') }], looksPersonal });
    const s = r.sources.comissoes;
    expect(s).toMatchObject({ level: 'pessoal', basis: 'derivado' });
    expect(s.columns.cliente.level).toBe('pessoal');
    expect(s.columns.unidade.level).toBe('nao_classificado');
    expect(r.level).toBe('pessoal');
  });

  it('origem pública torna a fonte pública mesmo com coluna pii', () => {
    const r = classifyProject({
      project: 'p',
      config: { classification: { sources: { comissoes: { origem_publica: 'tse' } } } },
      catalogs: [comissoesCat],
      sources: [{ name: 'comissoes', kind: 'file', files: [], columns: cols('cliente', 'email') }],
      looksPersonal,
    });
    expect(r.sources.comissoes).toMatchObject({ level: 'publico', basis: 'origem_publica', origem_publica: ['tse'] });
    expect(r).toMatchObject({ level: 'publico', basis: 'origem_publica', origem_publica: ['tse'] });
  });

  it('rótulo explícito mais restritivo vence a origem pública', () => {
    const r = classifyProject({ project: 'p', config: { classification: { level: 'interno', sources: { s: { origem_publica: 'ibge' } } } }, sources: [{ name: 's', kind: 'file', columns: [] }] });
    expect(r.sources.s).toMatchObject({ level: 'interno', basis: 'declarado' });
  });

  it('rótulo de coluna explícito eleva o arquivo mesmo com origem pública', () => {
    const cat = { file: 'm.yaml', catalog: { fact: 's', dimensions: { nota: { column: 'nota', classification: 'estrategico' } } } };
    const r = classifyProject({ project: 'p', config: { classification: { origem_publica: 'ibge' } }, catalogs: [cat], sources: [{ name: 's', kind: 'file', columns: cols('nota', 'uf') }] });
    expect(r.sources.s).toMatchObject({ level: 'estrategico', basis: 'derivado', origem_publica: null });
  });

  it('fonte materializada herda da conexão', () => {
    const r = classifyProject({
      project: 'p',
      config: { materialized: { pag: { connection: 'dw', query: 'select 1' } } },
      connections: { dw: { type: 'postgres', classification: 'sensivel' } },
      sources: [{ name: 'pag', kind: 'file', columns: [] }],
    });
    expect(r.sources.pag).toMatchObject({ level: 'sensivel', basis: 'declarado' });
    expect(r.sources.pag.reasons[0]).toMatch(/conexão dw/);
  });

  it('coluna com nome pessoal (looksPersonal) sem catálogo → pessoal', () => {
    const r = classifyProject({ project: 'p', config: { classification: { level: 'publico' } }, sources: [{ name: 's', kind: 'file', columns: cols('uf', 'cpf_cnpj') }], looksPersonal });
    expect(r.sources.s.level).toBe('pessoal');
    expect(r.sources.s.columns.uf.level).toBe('publico');
  });

  it('projeto sem fontes e sem rótulo é restrito', () => {
    expect(classifyProject({ project: 'scratch', sources: [] }).level).toBe('nao_classificado');
  });

  it('validação do bloco e dos campos', () => {
    expect(validateProjectClassification({ level: 'secreto' })[0].path).toBe('classification.level');
    expect(validateProjectClassification({ sources: { x: { origem_publica: 'TSE!' } } })[0].path).toBe('classification.sources.x.origem_publica');
    expect(validateProjectConfig('classification:\n  level: publico\n  sources:\n    a: { origem_publica: [tse, ibge] }\n').errors).toEqual([]);
    expect(validateProjectConfig('classification: { nivel: publico }\n').errors[0].path).toBe('classification.nivel');
    expect(validateConnectionsText('x:\n  type: duckdb\n  path: a.duckdb\n  classification: confidencial\n').errors[0].path).toBe('x.classification');
  });

  it('normalização de valores igual à do gatellm', () => {
    expect(normalizeValue('  Camila  HÓRTA ')).toBe('camila horta');
    expect(eligibleValue('camila horta')).toBe(true);
    expect(eligibleValue('pix')).toBe(false);
    expect(eligibleValue('123 456')).toBe(false);
  });
});

// ---- HTTP: retrato global, perfil e impressões digitais sobre projetos reais ----

const TOKEN = 'token-de-teste';
let server;
let base;
const get = (p) => fetch(base + p, { headers: { 'x-studio-token': TOKEN } });

beforeAll(async () => {
  for (const p of ['exemplo', 'transparencia']) await registerProjectSources(p, path.join(PROJECTS_DIR, p, 'sources'));
  server = createApp({ token: TOKEN }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
}, 60_000);
afterAll(() => server?.close());

describe('GET /api/classification', () => {
  it('exige token', async () => {
    expect((await fetch(base + '/api/classification')).status).toBe(401);
  });

  it('segue a forma da fixture do contrato', async () => {
    const snap = await (await get('/api/classification')).json();
    const fixture = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'gatellm-classification.json'), 'utf8'));
    expect(Object.keys(snap).sort()).toEqual(Object.keys(fixture).sort());
    expect(snap.contract).toBe(fixture.contract);
    const keys = (o) => Object.keys(Object.values(o)[0]).sort();
    expect(keys(snap.files)).toEqual(keys(fixture.files));
    expect(keys(snap.projects)).toEqual(keys(fixture.projects));
    expect(Object.keys(snap.prefixes[0]).sort()).toEqual(Object.keys(fixture.prefixes[0]).sort());
  });

  it('classifica as fontes reais', async () => {
    const snap = await (await get('/api/classification')).json();
    expect(snap.files['projects/exemplo/sources/comissoes.csv']).toMatchObject({ project: 'exemplo', source: 'comissoes', level: 'pessoal' });
    expect(snap.files['projects/transparencia/sources/eleitos.parquet']).toMatchObject({ level: 'publico', basis: 'origem_publica', origem_publica: ['tse'] });
    expect(snap.projects.transparencia).toMatchObject({ level: 'publico', basis: 'origem_publica' });
    expect(snap.prefixes.find((p) => p.project === 'exemplo').prefix).toBe('published/exemplo/');
    expect(snap.files['data/banco_externo.duckdb'].level).toBe('nao_classificado');
  });
});

describe('perfil de fonte', () => {
  it('fonte restrita: estrutura e contagens, nenhum valor', async () => {
    const r = await get('/api/projects/exemplo/sources/comissoes/profile');
    const text = await r.text();
    const p = JSON.parse(text);
    expect(p.rows).toBeGreaterThan(0);
    expect(p.withheld).toContain('cliente');
    expect(p.sample.rows).toEqual([]);
    expect(p.columns.find((c) => c.name === 'cliente')).not.toHaveProperty('min');
    expect(text).not.toMatch(/Camila Horta/);
  });

  it('fonte pública: amostra e mínimo/máximo', async () => {
    const p = await (await get('/api/projects/transparencia/sources/censo_21mais/profile')).json();
    expect(p.level).toBe('publico');
    expect(p.sample.rows.length).toBeGreaterThan(0);
    expect(p.withheld).toEqual([]);
  });

  it('fonte inexistente → 404', async () => {
    expect((await get('/api/projects/exemplo/sources/nao_existe/profile')).status).toBe(404);
  });
});

describe('POST /api/classification/fingerprints', () => {
  it('devolve hashes dos valores pessoais, nunca os valores', async () => {
    const salt = 'abcdef0123456789';
    const r = await fetch(base + '/api/classification/fingerprints', {
      method: 'POST',
      headers: { 'x-studio-token': TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ salt }),
    });
    const text = await r.text();
    const j = JSON.parse(text);
    const h = crypto.createHash('sha256').update(salt + '\u0000' + 'camila horta').digest('hex').slice(0, 16);
    expect(j.hashes).toContain(h);
    expect(j.columns.some((c) => c.project === 'exemplo' && c.column === 'cliente')).toBe(true);
    expect(text).not.toMatch(/Camila/i);
  });

  it('sal inválido → 400', async () => {
    const r = await fetch(base + '/api/classification/fingerprints', { method: 'POST', headers: { 'x-studio-token': TOKEN, 'content-type': 'application/json' }, body: '{"salt":"x"}' });
    expect(r.status).toBe(400);
  });
});
