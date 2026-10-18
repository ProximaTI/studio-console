// Classificação LGPD das fontes — módulo PURO (sem disco, sem DuckDB).
//
// O console é a fonte dos FATOS que o gatellm (gateway de modelo do Claude Code)
// usa para decidir se uma sessão pode seguir na nuvem: o nível de cada fonte, de
// cada coluna e de cada arquivo. A DECISÃO de rota não mora aqui.
//
// Onde se declara (vale o mais restritivo da cadeia):
//   connections.yaml   <conexão>.classification / .origem_publica
//   project.yaml       classification: { level, origem_publica, sources: { <fonte>: {level, origem_publica} } }
//   semantic/*.yaml    classification / origem_publica no modelo; classification na dimensão
//
// Derivação (reaproveita o que o publish já usa):
//   pii: true → pessoal; policies.<d>.expose: internal → interno (internalDims);
//   coluna sem rótulo com nome pessoal (looksPersonal) → pessoal;
//   fonte materializada herda da conexão; nada declarado → nao_classificado.
// `origem_publica` (repositório público reconhecido, ex.: tse, ibge) torna a fonte
// `publico` mesmo com colunas pii — exceto rótulo explícito mais restritivo.
// Quem confere se a origem é reconhecida é o gatellm (registro public_origins).
import { internalDims } from './semanticCatalog.js';

export const CONTRACT = 1;
export const LEVELS = ['publico', 'nao_classificado', 'interno', 'pessoal', 'sensivel', 'estrategico'];
export const DECLARABLE = LEVELS.filter((l) => l !== 'nao_classificado');
const PERSONAL = new Set(['pessoal', 'sensivel', 'estrategico']);

const rank = (l) => (LEVELS.includes(l) ? LEVELS.indexOf(l) : 1);
export function maxLevel(...levels) {
  let out = null;
  for (const l of levels.flat()) if (l && (out === null || rank(l) > rank(out))) out = l;
  return out;
}

const ORIGIN_ID = /^[a-z0-9_-]+$/;
const asList = (v) => (v === undefined || v === null ? [] : [].concat(v).map(String));

/** Valida `classification` (nível) e `origem_publica` (id ou lista de ids) de um objeto. */
export function validateClassificationFields(obj, at) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return errors;
  if (obj.classification !== undefined && !DECLARABLE.includes(obj.classification))
    errors.push({ path: `${at}classification`, message: `nível inválido — use ${DECLARABLE.join(' | ')}` });
  if (obj.origem_publica !== undefined) {
    const ids = asList(obj.origem_publica);
    if (!ids.length || ids.some((id) => !ORIGIN_ID.test(id)))
      errors.push({ path: `${at}origem_publica`, message: 'id de repositório público (ex.: tse, ibge) ou lista de ids' });
  }
  return errors;
}

/** Valida o bloco `classification:` do project.yaml (aceita também só o nível, como texto). */
export function validateProjectClassification(block) {
  const errors = [];
  if (block === undefined || block === null || typeof block === 'string') {
    if (typeof block === 'string' && !DECLARABLE.includes(block)) errors.push({ path: 'classification', message: `nível inválido — use ${DECLARABLE.join(' | ')}` });
    return errors;
  }
  if (typeof block !== 'object' || Array.isArray(block)) return [{ path: 'classification', message: 'objeto {level, origem_publica, sources} ou um nível' }];
  for (const k of Object.keys(block)) if (!['level', 'origem_publica', 'sources'].includes(k)) errors.push({ path: `classification.${k}`, message: 'chave desconhecida (use level, origem_publica, sources)' });
  errors.push(...validateClassificationFields({ classification: block.level, origem_publica: block.origem_publica }, 'classification.').map((e) => ({ ...e, path: e.path.replace('classification.classification', 'classification.level') })));
  if (block.sources !== undefined) {
    if (!block.sources || typeof block.sources !== 'object' || Array.isArray(block.sources)) errors.push({ path: 'classification.sources', message: 'objeto fonte -> {level, origem_publica}' });
    else
      for (const [src, c] of Object.entries(block.sources)) {
        const p = `classification.sources.${src}.`;
        if (!c || typeof c !== 'object') {
          errors.push({ path: p.slice(0, -1), message: 'objeto {level, origem_publica}' });
          continue;
        }
        for (const k of Object.keys(c)) if (!['level', 'origem_publica'].includes(k)) errors.push({ path: p + k, message: 'chave desconhecida (use level, origem_publica)' });
        errors.push(...validateClassificationFields({ classification: c.level, origem_publica: c.origem_publica }, p).map((e) => ({ ...e, path: e.path.replace(p + 'classification', p + 'level') })));
      }
  }
  return errors;
}

/** Erros de classificação de um catálogo semântico (modelo e dimensões). */
export function validateCatalogClassification(cat, file) {
  const errors = validateClassificationFields(cat, `${file}: `);
  for (const [name, d] of Object.entries(cat?.dimensions || {})) {
    if (d?.classification !== undefined && !DECLARABLE.includes(d.classification))
      errors.push({ path: `${file}: dimensions.${name}.classification`, message: `nível inválido — use ${DECLARABLE.join(' | ')}` });
  }
  return errors;
}

const dimColumns = (d) => (d?.columns ? d.columns : d?.column ? [d.column] : d?.bins?.column ? [d.bins.column] : d?.map?.column ? [d.map.column] : []);

/**
 * Classifica as fontes de UM projeto.
 *
 * @param {object} o
 * @param {string} o.project
 * @param {object} o.config        project.yaml (objeto)
 * @param {object} o.connections   connections.yaml (objeto)
 * @param {Array<{file, catalog}>} o.catalogs   YAMLs semânticos já parseados
 * @param {Array<{name, kind, files, columns: [{name, type}]}>} o.sources
 * @param {(col: string) => boolean} o.looksPersonal
 */
export function classifyProject({ project, config = {}, connections = {}, catalogs = [], sources = [], looksPersonal = () => false }) {
  const errors = [...validateProjectClassification(config.classification)];
  for (const { file, catalog } of catalogs) errors.push(...validateCatalogClassification(catalog, file));

  const block = typeof config.classification === 'string' ? { level: config.classification } : config.classification || {};
  const out = {};

  for (const src of sources) {
    const declared = [];
    const origins = [];
    const reasons = [];
    const srcDecl = block.sources?.[src.name] || {};
    const models = catalogs.filter((c) => c.catalog?.fact === src.name);
    const connName = config.materialized?.[src.name]?.connection;
    const conn = connName ? connections[connName] || config.connections?.[connName] || {} : null;

    // Do mais específico para o mais geral (a origem vale a do mais específico).
    const chain = [
      [`project.yaml classification.sources.${src.name}`, srcDecl.level, srcDecl.origem_publica],
      ...models.map((m) => [`semantic/${m.file}`, m.catalog.classification, m.catalog.origem_publica]),
      ...(conn ? [[`conexão ${connName}`, conn.classification, conn.origem_publica]] : []),
      ['project.yaml classification', block.level, block.origem_publica],
    ];
    for (const [where, level, origem] of chain) {
      if (level && DECLARABLE.includes(level)) declared.push({ level, where });
      if (origem !== undefined && asList(origem).length) origins.push({ ids: asList(origem), where });
    }
    const declaredMax = maxLevel(declared.map((d) => d.level));
    const origin = origins[0] || null;

    let level;
    let basis;
    let origem = null;
    if (origin && (!declaredMax || declaredMax === 'publico')) {
      level = 'publico';
      basis = 'origem_publica';
      origem = origin.ids;
      reasons.push(`${origin.where}: origem_publica ${origin.ids.join(', ')}`);
    } else if (declaredMax) {
      level = declaredMax;
      basis = 'declarado';
      reasons.push(...declared.filter((d) => d.level === declaredMax).map((d) => `${d.where}: ${d.level}`));
    } else {
      level = 'nao_classificado';
      basis = 'padrao';
      reasons.push('nada declarado para a fonte');
    }

    // Colunas: rótulo explícito > (origem pública anula pii/nome) > pii > internal > nome pessoal.
    const explicit = new Map();
    const pii = new Map();
    const internal = new Map();
    for (const { file, catalog } of models) {
      const intern = internalDims(catalog);
      for (const [dname, d] of Object.entries(catalog.dimensions || {})) {
        for (const col of dimColumns(d)) {
          if (d.classification && DECLARABLE.includes(d.classification)) explicit.set(col, { level: maxLevel(explicit.get(col)?.level, d.classification), why: `semantic/${file} dimensions.${dname}` });
          if (d.pii) pii.set(col, `pii em semantic/${file} dimensions.${dname}`);
          if (intern.has(dname)) internal.set(col, `expose internal em semantic/${file} (${dname})`);
        }
      }
    }
    const fromOrigin = basis === 'origem_publica';
    const columns = {};
    for (const c of src.columns || []) {
      let own = null;
      let why = null;
      if (explicit.has(c.name)) [own, why] = [explicit.get(c.name).level, `${explicit.get(c.name).why}: ${explicit.get(c.name).level}`];
      else if (fromOrigin) own = null;
      else if (pii.has(c.name)) [own, why] = ['pessoal', pii.get(c.name)];
      else if (internal.has(c.name)) [own, why] = ['interno', internal.get(c.name)];
      else if (looksPersonal(c.name)) [own, why] = ['pessoal', 'nome de coluna com cara de dado pessoal'];
      columns[c.name] = { type: c.type, level: maxLevel(level, own), own, reasons: why ? [why] : [] };
    }

    const raised = Object.entries(columns).filter(([, c]) => c.own && rank(c.own) > rank(level));
    const fileLevel = maxLevel(level, raised.map(([, c]) => c.own));
    if (fileLevel !== level) {
      basis = 'derivado';
      origem = null;
      reasons.push(...raised.map(([n, c]) => `coluna ${n}: ${c.reasons[0]}`));
    }
    out[src.name] = { kind: src.kind, files: src.files || [], level: fileLevel, basis, origem_publica: origem, reasons, columns };
  }

  // Nível do projeto: o mais restrito das fontes (projeto sem fonte: o declarado, ou restrito).
  const list = Object.values(out);
  let level = maxLevel(list.map((s) => s.level));
  let basis;
  let origem = null;
  const reasons = [];
  if (!level) {
    const blockOrigin = asList(block.origem_publica);
    if (blockOrigin.length && (!block.level || block.level === 'publico')) [level, basis, origem] = ['publico', 'origem_publica', blockOrigin];
    else if (block.level) [level, basis] = [block.level, 'declarado'];
    else [level, basis] = ['nao_classificado', 'padrao'];
    reasons.push('projeto sem fontes');
  } else if (level === 'publico' && list.some((s) => s.basis === 'origem_publica')) {
    basis = 'origem_publica';
    origem = [...new Set(list.flatMap((s) => s.origem_publica || []))].sort();
    reasons.push('todas as fontes públicas; parte por origem pública');
  } else {
    basis = list.every((s) => s.basis === 'declarado') ? 'declarado' : 'derivado';
    reasons.push(...Object.entries(out).filter(([, s]) => s.level === level).slice(0, 3).map(([n, s]) => `${n}: ${s.reasons[0]}`));
  }
  return { project, level, basis, origem_publica: origem, reasons, sources: out, errors };
}

/** Nível de um arquivo de conexão (duckdb/sqlite locais). */
export function classifyConnection(name, c) {
  const origin = asList(c?.origem_publica);
  if (origin.length && (!c.classification || c.classification === 'publico'))
    return { level: 'publico', basis: 'origem_publica', origem_publica: origin, reasons: [`conexão ${name}: origem_publica ${origin.join(', ')}`] };
  if (c?.classification) return { level: c.classification, basis: 'declarado', origem_publica: null, reasons: [`conexão ${name}: ${c.classification}`] };
  return { level: 'nao_classificado', basis: 'padrao', origem_publica: null, reasons: [`conexão ${name} sem classificação`] };
}

export const isPersonalLevel = (l) => PERSONAL.has(l);

// ---- Impressão digital de valores (contrato v1, idêntica ao gatellm) ----

export function normalizeValue(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Valor curto ou de uma palavra só casaria com texto comum demais. */
export function eligibleValue(normalized) {
  if (!/[a-z]/.test(normalized)) return false;
  const words = normalized.split(' ').length;
  return words >= 2 ? normalized.length >= 5 : normalized.length >= 10;
}
