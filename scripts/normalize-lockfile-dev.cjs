// ============================================
// NORMALIZE LOCKFILE (workaround bug npm devOptional)
// ============================================
// npm install marca ciertas entradas de package-lock.json con
// "devOptional": true SIN el flag "dev". Al commitear ese lockfile,
// la instalación en CI/Vercel de producción (--omit=dev) resuelve
// paquetes de desarrollo como si fueran requeridos, o viceversa.
// Este script añade "dev": true a toda entrada que tenga
// "devOptional": true y no tenga ya "dev": true.
// Ejecutar SIEMPRE tras npm install, antes de commitear.
// ============================================
const fs = require('fs');
const path = 'package-lock.json';

const lock = JSON.parse(fs.readFileSync(path, 'utf8'));
let count = 0;

if (lock.packages && typeof lock.packages === 'object') {
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (entry && entry.devOptional === true && entry.dev !== true) {
      entry.dev = true;
      delete entry.devOptional; // dev:true la cubre
      count++;
    }
  }
}

fs.writeFileSync(path, JSON.stringify(lock, null, 2) + '\n');
console.log(`normalize-lockfile-dev: ${count} entradas normalizadas (devOptional → dev)`);
