// Varre o acervo e avalia os `breaks` verificados de TODO viewblock semântico
// (SPEC_breaks_verificados §3.3) — é o que alcança páginas do wizard e
// artesanais, que o build do relatório spec-driven não vê.
//
//   npm run audit:breaks
//
// Mesmo código do build (shared/breakChecks.js): lê o MARCADOR da página, mede
// o dado com uma query por bloco e imprime
//   projeto · página · bloco · estilo · medido · limite · use
// Aviso não é erro: sai com código 0 mesmo com avisos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(path.join(ROOT, 'server')); // fontes .sql com caminho relativo contam com o cwd do server

const { registerAllProjects, runQuery, PROJECTS_DIR } = await import('../server/db.js');
const { loadCatalogs } = await import('../server/semantic.js');
const { sampleize } = await import('../server/reportApply.js');
const { blocosDaPagina, medidasDe, sqlMedidas, avaliarBreaks } = await import('../shared/breakChecks.js');

// O registro do boot fala muito; aqui só interessa o resultado.
const log = console.log;
const err = console.error;
console.log = () => {};
console.error = () => {};
await registerAllProjects();
console.log = log;
console.error = err;

function paginas(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...paginas(path.join(dir, e.name), r));
    else if (e.name.endsWith('.md')) out.push(r);
  }
  return out.sort();
}

const avisos = [];
const naoVerificados = [];
let blocos = 0;
for (const proj of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  const pagesDir = path.join(PROJECTS_DIR, proj, 'pages');
  if (!fs.existsSync(pagesDir)) continue;
  const catalogos = new Map(loadCatalogs(proj).filter((m) => m.valid).map((m) => [m.model, m.catalog]));
  for (const pagina of paginas(pagesDir)) {
    const md = fs.readFileSync(path.join(pagesDir, pagina), 'utf8');
    for (const { meta, sql } of blocosDaPagina(md)) {
      blocos++;
      const catalog = catalogos.get(meta.source?.name) || null;
      const medidas = medidasDe(meta);
      let linha = null;
      let erroMedicao = null;
      if (medidas && sql) {
        try {
          linha = (await runQuery(sqlMedidas(sampleize(sql, []), medidas), proj)).rows[0] || null;
        } catch (e) {
          erroMedicao = String(e.message).split('\n')[0];
        }
      }
      const r = avaliarBreaks(meta, { medidas, linha, catalog, erroMedicao });
      for (const a of r.avisos) avisos.push({ projeto: proj, pagina, ...a });
      if (r.naoVerificado) naoVerificados.push({ projeto: proj, pagina, bloco: meta.id, estilo: meta.style, motivo: r.naoVerificado });
      if (!catalog) naoVerificados.push({ projeto: proj, pagina, bloco: meta.id, estilo: meta.style, motivo: `catálogo "${meta.source?.name}" ausente ou inválido — checks de natureza/agregação não rodaram` });
    }
  }
}

log('projeto · página · bloco · estilo · medido · limite · use');
for (const a of avisos) log([a.projeto, a.pagina, a.bloco, a.estilo, a.medido, a.limite, a.use].join(' · '));
if (naoVerificados.length) {
  log('\nnão verificados:');
  for (const n of naoVerificados) log(`  ${n.projeto} · ${n.pagina} · ${n.bloco} · ${n.estilo} — ${n.motivo}`);
}
log(`\n${blocos} viewblock(s) semântico(s) avaliado(s); ${avisos.length} aviso(s); ${naoVerificados.length} não verificado(s).`);
process.exit(0);
