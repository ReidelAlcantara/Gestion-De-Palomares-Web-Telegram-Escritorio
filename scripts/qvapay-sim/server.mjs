// ============================================
// SERVIDOR DEL HARNESS DEL SIMULADOR QVAPAY
// ============================================
// Sirve scripts/qvapay-sim/index.html en http://localhost:3311
// (el origen que el CSP de desarrollo de next.config.ts permite
// como frame-ancestor para embeber la mini-app).
//
// Uso:   node scripts/qvapay-sim/server.mjs
// Luego: http://localhost:3311  (con next dev corriendo en :3000)
//
// Requisitos del lado de la mini-app (dev):
//   - .env.development.local con QVAPAY_APP_SECRET=local-harness-secret
//     y QVAPAY_APP_UUID (para que /api/auth/qvapay verifique el
//     init_data que firma este harness).
//   - El usuario simulado se configura en index.html (SIM_USER):
//     por defecto la cuenta vinculada real del desarrollador.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PORT = Number(process.env.PORT || 3311);
const HERE = dirname(fileURLToPath(import.meta.url));
const INDEX = join(HERE, 'index.html');

const server = createServer(async (req, res) => {
  if (req.url && req.url.split('?')[0] !== '/') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — el harness es una sola página: /');
    return;
  }
  try {
    const html = await readFile(INDEX);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(html);
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('500 — no se pudo leer index.html');
  }
});

server.listen(PORT, () => {
  console.log(`Harness del simulador QvaPay: http://localhost:${PORT}`);
  console.log('(la mini-app debe correr en http://localhost:3000 — next dev)');
});
