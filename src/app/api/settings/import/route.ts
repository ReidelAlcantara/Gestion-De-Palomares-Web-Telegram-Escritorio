// ============================================
// API: /api/settings/import - Importar Datos
// ============================================
// POST - Importa datos desde un respaldo JSON.
//
// Valida la estructura del JSON y realiza upsert
// de registros para cada módulo. Si un registro
// ya existe por ID, se actualiza; si no, se crea.
//
// Precaución: los IDs se importan directamente, lo
// que puede causar conflictos si el palomar ya tiene datos.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Validar que el cuerpo tiene la estructura básica
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'El formato del archivo es inválido. Se esperaba un objeto JSON.' },
        { status: 400 }
      );
    }

    if (body.appName !== 'PalomaGest') {
      return NextResponse.json(
        { error: 'El archivo no parece ser un respaldo de PalomaGest.' },
        { status: 400 }
      );
    }

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Buscar el usuario específico o el primero (para compatibilidad)
    let user = userId 
      ? await db.user.findUnique({ where: { id: userId } })
      : await db.user.findFirst();

    if (!user) {
      return NextResponse.json(
        { error: 'No se encontró un usuario registrado. Regístrate primero.' },
        { status: 400 }
      );
    }

    let importedCount = 0;
    let skippedCount = 0;

    // ============================================
    // Importar Palomas
    // ============================================
    if (Array.isArray(body.pigeons)) {
      for (const p of body.pigeons) {
        try {
          // Eliminar campos que no se deben importar
          const { id, createdAt, updatedAt, ...data } = p;
          // Asignar al usuario actual y limpiar IDs de relaciones
          data.userId = user.id;
          // Intentar crear con upsert si tiene id
          if (id) {
            await db.pigeon.upsert({
              where: { id },
              update: data,
              create: { id, ...data },
            });
          } else {
            await db.pigeon.create({ data: data as never });
          }
          importedCount++;
        } catch {
          skippedCount++;
        }
      }
    }

    // ============================================
    // Importar Reproducciones
    // ============================================
    if (Array.isArray(body.breedings)) {
      for (const b of body.breedings) {
        try {
          const { id, createdAt, updatedAt, ...data } = b;
          data.userId = user.id;
          if (id) {
            await db.breeding.upsert({
              where: { id },
              update: data,
              create: { id, ...data },
            });
          } else {
            await db.breeding.create({ data: data as never });
          }
          importedCount++;
        } catch {
          skippedCount++;
        }
      }
    }

    // ============================================
    // Importar Tratamientos
    // ============================================
    if (Array.isArray(body.treatments)) {
      for (const t of body.treatments) {
        try {
          const { id, createdAt, updatedAt, ...data } = t;
          data.userId = user.id;
          if (id) {
            await db.treatment.upsert({
              where: { id },
              update: data,
              create: { id, ...data },
            });
          } else {
            await db.treatment.create({ data: data as never });
          }
          importedCount++;
        } catch {
          skippedCount++;
        }
      }
    }

    // ============================================
    // Importar Capturas
    // ============================================
    if (Array.isArray(body.captures)) {
      for (const c of body.captures) {
        try {
          const { id, createdAt, updatedAt, ...data } = c;
          data.userId = user.id;
          if (id) {
            await db.capture.upsert({
              where: { id },
              update: data,
              create: { id, ...data },
            });
          } else {
            await db.capture.create({ data: data as never });
          }
          importedCount++;
        } catch {
          skippedCount++;
        }
      }
    }

    // ============================================
    // Importar Transacciones
    // ============================================
    if (Array.isArray(body.transactions)) {
      for (const t of body.transactions) {
        try {
          const { id, createdAt, updatedAt, ...data } = t;
          data.userId = user.id;
          if (id) {
            await db.transaction.upsert({
              where: { id },
              update: data,
              create: { id, ...data },
            });
          } else {
            await db.transaction.create({ data: data as never });
          }
          importedCount++;
        } catch {
          skippedCount++;
        }
      }
    }

    // ============================================
    // Importar Listas Configurables
    // ============================================
    if (Array.isArray(body.configurableLists)) {
      for (const cl of body.configurableLists) {
        try {
          const { id, createdAt, updatedAt, ...data } = cl;
          data.userId = user.id;
          await db.configurableList.upsert({
            where: {
              userId_listType_value: {
                userId: user.id,
                listType: data.listType,
                value: data.value,
              },
            },
            update: { sortOrder: data.sortOrder },
            create: data as never,
          });
          importedCount++;
        } catch {
          skippedCount++;
        }
      }
    }

    return NextResponse.json({
      message: 'Datos importados exitosamente',
      imported: importedCount,
      skipped: skippedCount,
      exportDate: body.exportDate || 'Desconocida',
      appVersion: body.appVersion || 'Desconocida',
    });
  } catch (error) {
    console.error('Error al importar datos:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al importar los datos. Verifica que el formato sea correcto.' },
      { status: 500 }
    );
  }
}
