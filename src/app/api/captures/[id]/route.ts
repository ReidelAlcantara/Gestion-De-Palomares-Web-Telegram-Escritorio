// ============================================
// API: /api/captures/[id] - Detalle, Edición y Eliminación de Capturas
// ============================================
// GET    - Obtener detalle de una captura por ID
// PUT    - Actualizar datos de una captura (observaciones, condiciones, etc.)
// DELETE - Eliminar una captura (no elimina la paloma capturada ya registrada)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
// V5 Fase D (P3): validadores del clima pro (lista cerrada del motor de velocidad)
import { isValidWindDirection } from '@/lib/speed';

// ============================================
// GET /api/captures/[id] - Obtener detalle de captura
// Incluye la paloma captora con sus datos principales
// ============================================
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const capture = await db.capture.findUnique({
      where: { id },
      include: {
        capturerPigeon: {
          select: {
            id: true,
            name: true,
            color: true,
            role: true,
            sex: true,
            photo: true,
            status: true,
          },
        },
      },
    });

    if (!capture || (capture.userId !== userId) || capture.deletedAt) { // v4.3.1: tumba → 404
      return NextResponse.json(
        { error: 'Captura no encontrada o no tienes permiso para verla' },
        { status: 404 }
      );
    }

    return NextResponse.json(capture);
  } catch (error) {
    console.error('Error al obtener captura:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

// ============================================
// PUT /api/captures/[id] - Actualizar captura
// Campos editables:
//   - capturedName, capturedColor, capturedSex, capturedBreed
//   - captureDate, captureTime, weatherConditions
//   - ringNumber, observations
// Nota: No se permite cambiar la paloma captora después de creada
// ============================================
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }


    // Verificar que la captura existe y pertenece al usuario
    const existingCapture = await db.capture.findUnique({
      where: { id },
    });

    // v4.3.14 (P1-11, 3ª verificación): tumba → 404 también en PUT
    if (!existingCapture || (existingCapture.userId !== userId) || existingCapture.deletedAt) {
      return NextResponse.json(
        { error: 'Captura no encontrada o no tienes permiso para editarla' },
        { status: 404 }
      );
    }

    // Construir datos de actualización (solo campos permitidos)
    const updateData: Record<string, unknown> = {};

    if (body.capturedName !== undefined) {
      if (!body.capturedName.trim()) {
        return NextResponse.json(
          { error: 'El nombre de la capturada es obligatorio' },
          { status: 400 }
        );
      }
      updateData.capturedName = body.capturedName.trim();
    }

    if (body.capturedColor !== undefined) {
      if (!body.capturedColor.trim()) {
        return NextResponse.json(
          { error: 'El color es obligatorio' },
          { status: 400 }
        );
      }
      updateData.capturedColor = body.capturedColor.trim();
    }

    if (body.capturedSex !== undefined) {
      if (!['MALE', 'FEMALE', 'UNDEFINED'].includes(body.capturedSex)) {
        return NextResponse.json(
          { error: 'El sexo debe ser MALE, FEMALE o UNDEFINED' },
          { status: 400 }
        );
      }
      updateData.capturedSex = body.capturedSex;
    }

    if (body.capturedBreed !== undefined) {
      updateData.capturedBreed = body.capturedBreed?.trim() || null;
    }

    if (body.captureDate !== undefined) {
      updateData.captureDate = new Date(body.captureDate);
    }

    if (body.captureTime !== undefined) {
      updateData.captureTime = body.captureTime || null;
    }

    if (body.weatherConditions !== undefined) {
      updateData.weatherConditions = body.weatherConditions || null;
    }

    if (body.ringNumber !== undefined) {
      updateData.ringNumber = body.ringNumber?.trim() || null;
    }

    if (body.observations !== undefined) {
      updateData.observations = body.observations?.trim() || null;
    }

    // ============================================
    // V5 Fase D (P3) — campos aditivos jornada/rival/clima pro en la
    // edición: mismos validadores del POST (jornada del usuario,
    // dirección del viento de la lista cerrada, rangos sanos).
    // ============================================
    if (body.roundId !== undefined) {
      if (body.roundId === null || String(body.roundId) === '') {
        updateData.roundId = null; // quitar la captura de su jornada
      } else {
        const round = await db.round.findFirst({
          where: { id: String(body.roundId), userId, deletedAt: null },
          select: { id: true },
        });
        if (!round) {
          return NextResponse.json(
            { error: 'La jornada indicada no existe o no es tuya' },
            { status: 404 }
          );
        }
        updateData.roundId = round.id;
      }
    }
    if (body.rival !== undefined) {
      updateData.rival =
        typeof body.rival === 'string' && body.rival.trim()
          ? body.rival.trim().slice(0, 80)
          : null;
    }
    if (body.windDirection !== undefined) {
      const wind = body.windDirection === null || String(body.windDirection) === ''
        ? null
        : String(body.windDirection);
      if (wind !== null && !isValidWindDirection(wind)) {
        return NextResponse.json(
          { error: 'La dirección del viento debe ser N, NE, E, SE, S, SO, O o NO' },
          { status: 400 }
        );
      }
      updateData.windDirection = wind;
    }
    if (body.windSpeedKmh !== undefined) {
      const speed = body.windSpeedKmh === null ? null : Math.round(Number(body.windSpeedKmh));
      if (speed !== null && (!Number.isFinite(speed) || speed < 0 || speed > 200)) {
        return NextResponse.json(
          { error: 'La velocidad del viento debe estar entre 0 y 200 km/h' },
          { status: 400 }
        );
      }
      updateData.windSpeedKmh = speed;
    }
    if (body.temperatureC !== undefined) {
      const temp = body.temperatureC === null ? null : Math.round(Number(body.temperatureC));
      if (temp !== null && (!Number.isFinite(temp) || temp < -50 || temp > 60)) {
        return NextResponse.json(
          { error: 'La temperatura debe estar entre -50 y 60 °C' },
          { status: 400 }
        );
      }
      updateData.temperatureC = temp;
    }

    // Actualizar la captura
    const updatedCapture = await db.capture.update({
      where: { id },
      data: updateData,
      include: {
        capturerPigeon: {
          select: {
            id: true,
            name: true,
            color: true,
            role: true,
            sex: true,
            photo: true,
          },
        },
      },
    });

    return NextResponse.json(updatedCapture);
  } catch (error) {
    console.error('Error al actualizar captura:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al actualizar la captura' },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE /api/captures/[id] - Eliminar captura
// Nota: No se elimina la paloma capturada que ya fue
// registrada en el palomar. Solo se elimina el registro
// de la captura.
// ============================================
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }


    // Verificar que la captura existe y pertenece al usuario
    const existingCapture = await db.capture.findUnique({
      where: { id },
    });

    // v4.3.14 (P1-11): tumba → 404 también en DELETE
    if (!existingCapture || (existingCapture.userId !== userId) || existingCapture.deletedAt) {
      return NextResponse.json(
        { error: 'Captura no encontrada o no tienes permiso para eliminarla' },
        { status: 404 }
      );
    }

    // Eliminar el registro de captura
    // Soft delete (v3.8.0): tumba para el sync offline, nunca hard delete
    await db.capture.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return NextResponse.json({
      message: 'Captura eliminada correctamente',
    });
  } catch (error) {
    console.error('Error al eliminar captura:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al eliminar la captura' },
      { status: 500 }
    );
  }
}
