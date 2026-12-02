#!/usr/bin/env node
// ============================================
// verify-logs.mjs — COMPUERTA DE LOGS SENSIBLES (B3, ítem 7, plan fase 4)
// ============================================
// Barrido estático BLOQUEANTE (patrón verify-sw.mjs): ningún console.*
// de src/ (fuera de tests) puede registrar identificadores de usuarios,
// pagos o credenciales. El informe de auditoría (ítem 7 de §7) exigía
// revisar los 205 console.* — el barrido manual encontró 14 filtraciones
// reales; esta compuerta impide que la clase completa vuelva a entrar.
//
// CÓMO ANALIZA cada llamada:
//   1. Extrae el texto de argumentos con paréntesis balanceados
//      (soporta llamadas multilínea).
//   2. Quita los literales '...' y "..." — el TEXTO fijo de un mensaje
//      no filtra nada ("Token inválido" es legal).
//   3. De los template literals conserva SOLO las interpolaciones
//      ${...} — el texto plano es mensaje, la interpolación es VALOR
//      real en runtime ("usuario ${user.id}" SÍ filtra).
//   4. En el texto de código restante busca identificadores sensibles
//      como variables/propiedades (userId, user.id, chargeId, token,
//      secret, password, payload, body, initData, transactionUuid,
//      observaciones…).
//
// Validada en AMBOS sentidos contra el código v4.22.1: pasa contra el
// código actual (14 hallazgos corregidos en esta versión) y FALLA contra
// una línea maliciosa sintética (console.log('x', userId) en un archivo
// temporal de prueba).
// ============================================

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');

// Identificadores cuyo VALOR no puede viajar a un log. Word-boundary
// para no marcar identificadores que solo CONTIENEN el término
// (p. ej. "expiresAt" no contiene "token"; "userId" sí es userId).
const SENSITIVE = [
  'userId',
  'user\\.id',
  'initData',
  'init_data',
  'chargeId',
  'transactionUuid',
  'transaction_uuid',
  'remoteId',
  'telegramId',
  'token',
  'secret',
  'password',
  'payload',
  'body',
  'credential',
  'apiKey',
  'sessionToken',
  'accessToken',
  'refreshToken',
  'observaciones',
];
const SENSITIVE_RE = new RegExp(`\\b(${SENSITIVE.join('|')})\\b`, 'g');

const CALL_RE = /console\.(log|warn|error|info|debug)\s*\(/g;

/** ¿Archivo de código (no test)? */
function isCodeFile(name) {
  if (!name.endsWith('.ts') && !name.endsWith('.tsx')) return false;
  if (name.includes('.test.') || name.includes('.spec.')) return false;
  return true;
}

/** Recorre src/ coleccionando archivos de código (sin __tests__). */
function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__') continue; // tests: asserts legítimos
      walk(full, acc);
    } else if (isCodeFile(entry)) {
      acc.push(full);
    }
  }
  return acc;
}

/** Extrae el texto entre paréntesis balanceados que abre en `openIdx`. */
function extractArgs(src, openIdx) {
  let depth = 0;
  let i = openIdx;
  let inS = false, inD = false, inB = false;
  let out = '';
  while (i < src.length) {
    const ch = src[i];
    const escaped = i > 0 && src[i - 1] === '\\';
    if (!inS && !inD && !inB) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) return out;
      } else if (ch === "'" && !escaped) inS = true;
      else if (ch === '"' && !escaped) inD = true;
      else if (ch === '`') inB = true;
      out += ch;
    } else {
      if (inS && ch === "'" && !escaped) inS = false;
      else if (inD && ch === '"' && !escaped) inD = false;
      else if (inB && ch === '`' && !escaped) inB = false;
      out += ch;
    }
    i++;
  }
  return out; // sin cierre: sintaxis rota, tsc la caza antes
}

/** Quita literales de cadena; de los template literals deja SOLO las
 * interpolaciones ${...} (el texto plano es mensaje, no valor).
 * ANTES de quitar los literales normaliza el acceso por corchetes con
 * clave literal — user['id'] → user.id — para que esa notación no evade
 * la detección (hallazgo Codex P2 del PR #20: si el literal 'id' se
 * elimina primero, queda user[] y \buser\.id\b no coincide). */
function stripStrings(argText) {
  // user['id'] / user["id"] / session['token'] → user.id / session.token
  // (normalización SOLO para el análisis; el código fuente no se toca)
  let t = argText.replace(/\[\s*(['"])([A-Za-z_$][\w$]*)\1\s*\]/g, '.$2');
  t = t.replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  t = t.replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  t = t.replace(/`(?:[^`\\]|\\.)*?`/g, (m) => {
    const interps = m.match(/\$\{[^}]*\}/g) || [];
    return interps.join(' ');
  });
  return t;
}

const findings = [];
let nCalls = 0;

for (const file of walk(SRC)) {
  const src = readFileSync(file, 'utf8');
  const rel = file.slice(ROOT.length + 1);
  let m;
  CALL_RE.lastIndex = 0;
  while ((m = CALL_RE.exec(src)) !== null) {
    nCalls++;
    const openIdx = m.index + m[0].length - 1; // índice del '('
    const args = extractArgs(src, openIdx);
    const code = stripStrings(args);
    SENSITIVE_RE.lastIndex = 0;
    let hit;
    while ((hit = SENSITIVE_RE.exec(code)) !== null) {
      const line = src.slice(0, m.index).split('\n').length;
      findings.push(`${rel}:${line} — console.${m[1]} registra "${hit[1]}"`);
    }
  }
}

if (findings.length > 0) {
  console.error(`\n[verify-logs] FALLA: ${findings.length} llamada(s) console.* con identificadores sensibles:\n`);
  for (const f of findings) console.error(`  - ${f}`);
  console.error(
    '\nLos logs de servidor no pueden llevar identificadores de usuarios, pagos o credenciales\n' +
      '(ítem 7 del informe §7 / B3 del plan fase 4). Loguea el EVENTO operativo (propósito,\n' +
      'timestamp, código de estado) — el identificador ya vive en el contexto de la request.\n'
  );
  process.exit(1);
}

console.log(`[verify-logs] OK: ${nCalls} llamadas console.* en src/, 0 con identificadores sensibles.`);
