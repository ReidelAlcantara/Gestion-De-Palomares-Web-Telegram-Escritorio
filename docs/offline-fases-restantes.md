# Modo Offline — Estado y Fases Restantes (post v4.1.0)

Fecha: 2026-09-07 · Revisión v4.1.0.
Diseño y cableo base: `docs/offline-sync-implementacion.md`.

## Estado actual: ¿está terminado?

**Sí para el núcleo y los contornos.** Las 5 entidades operativas
(palomas, reproducciones, tratamientos, capturas, compra-venta) tienen
alta + edición + borrado + consulta offline con sincronización
bidireccional idempotente, validación de reglas de negocio en el push,
tumbas y delta por cursor. Desde v4.1.0 también son offline:

- los catálogos y el perfil del palomar (Fase C1, alta/baja/edición),
- el calendario de tratamientos (Fase C2, derivación local),
- la baja de pacientes de tratamiento (Fase C3),
- las consultas de competiciones/rankings/mercado con caché TTL (Fase C4).

158 tests automáticos cubren el motor y los adaptadores.

Lo único pendiente es la **Fase C5** (merge campo-a-campo), explícitamente
condicionada a demanda real (usuarios con 2+ dispositivos editando los
mismos registros).

## Mapa de cobertura actual

| Área | Consulta offline | Escritura offline | Nota |
|---|---|---|---|
| Palomas (Mi Palomar) | ✅ espejo | ✅ alta/edición/baja | completo |
| Reproducción | ✅ | ✅ cruces/evolución/pichones/fallidas | completo |
| Tratamientos | ✅ | ✅ alta/cierre de ciclo/**baja de paciente** | completo (C3) |
| Capturas | ✅ | ✅ alta/edición/borrado | completo (v3.10.0) |
| Compra-Venta | ✅ | ✅ compras/ventas + balance local | completo |
| Estadísticas | ✅ computadas del espejo | — | Dashboard cache-first |
| Catálogos (colores/razas/vademécum) | ✅ espejo | ✅ alta/baja (C1) | completo (v4.1.0) |
| Perfil del palomar (logo, nombre) | ✅ espejo | ✅ edición (C1) | completo (v4.1.0) |
| Calendario de tratamientos | ✅ derivado del espejo | — | completo (C2) |
| Onboarding de cuenta nueva | ✅ | ✅ listas + seed offline (C1) | completo (v4.1.0) |
| Competiciones (globales) | ✅ caché TTL 24 h + aviso de edad | ❌ online (C4) | escrituras requieren server |
| Mercado común (globales) | ✅ caché TTL 24 h + aviso de edad | ❌ online (C4) | escrituras requieren server |
| Resolución de conflictos | LWW por registro | — | Fase C5 (pendiente) |

## v4.25.0 — Fase 0 del informe Offline-First 4.24.0 (CERRADA)

La auditoría externa del 04-12-2026 (`docs/auditoria-2026-12-04-remediacion.md`)
priorizó proteger los datos offline existentes antes de ampliar cobertura. Cerrado en
v4.25.0:

- **Logout protegido (OFF-01):** el logout ya no borra espejo/outbox/DLQ en silencio;
  con pendientes, diálogo con sincronizar/conservar/descartar (única vía destructiva).
- **Aislamiento por cuenta (OF-15/OF-16):** cuarentena `quarantine:<userKey>` — el
  cambio de cuenta oculta los pendientes del saliente sin destruirlos y los restaura
  a su regreso.
- **Commit atómico (OFF-02):** `commitMutation(op, projection)` — outbox y espejo en
  una sola transacción Dexie.
- **Proyección protegida (OFF-03):** `baseSnapshot` en el outbox; el pull no pisa filas
  con ops pendientes; el diff de conflictos parte de `baseSnapshot + op.data`.
- **Pull honesto (OFF-09):** pull incompleto (guard de paginación) → `lastResult:
  'partial'`, continúa desde el cursor guardado.
- **Reconstrucción al arranque:** `rebuildPendingProjection()` — toda op pendiente es
  visible (invariante de la Fase 0).

Las fases 1–5 del informe (perfil offline, dashboard/estadísticas locales, media
outbox, shell PWA, SQLite/WorkManager) quedan priorizadas en §4 del documento de
remediación.

## Fase C5 — Merge campo-a-campo y conflictos UI (única pendiente)

**Qué**: hoy LWW (gana el último en sincronizar) por registro completo.

**Cómo**:
1. Push devuelve `conflict` con el estado del servidor por campo.
2. Pantalla "Resolver conflicto" (local vs servidor, elegir o combinar).
3. `sync_state` por campo con `updatedAt` por atributo (migración).

**Esfuerzo estimado**: L. **Beneficio**: eliminación de pérdidas silenciosas
de datos en ediciones concurrentes multi-dispositivo. Solo justificable
cuando haya usuarios reales con 2+ dispositivos activos — es la razón por
la que quedó fuera de v4.1.0.

## Historial de fases (cerradas)

- **C1 — Catálogos y perfil offline** (v4.1.0): pseudo-entidades
  `catalog`/`profile` en el espejo (Dexie v2, pull completo), ops
  `catalog create/delete` y `profile.update` en el push (handlers
  idempotentes por (userId, listType, value) / userId del JWT),
  OnboardingWizard escribe por el motor (100% offline, incluida la seed
  base), Configuración cache-first con alta/baja/edición offline. Incluye
  FIX del body del wizard ({listType} → motor de sync).
- **C2 — Calendario de tratamientos offline** (v4.1.0):
  `buildTreatmentCalendar()` en adapters (paridad exacta con
  /api/treatments/calendar) + cableo cache-first en TratamientosScreen.
- **C3 — Baja de paciente individual** (v4.1.0): op
  `treatments.remove_patient` en el push (paridad con DELETE
  /api/treatments/[id]/pigeons, touch de updatedAt para réplica delta),
  reflejo local (pigeonIds/pigeons) y botón en la ficha médica con
  confirmación.
- **C4 — Competiciones y Mercado en lectura offline** (v4.1.0): tabla
  `global_cache` (IndexedDB, TTL 24 h, best-effort) + lecturas cache-first
  con banner "Datos de hace Xh" en Competiciones/CompraVenta; las
  escrituras permanecen online-only.

## Regresión y criterios de cierre

- Cada fase cerró con: tests del motor/adaptadores extendidos (158 en
  total), verificación manual offline (DevTools → offline + IndexedDB
  inspector), y actualización de este documento y de
  `docs/offline-sync-implementacion.md`.
