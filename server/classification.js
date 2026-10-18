// Classificação LGPD: reúne as entradas (project.yaml, connections.yaml,
// semantic/*.yaml, colunas reais do DuckDB) e entrega o retrato que o gatellm
// consome em GET /api/classification (contrato em gatellm/docs/CONTRATO_STUDIO_CONSOLE.md).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse as parseYaml } from 'yaml';
import { ROOT, PROJECTS_DIR, listSources, projectSourcesDir, externalProjectNames, sourceNameFromFile, schemaName, runQuery } from './db.js';
import { readProjectConfig, deployDirFor } from './projectConfig.js';
import { readConnections } from './connections.js';
import { semanticDir } from './semantic.js';
import { looksPersonal } from './publish/prune.js';
import { CONTRACT, classifyProject, classifyConnection, isPersonalLevel, normalizeValue, eligibleValue } from '../shared/classification.js';

const SOURCE_EXTS = ['.csv', '.parquet', '.json'];
const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

/** YAMLs semânticos parseados — inclusive os inválidos para o compilador (o rótulo vale igual). */
function rawCatalogs(project) {
  const dir = semanticDir(project);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const file of fs.readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)).sort()) {
    try {
      const catalog = parseYaml(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (catalog && typeof catalog === 'object') out.push({ file, catalog });
    } catch {
      /* YAML quebrado: sem rótulo, a fonte fica nao_classificado */
    }
  }
  return out;
}

export function listProjectNames() {
  const names = fs.existsSync(PROJECTS_DIR) ? fs.readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
  for (const n of externalProjectNames()) if (!names.includes(n)) names.push(n);
  return names;
}

/** Fontes do projeto: arquivos de sources/ e views (sources/*.sql, mounts) com suas colunas. */
async function projectSources(project) {
  let views = [];
  try {
    views = await listSources(project);
  } catch {
    views = [];
  }
  const cols = new Map(views.map((v) => [v.name, v.columns]));
  const out = new Map();
  const dir = projectSourcesDir(project);
  if (dir && fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (!SOURCE_EXTS.includes(path.extname(f).toLowerCase())) continue;
      const name = sourceNameFromFile(f);
      const entry = out.get(name) || { name, kind: 'file', files: [], columns: cols.get(name) || [] };
      entry.files.push(rel(path.join(dir, f)));
      out.set(name, entry);
    }
  }
  for (const v of views) if (!out.has(v.name)) out.set(v.name, { name: v.name, kind: 'view', files: [], columns: v.columns });
  return [...out.values()];
}

export async function projectClassification(project) {
  return classifyProject({
    project,
    config: readProjectConfig(project),
    connections: readConnections(),
    catalogs: rawCatalogs(project),
    sources: await projectSources(project),
    looksPersonal,
  });
}

/** Retrato global (contrato v1): arquivos, prefixos de publicação e projetos. */
export async function globalClassification() {
  const projects = {};
  const files = {};
  const prefixes = [];
  const errors = [];
  for (const name of listProjectNames()) {
    const pc = await projectClassification(name);
    projects[name] = { level: pc.level, basis: pc.basis, origem_publica: pc.origem_publica, reasons: pc.reasons };
    for (const [src, s] of Object.entries(pc.sources)) {
      for (const f of s.files) files[f] = { project: name, source: src, level: s.level, basis: s.basis, origem_publica: s.origem_publica, reasons: s.reasons };
    }
    const pubDir = path.join(deployDirFor(name), name);
    const r = path.relative(ROOT, pubDir);
    const prefix = (r.startsWith('..') || path.isAbsolute(r) ? pubDir : r).split(path.sep).join('/') + '/';
    prefixes.push({ prefix, project: name, ...projects[name] });
    errors.push(...pc.errors.map((e) => ({ project: name, ...e })));
  }
  for (const [name, c] of Object.entries(readConnections())) {
    if (!['duckdb', 'sqlite'].includes(c.type || 'duckdb') || !c.path) continue;
    const abs = path.resolve(ROOT, c.path);
    const key = path.relative(ROOT, abs).startsWith('..') ? abs.split(path.sep).join('/') : rel(abs);
    files[key] = { project: null, source: `conexão ${name}`, ...classifyConnection(name, c) };
  }
  const hash = crypto.createHash('sha1').update(JSON.stringify({ projects, files, prefixes })).digest('hex').slice(0, 12);
  return { contract: CONTRACT, generated_at: new Date().toISOString(), hash, root: ROOT.split(path.sep).join('/'), projects, files, prefixes, errors };
}

const q = (id) => '"' + String(id).replace(/"/g, '""') + '"';
const MAX_PER_COLUMN = 200_000;
const MAX_TOTAL = 1_000_000;

/**
 * Hashes dos valores das colunas PESSOAIS (pii, rótulo explícito ou nome pessoal),
 * com o sal enviado pelo gatellm. Os valores não saem do console.
 */
export async function fingerprintHashes(salt) {
  const hashes = new Set();
  let maxWords = 1;
  const columns = [];
  for (const project of listProjectNames()) {
    const pc = await projectClassification(project);
    for (const [src, s] of Object.entries(pc.sources)) {
      for (const [col, c] of Object.entries(s.columns)) {
        if (!isPersonalLevel(c.own) || !/char|text|string/i.test(c.type || '')) continue;
        if (hashes.size >= MAX_TOTAL) break;
        let rows = [];
        try {
          ({ rows } = await runQuery(`select distinct cast(${q(col)} as varchar) as v from ${q(schemaName(project))}.${q(src)} where ${q(col)} is not null limit ${MAX_PER_COLUMN}`, project));
        } catch {
          continue;
        }
        let n = 0;
        for (const { v } of rows) {
          const norm = normalizeValue(v);
          if (!eligibleValue(norm)) continue;
          hashes.add(crypto.createHash('sha256').update(salt + '\u0000' + norm).digest('hex').slice(0, 16));
          maxWords = Math.max(maxWords, norm.split(' ').length);
          n++;
        }
        columns.push({ project, source: src, column: col, values: n });
      }
    }
  }
  return { contract: CONTRACT, hashes: [...hashes], max_words: Math.min(maxWords, 6), columns };
}

/**
 * Perfil de uma fonte para o agente trabalhar SEM ler o dado: cabeçalho, tipos,
 * contagem; coluna pública ganha mínimo/máximo e amostra; coluna restrita, só
 * nulos e cardinalidade — nenhum valor.
 */
export async function sourceProfile(project, source) {
  const pc = await projectClassification(project);
  const s = pc.sources[source];
  if (!s) return null;
  const table = `${q(schemaName(project))}.${q(source)}`;
  const cols = Object.entries(s.columns);
  const pub = cols.filter(([, c]) => c.level === 'publico').map(([n]) => n);
  const sel = ['count(*) as __n'];
  cols.forEach(([n], i) => {
    sel.push(`count(${q(n)}) as c${i}_nn`, `approx_count_distinct(${q(n)}) as c${i}_d`);
    if (pub.includes(n)) sel.push(`cast(min(${q(n)}) as varchar) as c${i}_min`, `cast(max(${q(n)}) as varchar) as c${i}_max`);
  });
  const { rows } = await runQuery(`select ${sel.join(', ')} from ${table}`, project);
  const agg = rows[0] || {};
  const total = Number(agg.__n || 0);
  const columns = cols.map(([n, c], i) => ({
    name: n,
    type: c.type,
    level: c.level,
    null_rate: total ? +(1 - Number(agg[`c${i}_nn`]) / total).toFixed(4) : null,
    distinct: Number(agg[`c${i}_d`] ?? 0),
    ...(pub.includes(n) ? { min: agg[`c${i}_min`] ?? null, max: agg[`c${i}_max`] ?? null } : {}),
  }));
  const sample = pub.length ? (await runQuery(`select ${pub.map(q).join(', ')} from ${table} limit 5`, project)).rows : [];
  return {
    project,
    source,
    level: s.level,
    reasons: s.reasons,
    rows: total,
    columns,
    sample: { columns: pub, rows: sample },
    withheld: cols.filter(([, c]) => c.level !== 'publico').map(([n]) => n),
  };
}
