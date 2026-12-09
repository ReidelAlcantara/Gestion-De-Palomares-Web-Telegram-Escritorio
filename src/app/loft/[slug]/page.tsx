// ============================================
// PÁGINA PÚBLICA DEL PALOMAR — /loft/[slug] (V5 Fase F, P6-1)
// ============================================
// Perfil público OPT-IN del plan V5 §6.6: portada, ejemplares
// destacados (máx 6) y estadísticas de temporada — la extensión del
// enlace público de ficha para «presumir linaje y temporada».
// - Server component: consulta directa a BD por slug (unique).
// - Slug inexistente → 404 (notFound()) — retiro (DELETE) inmediato.
// - force-dynamic: sin prerender en build (la BD no existe en CI) y
//   siempre fresco (el opt-out no deja página zombie).
// - Privacidad por defecto: displayName público elegido por el dueño
//   (NUNCA username ni contacto); la bio es la que el dueño escribió
//   para esta página; el punto de captura jamás se publica (las
//   estadísticas de temporada solo agregan números y nombres).
// - generateMetadata: título/descripción/portada para la
//   previsualización del enlace en WhatsApp/Telegram (P6-6, «tarjeta
//   para presumir»).
// ============================================
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { db } from '@/lib/db';
import { optimizedImageUrl } from '@/lib/image-url';
import { computeVelocityMPerMin, aggregateVelocity } from '@/lib/speed';
import { MAX_FEATURED_PIGEONS } from '@/lib/auctions';

export const dynamic = 'force-dynamic';

/** Datos del perfil público (una consulta por slug). */
async function loadPublicLoft(slug: string) {
  try {
    return await db.publicLoftProfile.findUnique({
      where: { slug },
      select: {
        userId: true,
        slug: true,
        displayName: true,
        bio: true,
        coverUrl: true,
        featuredPigeons: true,
        showSeasonStats: true,
        createdAt: true,
      },
    });
  } catch {
    // BD inalcanzable (cold start) → 404 discreto antes que un 500 feo
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const profile = await loadPublicLoft(slug);
  if (!profile) return { title: 'Palomar no disponible · PalomaGest' };
  return {
    title: `${profile.displayName} · PalomaGest`,
    description:
      profile.bio?.slice(0, 160) ||
      'Perfil público del palomar: ejemplares destacados y temporada.',
    // Privacidad: opt-in manual para COMPARTIR, no para buscadores —
    // mismo criterio de la ficha pública de ejemplar.
    robots: { index: false, follow: false },
    openGraph: {
      title: `${profile.displayName} · PalomaGest`,
      description: profile.bio?.slice(0, 160) || 'Perfil público del palomar.',
      images: profile.coverUrl ? [{ url: profile.coverUrl }] : undefined,
    },
  };
}

export default async function PublicLoftPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const profile = await loadPublicLoft(slug);
  if (!profile) notFound();

  const userId = profile.userId;

  // Ejemplares destacados: solo los PROPIOS y vivos (la validación de
  // propiedad la hace la ruta al editar; aquí se re-verifica — nunca
  // confiar en JSON viejo) — máx 6 (techo del contrato).
  const featuredIds = Array.isArray(profile.featuredPigeons)
    ? (profile.featuredPigeons as string[]).slice(0, MAX_FEATURED_PIGEONS)
    : [];
  const featured = featuredIds.length
    ? await db.pigeon.findMany({
        where: { id: { in: featuredIds }, userId, deletedAt: null },
        select: {
          id: true,
          name: true,
          ringNumber: true,
          color: true,
          breed: true,
          photo: true,
          shareToken: true,
        },
      })
    : [];
  // Conservar el orden elegido por el dueño (findMany no lo garantiza).
  const byId = new Map(featured.map((p) => [p.id, p]));
  const featuredOrdered = featuredIds
    .map((id) => byId.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p);

  // Tamaño del palomar + insignias ganadas (vitrina pública P6-7).
  const [pigeonCount, badges] = await Promise.all([
    db.pigeon.count({ where: { userId, deletedAt: null } }),
    db.userBadge.findMany({
      where: { userId },
      include: { badge: { select: { nameEs: true } } },
      orderBy: { earnedAt: 'desc' },
      take: 8,
    }),
  ]);

  // Estadísticas de temporada (opt-in granular): la ÚLTIMA temporada
  // del dueño (o las jornadas sueltas si aún no arma temporada), con
  // el MISMO motor de velocidad de la Fase D — top 3 seductores.
  let seasonStats: {
    seasonName: string;
    rounds: number;
    captures: number;
    top: Array<{ name: string; avg: number | null; best: number | null }>;
  } | null = null;

  if (profile.showSeasonStats) {
    const season = await db.season.findFirst({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true },
    });
    const rounds = await db.round.findMany({
      where: { userId, deletedAt: null, seasonId: season?.id ?? null },
      select: { id: true, distanceKm: true, releaseTime: true },
    });
    const roundIds = rounds.map((r) => r.id);
    const captures = roundIds.length
      ? await db.capture.findMany({
          where: { userId, deletedAt: null, roundId: { in: roundIds } },
          select: { id: true, capturerPigeonId: true, captureTime: true, roundId: true },
        })
      : [];

    const roundById = new Map(rounds.map((r) => [r.id, r]));
    const byCaptor = new Map<string, { pigeonId: string; velocities: Array<number | null> }>();
    for (const c of captures) {
      const round = c.roundId != null ? roundById.get(c.roundId) : undefined;
      const velocity = round
        ? computeVelocityMPerMin(round.distanceKm, round.releaseTime, c.captureTime)
        : null;
      const agg =
        byCaptor.get(c.capturerPigeonId) ?? { pigeonId: c.capturerPigeonId, velocities: [] };
      agg.velocities.push(velocity);
      byCaptor.set(c.capturerPigeonId, agg);
    }

    const captorIds = [...byCaptor.keys()];
    const pigeons = captorIds.length
      ? await db.pigeon.findMany({
          where: { id: { in: captorIds }, userId, deletedAt: null },
          select: { id: true, name: true },
        })
      : [];
    const nameById = new Map(pigeons.map((p) => [p.id, p.name]));

    const top = [...byCaptor.values()]
      .map((agg) => {
        const { avg, best } = aggregateVelocity(agg.velocities);
        return { name: nameById.get(agg.pigeonId) ?? '—', avg, best };
      })
      .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1))
      .slice(0, 3);

    seasonStats = {
      seasonName: season?.name ?? 'Jornadas sueltas',
      rounds: rounds.length,
      captures: captures.length,
      top,
    };
  }

  return (
    <div className="min-h-screen bg-[oklch(0.13_0.025_280)] text-white aurora-bg">
      <div className="max-w-md mx-auto px-5 py-10 space-y-6">
        {/* Marca */}
        <header className="text-center space-y-1">
          <p className="text-[10px] font-black uppercase tracking-[0.35em] text-neon-cyan/70">
            PalomaGest · Palomar
          </p>
          <h1 className="text-2xl font-black uppercase tracking-tight">
            {profile.displayName}
          </h1>
          {profile.bio && (
            <p className="text-xs text-white/60 leading-relaxed">{profile.bio}</p>
          )}
        </header>

        {/* Portada */}
        <div className="relative h-40 mx-auto rounded-3xl overflow-hidden border-2 holo-border shadow-2xl"
          style={{ borderColor: 'oklch(0.65 0.29 350 / 0.4)' }}>
          {profile.coverUrl ? (
            <img
              src={optimizedImageUrl(profile.coverUrl, 800) ?? profile.coverUrl}
              alt={profile.displayName}
              className="size-full object-cover"
            />
          ) : (
            <div className="size-full flex items-center justify-center bg-white/5 text-6xl font-black text-white/20">
              {profile.displayName.slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>

        {/* Números del palomar */}
        <div className="glass-card rounded-2xl p-5 grid grid-cols-2 gap-4 text-center">
          <div>
            <p className="text-2xl font-black text-fuchsia-300">{pigeonCount}</p>
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
              ejemplares
            </p>
          </div>
          <div>
            <p className="text-2xl font-black text-cyan-300">{badges.length}</p>
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
              insignias
            </p>
          </div>
        </div>

        {/* Insignias ganadas (vitrina pública) */}
        {badges.length > 0 && (
          <div className="glass-card rounded-2xl p-5">
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-3">
              Insignias
            </p>
            <div className="flex flex-wrap gap-2">
              {badges.map((b) => (
                <span
                  key={b.id}
                  className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-amber-500/15 text-amber-300"
                >
                  🏅 {b.badge.nameEs}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Ejemplares destacados */}
        {featuredOrdered.length > 0 && (
          <section className="space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
              Ejemplares destacados
            </p>
            <div className="grid grid-cols-2 gap-3">
              {featuredOrdered.map((p) => (
                <div
                  key={p.id}
                  className="glass-card rounded-2xl p-3 space-y-2 overflow-hidden"
                >
                  <div className="aspect-square rounded-xl overflow-hidden bg-white/5">
                    {p.photo ? (
                      <img
                        src={optimizedImageUrl(p.photo, 300) ?? p.photo}
                        alt={p.name}
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="size-full flex items-center justify-center text-3xl font-black text-white/20">
                        {p.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-sm font-black truncate">{p.name}</p>
                    <p className="text-[10px] text-white/50 truncate">
                      {p.ringNumber ? `Anilla ${p.ringNumber} · ` : ''}
                      {p.color}
                    </p>
                    {/* Tarjeta de ejemplar (P6-6): si el dueño activó el
                        enlace público, el visitante sigue hasta la ficha. */}
                    {p.shareToken && (
                      <Link
                        href={`/p/${p.shareToken}`}
                        className="inline-block text-[10px] font-black uppercase tracking-widest text-fuchsia-300 hover:text-fuchsia-200"
                      >
                        Ver ficha →
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Estadísticas de temporada (opt-in granular) */}
        {seasonStats && (
          <div className="glass-card rounded-2xl p-5 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
              Temporada · {seasonStats.seasonName}
            </p>
            <div className="flex gap-4 text-center">
              <div className="flex-1">
                <p className="text-xl font-black text-cyan-300">{seasonStats.rounds}</p>
                <p className="text-[10px] uppercase tracking-widest text-white/40">jornadas</p>
              </div>
              <div className="flex-1">
                <p className="text-xl font-black text-fuchsia-300">{seasonStats.captures}</p>
                <p className="text-[10px] uppercase tracking-widest text-white/40">capturas</p>
              </div>
            </div>
            {seasonStats.top.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/40 pt-1">
                  Seductores con velocidad
                </p>
                {seasonStats.top.map((p, i) => (
                  <div
                    key={`${p.name}-${i}`}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="font-bold truncate">
                      {i + 1}. {p.name}
                    </span>
                    <span className="text-white/70 font-mono text-xs">
                      {p.avg != null ? `${p.avg.toFixed(0)} m/min` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Pie de marca */}
        <footer className="text-center space-y-3 pt-4 pb-8">
          <p className="text-[9px] font-black uppercase tracking-[0.3em] text-white/30">
            Perfil compartido con PalomaGest
          </p>
          <Link
            href="/"
            className="inline-block px-6 py-3 rounded-2xl bg-fuchsia-500/20 border border-fuchsia-400/30 text-[11px] font-black uppercase tracking-widest text-fuchsia-200 hover:bg-fuchsia-500/30 transition-colors"
          >
            Gestionar mi palomar gratis
          </Link>
        </footer>
      </div>
    </div>
  );
}
