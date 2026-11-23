// ============================================
// API: /api/treatments/calendar - Vista de Calendario de Tratamientos
// ============================================
// GET - Retorna tratamientos que caen dentro de un mes dado.
//
// Parámetros de query:
//   - month: formato YYYY-MM (ej: "2025-01")
//
// Retorna un array de tratamientos con sus fechas que
// caen dentro del mes solicitado, agrupados por día.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month');

    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json(
        { error: 'El parámetro "month" es requerido en formato YYYY-MM' },
        { status: 400 }
      );
    }

    // Calcular rango del mes solicitado
    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);

    // v4.3.1 (hallazgo del informe): "2025-99" pasaba la regex y
    // new Date(2025, 98, 1) rueda a 2033 — el calendario saltaba a
    // otro año. Rechazar mes/año fuera de rango explícitamente.
    if (!(monthNum >= 1 && monthNum <= 12) || !(year >= 1900 && year <= 2200)) {
      return NextResponse.json(
        { error: 'Mes inválido (formato YYYY-MM con mes 01-12)' },
        { status: 400 }
      );
    }

    // Primer y último día del mes (UTC para no depender de la hora
    // local del server — hallazgo de límites de mes)
    const monthStart = new Date(Date.UTC(year, monthNum - 1, 1));
    const monthEnd = new Date(Date.UTC(year, monthNum, 0, 23, 59, 59, 999));

    // Buscar tratamientos que se superpongan con este mes
    const treatments = await db.treatment.findMany({
      where: {
        deletedAt: null,
        userId, // filtro estricto por usuario (Fase 0)
        startDate: { lte: monthEnd },
        endDate: { gte: monthStart },
      },
      include: {
        treatmentPigeons: {
          include: {
            pigeon: { select: { id: true, name: true, color: true } },
          },
        },
      },
      orderBy: { startDate: 'asc' },
    });

    // Calcular días del tratamiento que caen en este mes
    const today = new Date();
    const result = treatments.map((t) => {
      const start = new Date(t.startDate);
      const end = new Date(t.endDate);

      // Día de inicio dentro del mes (o el inicio del mes si el tratamiento comenzó antes)
      const effectiveStart = start < monthStart ? monthStart : start;
      // Día de fin dentro del mes (o el fin del mes si el tratamiento termina después)
      const effectiveEnd = end > monthEnd ? monthEnd : end;

      const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
      const elapsedDays = Math.max(0, Math.ceil((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
      const progress = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));
      const isActive = today >= start && today <= end;

      // Días del mes en que aplica este tratamiento
      const days: number[] = [];
      const current = new Date(effectiveStart);
      while (current <= effectiveEnd) {
        days.push(current.getDate());
        current.setDate(current.getDate() + 1);
      }

      return {
        id: t.id,
        disease: t.disease,
        medication: t.medication,
        dosage: t.dosage,
        frequency: t.frequency,
        startDate: t.startDate.toISOString(),
        endDate: t.endDate.toISOString(),
        duration: t.duration,
        isAllLoft: t.isAllLoft,
        isActive,
        progress,
        pigeonCount: t.isAllLoft ? -1 : t.treatmentPigeons.length,
        daysInMonth: days,
      };
    });

    return NextResponse.json({
      month,
      year,
      totalDaysInMonth: monthEnd.getDate(),
      treatments: result,
    });
  } catch (error) {
    console.error('Error al obtener calendario de tratamientos:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
