# Modo Offline — Estado y Fases Restantes (post v3.10.0)

Fecha: 2026-09-06 · Revisión v4.0.0.
Diseño y cableo base: `docs/offline-sync-implementacion.md`.

## Estado actual: ¿está terminado?

**Sí para el núcleo del producto** — las 5 entidades operativas
(palomas, reproducciones, tratamientos, capturas, compra-venta) tienen
**alta + edición + borrado + consulta offline** con sincronización
bidireccional idempotente, validación de reglas de negocio en el push,
tumbas y delta por cursor. 131 tests automáticos cubren el motor.

Lo que NO está offline todavía son los **contornos** (catálogos menores,
vistas derivadas y features globales). Este documento los organiza en
fases accionables, de mayor a menor impacto.

## Mapa de cobertura actual

| Área | Consulta offline | Escritura offline | Nota |
|---|---|---|---|
| Palomas (Mi Palomar) | ✅ espejo | ✅ alta/edición/baja | completo |
| Reproducción | ✅ | ✅ cruces/evolución/pichones/fallidas | completo |
| Tratamientos | ✅ | ✅ alta/cierre de ciclo | calendario online-only |
| Capturas | ✅ | ✅ alta/edición/borrado | completo (v3.10.0) |
| Compra-Venta | ✅ | ✅ compras/ventas + balance local | completo |
| Estadísticas | ✅ computadas del espejo | — | Dashboard cache-first |
| Catálogos (colores/razas/vademécum) | ✅ localStorage | ❌ creación online | Fase C1 |
| Perfil del palomar (logo, nombre) | ✅ store local | ❌ online | Fase C1 |
| Calendario de tratamientos | ❌ | — | Fase C2 |
| Baja de paciente de tratamiento | — | ❌ | Fase C3 |
| Competiciones (globales) | ❌ | — | Fase C4 |
| Mercado común (globales) | ❌ | — | Fase C4 |
| Resolución de conflictos | LWW por registro | — | Fase C5 |

## Fases restantes (propuestas)

### Fase C1 — Catálogos y perfil offline (pequeña)

**Qué**: las listas configurables (colores, razas, clima, categorías) y el
perfil del palomar (nombre, ubicación, logo) hoy exigen red para crear o
modificar ítems.

**Cómo**:
1. Extender el espejo Dexie con dos "pseudo-entidades" locales:
   `catalog_items` (sync de `ConfigurableList` vía pull) y `profile`.
2. `syncMutate('catalog', 'create'/'delete', …)` con ops nuevas en el push
   (handlers triviales: insert/delete por `(userId, listType, value)`).
3. El OnboardingWizard ya funciona con las listas: pasa a escribir por el
   espejo (hoy llama directo a la API → sin red falla).
4. Perfil: escritura optimista local + op `profile.update` en el push.

**Esfuerzo estimado**: S. Riesgo bajo (sin reglas de negocio complejas).
**Beneficio**: el onboarding completo de una cuenta nueva funciona 100%
offline — hoy un usuario nuevo sin red no puede pasar del paso de listas.

### Fase C2 — Calendario de tratamientos offline (pequeña)

**Qué**: `/api/treatments/calendar` se oculta sin conexión; el listado sí
funciona.

**Cómo**: derivar el calendario del espejo local (tratamientos con
pacientes + fechas ya están replicados; el cálculo de días es puro).
Reemplaza la llamada REST por una función de `adapters.ts` cuando
`!online`.

**Esfuerzo estimado**: XS. **Beneficio**: visión de dosis programadas en
campo.

### Fase C3 — Baja de paciente individual de tratamiento (media)

**Qué**: retirar una paloma de un tratamiento activo (TreatmentPigeon) no
tiene flujo offline (ni REST en la UI original).

**Cómo**: op `treatments.remove_patient` en el push + reflejo local
(quitar id del array `pigeonIds` del espejo); paridad con un endpoint REST
nuevo si se decide exponerlo también online.

**Esfuerzo estimado**: S. **Beneficio**: corrección de errores de
selección sin esperar red.

### Fase C4 — Competiciones y Mercado en lectura offline (media)

**Qué**: son datos GLOBALES (multi-usuario): no entran en el sync por
usuario. Hoy sin red desaparecen las pestañas.

**Cómo** (solo lectura):
1. Caché de solo-lectura en Dexie (`global_cache`) con TTL (ej: 24 h):
   competiciones activas, top rankings, artículos del mercado.
2. Al abrir offline: banner "Datos de hace Xh" + lo cacheado.
3. Escrituras (participar, comprar) permanecen online-only (requieren
   validación de estado global en el servidor).

**Esfuerzo estimado**: M. **Beneficio**: continuidad de las features
sociales en campo, sin complejidad de merge.

### Fase C5 — Merge campo-a-campo y conflictos UI (grande)

**Qué**: hoy LWW (gana el último en sincronizar) por registro completo.

**Cómo**:
1. Push devuelve `conflict` con el estado del servidor por campo.
2. Pantalla "Resolver conflicto" (local vs servidor, elegir o combinar).
3. `sync_state` por campo con `updatedAt` por atributo (migración).

**Esfuerzo estimado**: L. **Beneficio**: eliminación de pérdidas silenciosas
de datos en ediciones concurrentes multi-dispositivo. Solo justificable
cuando haya usuarios reales con 2+ dispositivos activos.

## Recomendación de orden

C2 → C1 → C3 → C4 → C5. (C2 primero por costo mínimo y visibilidad
inmediata; C5 al final, condicionado a demanda real.)

## Regresión y criterios de cierre por fase

- Cada fase debe cerrar con: tests del motor extendidos (si toca push),
  verificación manual offline (DevTools → offline + IndexedDB inspector),
  y actualización de este documento y de
  `docs/offline-sync-implementacion.md`.
