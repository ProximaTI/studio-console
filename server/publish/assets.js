// Assets do publish: bundles, vendors (ECharts/markdown-it), GeoJSON, DuckDB-WASM
// e o shell HTML/CSS comum aos dois modos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { themeVars } from '../../shared/designTokens.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const ECHARTS_PATH = path.join(ROOT, 'node_modules', 'echarts', 'dist', 'echarts.min.js');
const MARKDOWNIT_PATH = path.join(ROOT, 'node_modules', 'markdown-it', 'dist', 'markdown-it.min.js');
const DUCKDB_WASM_DIST = path.join(ROOT, 'node_modules', '@duckdb', 'duckdb-wasm', 'dist');
const MAPS_DIR = path.join(ROOT, 'web', 'public', 'maps');

// Bundle IIFE do módulo compartilhado (shared/runtime.js) -> window.StudioRuntime.
// Inclui o createPublishRenderer — os apps usam EXATAMENTE o mesmo código.
// Cache por assinatura (mtime de shared/*.js): editar shared/ sem reiniciar a
// API não publica mais um bundle velho.
let runtimeBundleCache = null;
let runtimeBundleSig = '';
function sharedSignature() {
  const dir = path.join(ROOT, 'shared');
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .map((f) => f + ':' + fs.statSync(path.join(dir, f)).mtimeMs)
      .join('|');
  } catch {
    return '';
  }
}
export async function getRuntimeBundle() {
  const sig = sharedSignature();
  if (runtimeBundleCache && sig === runtimeBundleSig) return runtimeBundleCache;
  const r = await esbuild.build({
    entryPoints: [path.join(ROOT, 'shared', 'runtime.js')],
    bundle: true,
    format: 'iife',
    globalName: 'StudioRuntime',
    write: false,
    platform: 'browser',
    logLevel: 'silent',
  });
  runtimeBundleCache = r.outputFiles[0].text;
  runtimeBundleSig = sig;
  return runtimeBundleCache;
}

export function readVendors() {
  return {
    echarts: fs.existsSync(ECHARTS_PATH) ? fs.readFileSync(ECHARTS_PATH, 'utf8') : '',
    markdownit: fs.existsSync(MARKDOWNIT_PATH) ? fs.readFileSync(MARKDOWNIT_PATH, 'utf8') : '',
  };
}

/** GeoJSON usados por ConnectionMap/AreaMap (recursivo em containers). */
export function collectMaps(blocks) {
  const used = new Set();
  const walk = (list) => {
    for (const b of list || []) {
      if (b.type === 'component') {
        if (b.name === 'ConnectionMap') used.add(b.attrs.map === 'brazil' ? 'brazil' : 'world');
        if (b.name === 'AreaMap') used.add('brazil');
    // Sem esta linha o app publicado desenha os pontos SEM o mapa embaixo.
    if (b.name === 'PointMap') used.add('brazil');
        if (b.children) walk(b.children);
      }
    }
  };
  walk(blocks);
  const maps = {};
  for (const name of used) {
    const f = path.join(MAPS_DIR, name + '.geo.json');
    if (fs.existsSync(f)) {
      try {
        maps[name] = JSON.parse(fs.readFileSync(f, 'utf8'));
      } catch {
        /* ignora geojson inválido */
      }
    }
  }
  return maps;
}

const WASM_FILES = ['duckdb-mvp.wasm', 'duckdb-browser-mvp.worker.js', 'duckdb-eh.wasm', 'duckdb-browser-eh.worker.js'];

/** Copia o runtime DuckDB-WASM e gera o módulo browser bundlado (apache-arrow inline). */
/**
 * Grava o runtime DuckDB-WASM em `duckDir` — 76MB de .wasm + workers.
 *
 * Ele é IDÊNTICO em todo app publicado e era copiado DENTRO de cada um: os 87
 * apps publicados ocupavam 6,9GB, dos quais ~6,6GB eram a mesma coisa 87 vezes.
 * Isso inviabilizava o recorte por valor (486 IES × 81MB ≈ 38GB). Agora mora
 * uma vez por projeto e cada app o referencia por `../duckdb/`.
 *
 * Reaproveita o que já está no lugar (comparando tamanho); `force` regrava —
 * é o caminho quando a versão do duckdb-wasm muda.
 */
export async function copyDuckdbRuntime(duckDir, { force = false } = {}) {
  const jaEsta =
    !force &&
    fs.existsSync(path.join(duckDir, 'duckdb-browser.mjs')) &&
    WASM_FILES.every((f) => {
      const src = path.join(DUCKDB_WASM_DIST, f);
      const dst = path.join(duckDir, f);
      return !fs.existsSync(src) || (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size);
    });
  if (jaEsta) return duckDir;
  fs.mkdirSync(duckDir, { recursive: true });
  for (const f of WASM_FILES) {
    const src = path.join(DUCKDB_WASM_DIST, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(duckDir, f));
  }
  await esbuild.build({
    entryPoints: [path.join(DUCKDB_WASM_DIST, 'duckdb-browser.mjs')],
    outfile: path.join(duckDir, 'duckdb-browser.mjs'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
  });
  return duckDir;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

// ---- Imagens locais (/brand/…): EMBUTIDAS no publish -----------------------
// No editor o Vite serve web/public/ direto, então `/brand/capes.svg` funciona.
// No publicado não: um caminho ABSOLUTO cai na raiz de quem serve o arquivo
// (e o 📦 é um HTML solto, que nem servidor tem). Em vez de copiar arquivos e
// reescrever caminhos por ambiente, a imagem entra como data URI — mesma
// decisão já tomada para os GeoJSON, e o snapshot continua sendo UM arquivo.
const BRAND_DIR = path.join(ROOT, 'web', 'public', 'brand');
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/**
 * Troca `](/brand/arquivo)` pelo data URI do arquivo, no FONTE markdown —
 * assim vale para o 📦 (render no build) e para o ☁ (render no browser), que
 * partem os dois do mesmo texto. Arquivo ausente fica como está: a página
 * publica com a imagem quebrada em vez de falhar o publish inteiro, e o aviso
 * sai no log de quem publicou.
 */
export function inlineBrandAssets(mdSource) {
  // Duas formas de citar a imagem: markdown `![alt](/brand/x.svg)` e atributo
  // `<img src="/brand/x.svg">` (a que permite width/height).
  return String(mdSource).replace(/(?:\]\(|src=["']?)\/brand\/([A-Za-z0-9._-]+)(?=[)"'\s>])/g, (whole, file) => {
    const full = path.join(BRAND_DIR, file);
    const mime = MIME[path.extname(file).toLowerCase()];
    if (!mime || !fs.existsSync(full)) {
      console.warn(`[publish] /brand/${file} não encontrado — rode: node scripts/fetch_brand_assets.mjs`);
      return whole;
    }
    const uri = `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
    return whole.replace(`/brand/${file}`, uri);
  });
}

/** CSS comum dos apps publicados. Os VALORES vêm de shared/designTokens.js —
 *  a mesma fonte do editor, para os 3 ambientes concordarem no visual como já
 *  concordam no SQL. */
export function publishCss(theme) {
  const vars = Object.entries(themeVars(theme))
    .map(([k, v]) => `    ${k}:${v};`)
    .join('\n');
  return `
  :root{
${vars}
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font-family:'Inter',-apple-system,'Segoe UI',Roboto,sans-serif;font-size:14px}
  .wrap{max-width:980px;margin:0 auto;padding:28px 24px 80px}
  h1{font-size:26px;margin:0 0 8px}
  h2{font-size:19px;margin:26px 0 10px}
  p{line-height:1.5}
  .pub-banner{background:var(--card);border:1px solid var(--border);border-radius:8px;padding:8px 14px;color:var(--muted);font-size:12px;margin-bottom:18px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
  .bigvalue{display:inline-block;vertical-align:top;min-width:160px;margin:8px 12px 8px 0;padding:14px 18px;border-radius:10px;background:var(--card);border:1px solid var(--border)}
  .bv-title{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
  .bv-value{font-size:26px;font-weight:700;margin-top:4px}
  .relgraph{display:flex;flex-wrap:wrap;background:var(--card);border:1px solid var(--border);border-radius:10px;margin:12px 0;overflow:hidden}.relgraph-canvas{flex:3 1 420px;min-width:0;padding:6px}.relgraph-panel{flex:1 0 240px;box-shadow:-1px 0 0 var(--border),0 -1px 0 var(--border);padding:16px;font-size:13px;overflow:auto;max-height:520px}.relgraph-panel h3{margin:8px 0 4px;font-size:16px}.relgraph-value{font-size:22px;font-weight:700;margin:2px 0 8px;font-variant-numeric:tabular-nums}.relgraph-badge{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);border:1px solid var(--border);border-radius:100px;padding:1px 8px}.relgraph-panel ul{list-style:none;margin:8px 0;padding:0}.relgraph-panel li{display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid var(--border)}.relgraph-panel li button{background:none;border:0;padding:0;text-align:left;color:inherit;cursor:pointer;font-size:12px}.relgraph-panel li button:hover{text-decoration:underline}.relgraph-panel li span{font-size:12px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}.relgraph-link{display:inline-block;margin:0 0 8px;font-size:12px;font-weight:600}.relgraph-reset{margin-top:8px;font-size:12px;cursor:pointer;background:none;border:1px solid var(--border);border-radius:6px;padding:3px 8px;color:inherit}
  .chart{height:320px;background:var(--card);border:1px solid var(--border);border-radius:10px;margin:10px 0;padding:6px}
  .dropdown{margin:14px 0}
  select,input,button{font:inherit}
  select,input{padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--card);color:var(--text)}
  table.grid{border-collapse:collapse;width:100%;font-size:13px;background:var(--card);border:1px solid var(--border);border-radius:8px;overflow:hidden}
  .grid th,.grid td{border-bottom:1px solid var(--border);padding:7px 10px;text-align:left;white-space:nowrap}
  .grid th{background:var(--bg);font-weight:600}
  .grid th.num,.grid td.num{text-align:right;font-variant-numeric:tabular-nums}
  .grid th.ctr,.grid td.ctr{text-align:center}
  .grid th[data-sort]{cursor:pointer;user-select:none}
  .grid th[data-sort]:hover{color:var(--data)}
  .grid th.sorted{color:var(--data)}
  .grid th .sort-ind{font-size:10px;opacity:.85}
  .grid td.wrap{white-space:normal;min-width:220px}
  .dt-toolbar{display:flex;gap:10px;align-items:center;margin:10px 0 0}
  .dt-toolbar input{width:220px}
  .dt-pager{display:flex;gap:10px;align-items:center;justify-content:flex-end;margin:6px 0 0}
  .dt-pager button{min-width:28px;padding:2px 8px}
  .dt-toolbar button{cursor:pointer;border:1px solid var(--border);background:var(--card);color:var(--text);padding:5px 12px;border-radius:6px}
  .ev-details{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:10px 14px;margin:12px 0}
  .ev-details summary{cursor:pointer;font-weight:600;font-size:13px;color:var(--primary)}
  .ev-details-body{padding-top:8px}
  .ev-grid{margin:14px 0}
  .ev-div{min-width:0}
  .ev-value{font-weight:700}
  .note{background:#eef6fc;border-left:3px solid var(--primary);border-radius:0 8px 8px 0;padding:10px 14px;margin:12px 0;font-size:13px}
  .card{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin:8px 0}
  .card-title{font-weight:600;margin-bottom:6px}
  .linkbtn{display:inline-block;margin:8px 8px 8px 0;padding:6px 14px;border:1px solid var(--primary);border-radius:6px;color:var(--primary);text-decoration:none}
  .muted{color:var(--muted)}
  .repeat{display:flex;flex-direction:column;gap:14px;margin:12px 0}
  .repeat.repeat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px}
  .repeat.repeat-grid .repeat-group{padding:8px 10px}
  .repeat.repeat-grid .repeat-title{font-size:12px;margin-bottom:4px}
  .repeat.repeat-grid .err{grid-column:1 / -1}
  .repeat-group{border:1px solid var(--border);border-radius:10px;padding:10px 14px;background:var(--card)}
  .repeat-title{font-weight:600;font-size:13px;color:var(--primary);margin-bottom:8px}
  #status{padding:40px;text-align:center;color:var(--muted)}
  .err{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;padding:10px 12px;border-radius:6px;font-family:ui-monospace,monospace;font-size:13px}
  .pb{display:flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--border);border-radius:8px;padding:8px 14px;margin-bottom:14px}
  .pb b{color:var(--primary)}
  .md a{color:var(--primary)}`;
}
