// ============================================
// API: /api/release - Última release de GitHub (APK)
// ============================================
// GET - Proxy server-side del último release público del repo
//      PalomaGest-APK en GitHub. Lo usa la app Android (APK) al
//      iniciar para detectar nuevas versiones y auto-actualizarse
//      (descarga del APK + instalación nativa).
//
// ¿Por qué un proxy y no llamar a GitHub desde el cliente?
// - Evita rate-limits de la API anónima de GitHub (60 req/h/IP)
// - Respuesta cacheada 5 minutos (revalidate) → máx 12 hits/h
// - Mismo origen/patrón que el resto de APIs que ya usa la APK
// - Permite token privado opcional (GITHUB_TOKEN) sin exponerlo
//
// ENDURECIMIENTO (v3.6.1 hotfix server-side):
// - GITHUB_TOKEN (opcional) sube el rate-limit a 5000 req/h.
// - Si GitHub falla (rate-limit, red, 404) NO se responde
//   "available:false" (eso congelaba el check de APKs ya instaladas
//   cuando la respuesta se cacheaba por ISR): se construye una
//   respuesta de RESPALDO con la versión desplegada (APP_VERSION) y
//   la URL del asset por patrón
//   releases/download/v{X}/PalomaGest-v{X}.apk — el naming es fijo
//   en este repo, así el APK siempre puede descubrir la actualización.
// - Si el release de GitHub es MÁS VIEJO que la versión desplegada
//   (deploy publicado antes que el release), también se responde con
//   el respaldo: la versión desplegada manda.
//
// Respuesta:
//   { version, tag, name, notes, apkUrl, apkSize, publishedAt,
//     changelog, currentVersion, available, source }
//     source: "github" | "fallback" (informativo, para depurar)
// ============================================
import { NextResponse } from 'next/server';
import { APP_VERSION, CHANGELOG } from '@/lib/version';

// Repo público donde se publican los releases del APK
const RELEASE_REPO = process.env.GITHUB_RELEASE_REPO || 'ReidelAlcantara/PalomaGest-APK';

// Cachear la respuesta 5 minutos (ISR) para no golpear GitHub en cada check
export const revalidate = 300;

interface GithubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  /** P0-A2: digest del asset según GitHub ("sha256:<hex>"). Presente
   *  en los releases modernos; si no viene, la APK se descarga sin
   *  verificación (el plugin nativo lo tolera). */
  digest?: string;
}

interface GithubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  assets?: GithubAsset[];
}

// Comparación semántica simple (server-side): true si a > b
function isNewer(a: string, b: string): boolean {
  const av = a.replace(/^v/i, '').split('.').map(Number);
  const bv = b.replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(av.length, bv.length); i++) {
    const x = av[i] || 0;
    const y = bv[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

// Respuesta de respaldo construida localmente (sin depender de GitHub).
// v4.9.0 (PG-15, auditoría 2026-11-28): SIN DIGEST NO HAY ACTUALIZACIÓN.
// ANTES el respaldo respondía available:true + apkSha256:null y el
// plugin nativo "toleraba" la ausencia → la APK se instalaba sin
// verificar integridad. AHORA: available:false con reason — el cliente
// no ofrece la instalación hasta que la API de GitHub vuelva a dar el
// digest del asset. La URL se conserva solo con fines informativos.
// Trade-off documentado: si GitHub está caído, la actualización se
// pospone (nunca se instala un artefacto inverificable).
function fallbackResponse(): NextResponse {
  const changelogEntry = CHANGELOG.find((c) => c.version === APP_VERSION) || null;
  const notes = changelogEntry
    ? [`### ${changelogEntry.title}`, '', ...changelogEntry.changes.map((c) => `- ${c}`)].join('\n')
    : '';
  return NextResponse.json({
    available: false,
    reason: 'digest-unavailable',
    version: APP_VERSION,
    tag: `v${APP_VERSION}`,
    name: changelogEntry?.title || `PalomaGest v${APP_VERSION}`,
    notes,
    // apkUrl null: NI LOS CLIENTES ANTIGUOS (que toleraban el digest
    // ausente) pueden descargar un artefacto inverificable — sin URL
    // su checkForUpdate no ofrece nada.
    apkUrl: null,
    apkSize: null,
    apkSha256: null, // sin digest verificable → NO se ofrece la instalación
    publishedAt: null,
    changelog: changelogEntry,
    currentVersion: APP_VERSION,
    source: 'fallback',
  });
}

/**
 * P0-A2: normaliza el digest de un asset de GitHub a un SHA-256
 * verificable por el plugin nativo ("sha256:<hex>" → "<hex>").
 * Solo se aceptan digests sha256; cualquier otra cosa → null
 * (descarga sin verificación, nunca bloqueada por un digest raro).
 */
function normalizeAssetDigest(digest: string | undefined): string | null {
  if (!digest) return null;
  const value = digest.trim().toLowerCase();
  if (!value.startsWith('sha256:')) return null;
  const hex = value.slice('sha256:'.length);
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

export async function GET() {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'PalomaGest-Release-Check',
  };
  // Token opcional: sube el rate-limit de 60 a 5000 req/h (solo en servidor)
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, {
      headers,
      next: { revalidate: 300 },
      // P0-I3: sin esto, un GitHub colgado dejaba el check de
      // actualización de la APK esperando para siempre
      signal: AbortSignal.timeout(10_000),
    });

    // GitHub inalcanzable / rate-limited / sin releases → respaldo local
    if (!res.ok) return fallbackResponse();

    const release: GithubRelease = await res.json();

    // tag "v3.6.0" → versión "3.6.0"
    const tag = release.tag_name || '';
    const version = tag.replace(/^v/i, '');

    // Release inválido o MÁS VIEJO que la versión desplegada → respaldo
    // (la versión desplegada manda: nunca ocultar una actualización real)
    if (!version || (!isNewer(version, APP_VERSION) && version !== APP_VERSION)) {
      return fallbackResponse();
    }

    // Buscar el asset .apk del release
    const apkAsset = (release.assets || []).find(
      (a) => (a.name || '').toLowerCase().endsWith('.apk')
    );
    if (!apkAsset?.browser_download_url) return fallbackResponse();

    // v4.9.0 (PG-15): digest OBLIGATORIO. Un release sin SHA-256
    // verificable (o con formato inválido) no se ofrece — y sin apkUrl
    // tampoco los clientes antiguos pueden descargarlo sin verificar.
    const apkSha256 = normalizeAssetDigest(apkAsset.digest);
    if (!apkSha256) {
      return NextResponse.json({
        available: false,
        reason: 'digest-missing',
        version,
        tag,
        name: release.name || '',
        notes: release.body || '',
        apkUrl: null,
        apkSize: apkAsset.size || null,
        apkSha256: null,
        publishedAt: release.published_at || null,
        changelog: CHANGELOG.find((c) => c.version === version) || null,
        currentVersion: APP_VERSION,
        source: 'github',
      });
    }

    // Changelog local de esa versión (si ya está publicada en version.ts)
    const changelogEntry = CHANGELOG.find((c) => c.version === version) || null;

    return NextResponse.json({
      available: true,
      version,
      tag,
      name: release.name || '',
      notes: release.body || '',
      apkUrl: apkAsset.browser_download_url,
      apkSize: apkAsset.size || null,
      apkSha256,
      publishedAt: release.published_at || null,
      changelog: changelogEntry,
      currentVersion: APP_VERSION,
      source: 'github',
    });
  } catch {
    // Fallo de red / build sin salida a internet → respaldo local
    return fallbackResponse();
  }
}
