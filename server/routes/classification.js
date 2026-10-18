// Classificação LGPD para o gatellm (gateway de modelo do Claude Code).
//   GET  /api/classification               retrato global (arquivos, prefixos, projetos)
//   POST /api/classification/fingerprints  hashes dos valores de colunas pessoais ({salt})
//   GET  /api/projects/:project/classification  fontes e colunas de um projeto
import { Router } from 'express';
import { globalClassification, fingerprintHashes, projectClassification } from '../classification.js';

const router = Router();

router.get('/', async (_req, res) => {
  try {
    res.json(await globalClassification());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/fingerprints', async (req, res) => {
  const salt = String(req.body?.salt || '');
  if (!/^[A-Za-z0-9]{16,128}$/.test(salt)) return res.status(400).json({ error: 'salt: 16 a 128 caracteres alfanuméricos' });
  try {
    res.json(await fingerprintHashes(salt));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

export async function projectClassificationHandler(req, res) {
  try {
    res.json(await projectClassification(req.params.project));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

export default router;
