// ============================================
// API: /api/version - Versión actual de la app
// ============================================
// GET - Retorna la versión actual compilada + changelog.
//        El cliente compara con su versión local y muestra
//        el dialog de actualización si hay una más nueva.
// ============================================
import { NextResponse } from 'next/server';
import { APP_VERSION, CHANGELOG } from '@/lib/version';

export async function GET() {
  return NextResponse.json({
    version: APP_VERSION,
    changelog: CHANGELOG,
    timestamp: new Date().toISOString(),
  });
}
