// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0, N-10 + PG-23)
// readJsonWithByteLimit: rechazo por Content-Length, rechazo POR STREAM
// (chunked sin header) y parseo normal dentro del tope.
// ============================================
import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { readJsonWithByteLimit, BodyTooLargeError, BodyNotJsonError } from '@/lib/body-limit';

function jsonRequest(body: string, opts: { contentLength?: string | null } = {}) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (opts.contentLength !== null && opts.contentLength !== undefined) {
    headers.set('content-length', opts.contentLength);
  }
  // NextRequest acepta un ReadableStream como body: simula chunked
  return new NextRequest('https://palomagest.test/api/settings/import', {
    method: 'POST',
    headers,
    body: new TextEncoder().encode(body),
    duplex: 'half',
  });
}

const LIMIT = 1000;

describe('N-10: readJsonWithByteLimit', () => {
  it('body dentro del tope → parsea normalmente', async () => {
    const req = jsonRequest('{"appName":"PalomaGest"}', { contentLength: '24' });
    await expect(readJsonWithByteLimit(req, LIMIT)).resolves.toEqual({ appName: 'PalomaGest' });
  });

  it('Content-Length MAYOR al tope → rechazo inmediato sin leer el stream', async () => {
    const req = jsonRequest('{"a":1}', { contentLength: String(LIMIT + 1) });
    await expect(readJsonWithByteLimit(req, LIMIT)).rejects.toThrow(BodyTooLargeError);
  });

  it('N-10 (LA corrección): SIN Content-Length (chunked), body mayor al tope → rechazo ANTES del JSON.parse', async () => {
    // 4 KB de JSON "válido" con pocos registros (el límite de REGISTROS
    // no lo atraparía — era el hueco real del hallazgo)
    const big = JSON.stringify({ appName: 'PalomaGest', pad: 'x'.repeat(4000) });
    expect(big.length).toBeGreaterThan(LIMIT);
    const req = jsonRequest(big, { contentLength: null });
    await expect(readJsonWithByteLimit(req, LIMIT)).rejects.toThrow(BodyTooLargeError);
  });

  it('sin Content-Length, body dentro del tope → parsea (chunked legítimo)', async () => {
    const req = jsonRequest('{"ok":true}', { contentLength: null });
    await expect(readJsonWithByteLimit(req, LIMIT)).resolves.toEqual({ ok: true });
  });

  it('JSON inválido dentro del tope → BodyNotJsonError (400 del caller, no 500)', async () => {
    const req = jsonRequest('no-soy-json{{', { contentLength: '13' });
    await expect(readJsonWithByteLimit(req, LIMIT)).rejects.toThrow(BodyNotJsonError);
  });

  it('body exactamente en el tope → aceptado (límite inclusivo, no off-by-one)', async () => {
    const body = JSON.stringify({ n: 1 }); // 8 bytes
    const req = jsonRequest(body, { contentLength: String(body.length) });
    await expect(readJsonWithByteLimit(req, body.length)).resolves.toEqual({ n: 1 });
  });
});
