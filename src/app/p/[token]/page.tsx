// ============================================
// PÁGINA PÚBLICA DE FICHA — /p/[token] (v4.4.0, mejora 1)
// ============================================
// Versión web del perfil del ejemplar para compartir por WhatsApp/
// Telegram: quien recibe el enlace ve la ficha actualizada sin
// instalar nada. Datos MÍNIMOS (privacidad): nada de username,
// ubicación ni contacto del dueño — solo el nombre del palomar
// (que ya es el alias público de la app).
//
// - Server component: consulta directa a BD por shareToken (unique).
// - Token revocado o inexistente → 404 (notFound()).
// - force-dynamic: sin prerender en build (la BD no existe en CI) y
//   siempre fresco (revocación inmediata).
// - generateMetadata: título/descripción/imagen para la previsuali-
//   zación del enlace en los chats (og:image = foto del ejemplar).
// ============================================
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { db } from '@/lib/db';
import { calculateAge, conditionRoleGender, getSexLabel } from '@/lib/age-calculator';
import { optimizedImageUrl } from '@/lib/image-url';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

type PublicPigeon = {
  id: string;
  name: string;
  ringNumber: string | null;
  color: string;
  breed: string | null;
  sex: string;
  birthDate: Date | null;
  role: string;
  photo: string | null;
  status: string;
  observations: string | null;
  shareToken: string;
  deletedAt: Date | null;
};

async function loadPublicPigeon(token: string) {
  try {
    const pigeon = await db.pigeon.findFirst({
      where: { shareToken: token, deletedAt: null },
      select: {
        id: true, name: true, ringNumber: true, color: true, breed: true,
        sex: true, birthDate: true, role: true, photo: true, status: true,
        shareToken: true, deletedAt: true,
        // v4.9.0 (PG-24, auditoría 2026-11-28): las observaciones solo se
        // publican si el dueño lo activó expresamente (opt-in por enlace;
        // default FALSE). ANTES se exponían siempre — podían contener
        // notas médicas o privadas que el dueño no pretendía publicar.
        shareIncludeObservations: true,
        observations: true,
        user: { select: { loftName: true } },
        mother: { select: { name: true, breed: true, color: true } },
        father: { select: { name: true, breed: true, color: true } },
        _count: {
          select: {
            children: { where: { deletedAt: null } },
            sons: { where: { deletedAt: null } },
          },
        },
      },
    });
    if (pigeon && !pigeon.shareIncludeObservations) {
      // Privacidad por defecto: sin opt-in, la ficha pública no lleva
      // observaciones (el select las trae para decidir aquí, en un solo
      // round-trip, y NO se envían al render).
      return { ...pigeon, observations: null };
    }
    return pigeon;
  } catch {
    // BD inalcanzable (cold start) → 404 discreto antes que un 500 feo
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const pigeon = await loadPublicPigeon(token);
  if (!pigeon) return { title: 'Ficha no disponible · PalomaGest' };
  const role = conditionRoleGender(pigeon.role, pigeon.sex);
  const desc = `${pigeon.breed || 'Cruza'} · ${pigeon.color} · ${getSexLabel(pigeon.sex)} · ${role}`;
  return {
    title: `${pigeon.name} · Ficha de Ejemplar`,
    description: `${pigeon.ringNumber ? `Anilla ${pigeon.ringNumber} · ` : ''}${desc}`,
    // v4.9.0 (PG-24): ficha pública NO indexable por buscadores — el
    // enlace es para compartirlo manualmente, no para rankear en Google
    // datos de ejemplares del palomar.
    robots: { index: false, follow: false },
    openGraph: {
      title: `${pigeon.name} · PalomaGest`,
      description: desc,
      images: pigeon.photo ? [{ url: pigeon.photo }] : undefined,
    },
  };
}

export default async function PublicPigeonPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const pigeon = await loadPublicPigeon(token);
  if (!pigeon || !pigeon.shareToken) notFound();

  const role = conditionRoleGender(pigeon.role, pigeon.sex);
  const age = pigeon.birthDate ? calculateAge(new Date(pigeon.birthDate)) : null;
  const isActive = pigeon.status === 'ACTIVE';
  const offspring = (pigeon._count.children ?? 0) + (pigeon._count.sons ?? 0);
  const padre = pigeon.father?.name ?? 'Desconocido';
  const madre = pigeon.mother?.name ?? 'Desconocida';

  return (
    <div className="min-h-screen bg-[oklch(0.13_0.025_280)] text-white aurora-bg">
      <div className="max-w-md mx-auto px-5 py-10 space-y-6">
        {/* Marca */}
        <header className="text-center space-y-1">
          <p className="text-[10px] font-black uppercase tracking-[0.35em] text-neon-cyan/70">
            Pigeon Sentinel ID
          </p>
          <h1 className="text-2xl font-black uppercase tracking-tight">{pigeon.name}</h1>
          {pigeon.ringNumber && (
            <p className="text-xs font-bold tracking-widest text-white/60">
              Anilla {pigeon.ringNumber}
            </p>
          )}
        </header>

        {/* Foto */}
        <div className="relative size-44 mx-auto rounded-3xl overflow-hidden border-2 holo-border shadow-2xl"
          style={{ borderColor: 'oklch(0.65 0.29 350 / 0.4)' }}>
          {pigeon.photo ? (
            <img
              src={optimizedImageUrl(pigeon.photo, 400) ?? pigeon.photo}
              alt={pigeon.name}
              className="size-full object-cover"
            />
          ) : (
            <div className="size-full flex items-center justify-center bg-white/5 text-5xl font-black text-white/20">
              {pigeon.name.slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>

        {/* Chips */}
        <div className="flex flex-wrap justify-center gap-2">
          <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-fuchsia-500/15 text-fuchsia-300">
            {role}
          </span>
          <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-violet-500/15 text-violet-300">
            {getSexLabel(pigeon.sex)}
          </span>
          {age && (
            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-white/10 text-white/70">
              {age.label}
            </span>
          )}
          <span
            className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
              isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
            }`}
          >
            {isActive ? 'Activo' : 'Archivo histórico'}
          </span>
        </div>

        {/* Ficha */}
        <dl className="glass-card rounded-2xl p-5 space-y-2 text-sm">
          <Row label="Raza" value={pigeon.breed || 'Cruza / Desconocida'} />
          <Row label="Color" value={pigeon.color} />
          {pigeon.birthDate && (
            <Row
              label="Nacimiento"
              value={new Date(pigeon.birthDate).toLocaleDateString('es-ES', {
                day: 'numeric', month: 'long', year: 'numeric',
              })}
            />
          )}
          <Row label="Padre" value={padre} />
          <Row label="Madre" value={madre} />
          <Row label="Descendencia" value={`${offspring} registrado${offspring !== 1 ? 's' : ''}`} />
          <Row label="Palomar" value={pigeon.user?.loftName || 'PalomaGest'} />
        </dl>

        {pigeon.observations && (
          <div className="glass-card rounded-2xl p-5">
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-2">
              Observaciones
            </p>
            <p className="text-sm leading-relaxed text-white/75 italic">{pigeon.observations}</p>
          </div>
        )}

        {/* Pie de marca */}
        <footer className="text-center space-y-3 pt-4 pb-8">
          <p className="text-[9px] font-black uppercase tracking-[0.3em] text-white/30">
            Ficha compartida con PalomaGest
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] last:border-0 pb-2 last:pb-0">
      <dt className="text-[10px] font-black uppercase tracking-widest text-white/40">{label}</dt>
      <dd className="text-sm font-bold text-right">{value}</dd>
    </div>
  );
}
