// ============================================
// API: /api/clubs/[slug]/public — Página pública del club (P4-4)
// (ruta física: /api/clubs/[id]/public — Next exige el MISMO nombre de
// slug al mismo nivel; el segmento lleva el SLUG del club, no su id)
// ============================================
// GET - Página PÚBLICA del club (sin autenticación): identidad del club,
//        miembros activos (solo nombre público del usuario) y los torneos
//        con su TABLA DE POSICIONES EN VIVO. Es la pieza «en la app y en
//        la página pública del club» del plan §6.4 P4-4 — el organizador
//        presume la tabla y los miembros la comparten.
//        Sin rate-limit de usuario (no hay usuario): el límite genérico
//        de IP del middleware aplica; el slug es público por diseño.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { buildStandings, sanitizeScoring } from '@/lib/tournaments';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: slug } = await params; // segmento [id] con el SLUG público

    const club = await db.club.findFirst({
      where: { slug, deletedAt: null },
      include: {
        memberships: {
          where: { status: 'ACTIVE' },
          include: { user: { select: { username: true, loftName: true } } },
        },
      },
    });
    if (!club) {
      return NextResponse.json({ error: 'Club no encontrado' }, { status: 404 });
    }

    // Torneos vivos del club con jornadas + resultados para la tabla
    const tournaments = await db.tournament.findMany({
      where: { clubId: club.id, deletedAt: null },
      include: {
        rounds: {
          where: { deletedAt: null },
          orderBy: { number: 'asc' },
          include: {
            results: {
              where: { deletedAt: null },
              orderBy: { position: 'asc' },
              include: { member: { select: { username: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 20, // la página pública muestra lo reciente (20 últimos)
    });

    const tournamentPayload = tournaments.map((t) => {
      const scoring = sanitizeScoring(t.scoring) ?? [];
      const memberNames = new Map(
        club.memberships.map((m) => [m.userId, m.user.username]),
      );
      // TABLA EN VIVO: agregación pura del motor de torneos
      const standings = buildStandings(
        t.rounds.map((r) => ({
          results: r.results.map((res) => ({
            memberId: res.memberId,
            pigeonName: res.pigeonName,
            position: res.position,
          })),
        })),
        scoring,
        memberNames,
      );
      return {
        id: t.id,
        name: t.name,
        description: t.description,
        status: t.status,
        rounds: t.rounds.map((r) => ({
          id: r.id,
          number: r.number,
          date: r.date.toISOString(),
          releasePoint: r.releasePoint,
          status: r.status,
          results: r.results.map((res) => ({
            pigeonName: res.pigeonName,
            position: res.position,
            memberName: res.member.username,
          })),
        })),
        standings,
      };
    });

    return NextResponse.json(
      {
        club: {
          id: club.id,
          name: club.name,
          slug: club.slug,
          logo: club.logo,
          rules: club.rules,
          location: club.location,
          memberCount: club.memberships.length,
        },
        members: club.memberships.map((m) => ({
          username: m.user.username,
          loftName: m.user.loftName,
          role: m.role,
        })),
        tournaments: tournamentPayload,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error('Error al servir página pública del club:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 },
    );
  }
}
