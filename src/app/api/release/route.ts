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
// Respuesta:
//   { version, tag, name, notes, apkUrl, apkSize, publishedAt,
//     changelog, currentVersion, available }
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
}

interface GithubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  assets?: GithubAsset[];
}

export async function GET() {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'PalomaGest-Release-Check',
    };
    // Token opcional: sube el rate-limit de 60 a 5000 req/h (solo en servidor)
    const token = process.env.GITHUB_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, {
      headers,
      next: { revalidate: 300 },
    });

    if (!res.ok) {
      // Sin releases aún (404) u otro error → no es fatal, la app sigue igual
      return NextResponse.json({
        available: false,
        currentVersion: APP_VERSION,
        version: APP_VERSION,
        apkUrl: null,
      });
    }

    const release: GithubRelease = await res.json();

    // Buscar el asset .apk del release
    const apkAsset = (release.assets || []).find(
      (a) => (a.name || '').toLowerCase().endsWith('.apk')
    );

    // tag "v3.6.0" → versión "3.6.0"
    const tag = release.tag_name || '';
    const version = tag.replace(/^v/i, '');

    // Changelog local de esa versión (si ya está publicada en version.ts)
    const changelogEntry = CHANGELOG.find((c) => c.version === version) || null;

    return NextResponse.json({
      available: Boolean(apkAsset?.browser_download_url),
      version: version || APP_VERSION,
      tag,
      name: release.name || '',
      notes: release.body || '',
      apkUrl: apkAsset?.browser_download_url || null,
      apkSize: apkAsset?.size || null,
      publishedAt: release.published_at || null,
      changelog: changelogEntry,
      currentVersion: APP_VERSION,
    });
  } catch {
    // Fallo de red / build sin salida a internet → respuesta segura
    return NextResponse.json({
      available: false,
      currentVersion: APP_VERSION,
      version: APP_VERSION,
      apkUrl: null,
    });
  }
}
