# Plan Fase 2 — Conflictos campo a campo y CSP con nonce

> **Fecha:** 1 de diciembre de 2026 · **Estado:** listo para desarrollo (requiere acceso GitHub — ver §6)
> **Alcance:** deudas remanentes **PG-04** (resolución de conflictos campo a campo) y **PG-12** (CSP con nonce por respuesta), señaladas como pendientes al cierre de la Fase 1 de sesiones (SEGUIMIENTO-2026-12-01-B6-CIERRE-FASE1 §5).
> **Base:** v4.14.0 (`8fdc1cd`, main, producción verificada: smoke completo + APK v4.14.0 publicada con digest verificado).
> **Numeración:** en el informe original de la auditoría estos ítems pertenecen a la Fase 0 (PG-04, item 2) y a la Fase 4 (PG-12, ítems 1–2); el seguimiento propio del proyecto los secuencia como "Fase 2" tras cerrar la Fase 1 de sesiones. Este plan adopta la numeración del seguimiento.
> **Estado PG-04 en v4.9.0:** el conflicto ya NO se borra en silencio — va a la dead-letter con el motivo exacto del servidor y opciones explícitas (reintentar / descartar aceptando la versión del servidor). La resolución **campo a campo** quedó diferida "porque requiere versionado por campo en el servidor". Este plan resuelve esa deuda con una decisión de diseño (§2.1) que evita el versionado por campo.
> **Estado PG-12 en v4.9.0:** `script-src` ya no permite `qvapay.com` en producción; **`unsafe-inline` se mantiene como deuda documentada** (Next inyecta scripts inline de hidratación + los anti-flash del layout). La CSP con nonce por respuesta requiere middleware por-request.

---

## 1. Estado de partida (verificado)

| Pieza | Estado actual (v4.14.0) | Deuda que ataca este plan |
|---|---|---|
| Outbox / dead-letter (`src/lib/sync/engine.ts`) | Operaciones con `error` tras 3 intentos → dead-letter persistida en IndexedDB con motivo del servidor; conflicto → dead-letter con motivo exacto. Estado de sincronización visible y reintento/descarte explícitos | El usuario no puede **comparar** versión local vs servidor ni resolver **campo por campo**; la dead-letter no conserva una copia local completa del estado (guarda la operación y el motivo) |
| Conflicto en `/api/sync/push` | Detección por idempotencia/etag de la escritura (PG-01 resuelto) | La respuesta del conflicto no entrega el **estado servidor** ni el token de concurrencia, así que el cliente no puede armar un diff |
| CSP (`next.config.ts:111-144`) | Estática por build; `script-src` mantiene `'unsafe-inline'` (líneas 117–118); orígenes de terceros para GIS/Sentry/Cloudinary | Sin nonce por respuesta; sin `strict-dynamic`; sin auditoría documentada de `frame-ancestors` |
| Scripts inline | Anti-flash del layout + scripts de hidratación de Next — la razón del `unsafe-inline` | Migrar a nonce/archivo externo para poder endurecer `script-src` |
| `sdk-sim.js` de QvaPay | Fuera de producción y fuera de la CSP (v4.9.0, PG-11) | Sin deuda — solo se conserva como restricción de regresión en los tests de C2 |

---

## 2. Bloque C1 — Resolución de conflictos campo a campo (PG-04, v4.15.0)

### 2.1 Decisión de diseño: token de concurrencia por ENTIDAD, diff por CAMPO en el cliente

El informe v4.9.0 difería el campo-a-campo porque "requiere versionado por campo en el servidor". **Decisión: NO se versionan campos individuales en el servidor.** Se adopta el patrón estándar de concurrencia optimista:

1. Cada entidad sincronizada ya lleva `updatedAt` (sello de Prisma `@updatedAt` — **paso 0 de ejecución: inventariar las entidades del outbox y confirmar que TODAS lo tienen**; si alguna no lo tiene, añadirlo con migración Prisma antes de tocar el contrato).
2. El servidor usa `updatedAt` como **token de concurrencia de la entidad completa** (comparación timing-safe, no índice de lectura).
3. El diff **campo por campo** se arma **en el cliente**, comparando la copia local conservada contra el estado servidor que el conflicto devuelve completo.

**Justificación (documentada, mismo criterio de decisiones del plan fase 1):** vectores de versiones por campo exigirían columnas o JSON de versionado en N entidades, migraciones y lógica de merge en servidor para un beneficio marginal: con un solo usuario por cuenta (modelo actual de PalomaGest, los datos son por `userId`), los conflictos reales son dispositivo-A-offline vs dispositivo-B-mismo-usuario, y el diff relevante es "qué campos cambiaron en cada lado", que el cliente calcula igual de bien con los dos estados completos. El servidor sigue siendo la única autoridad de lo que persiste; el cliente solo elige.

### 2.2 Contrato del servidor — el conflicto devuelve el estado

`POST /api/sync/push` extiende la respuesta de resultado `conflict`:

```json
{
  "result": "conflict",
  "reason": "stale-write",
  "server": {
    "record": { "...estado completo de la entidad..." },
    "updatedAt": "2026-12-01T10:00:00.000Z",
    "deleted": false
  }
}
```

- `server.record`: la fila actual tal como quedó (o `null` si fue borrada) — es la materia prima del diff.
- `server.deleted`: distinguir "el servidor ya no tiene la entidad" (borrada en otro dispositivo) de "existe con cambios" — el resolutor necesita casos distintos.
- La respuesta **nunca** incluye datos de otros usuarios (la consulta ya está filtrada por `userId` — regresión C1/C2 de Fase 0 se mantiene).
- El outbox del cliente adjunta en cada mutación el `baseUpdatedAt` que leyó al editar (guion ya existente de sincronización; **paso de ejecución: confirmar que el outbox ya viaja con el sello leído — si no, añadirlo al envelope del cliente**).

### 2.3 Dead-letter: copia local COMPLETA + resolución

Extensión del registro de dead-letter (esquema Dexie vigente — **nombre exacto de tabla/almacén a confirmar en ejecución**, introdujo la v4.9.0):

```ts
interface DeadLetterEntry {
  id: string;                // clientOpId original
  entity: string;            // 'pigeon' | 'breeding' | 'transaction' | ...
  entityId: string;
  action: 'create' | 'update' | 'delete';
  localState: object | null; // COPIA COMPLETA del estado local (nuevo en C1)
  serverState: object | null; // server.record del conflicto (nuevo en C1)
  serverUpdatedAt: string | null; // token del servidor (nuevo en C1)
  serverDeleted: boolean;    // server.deleted (nuevo en C1)
  reason: string;            // motivo exacto del servidor (ya existía)
  serverMessage: string | null;
  attempts: number;
  failedAt: string;         // ISO
  resolution: null | 'server' | 'local' | 'merged'; // AUDITORÍA de la decisión (nuevo en C1)
  resolvedAt: string | null;
}
```

- **Migración Dexie versionada** para los registros existentes (campos nuevos opcionales → `null`); los conflictos viejos sin `serverState` se resuelven por las opciones ya existentes (reintentar/descartar) — nadie se queda sin salida.
- Regla de Fase 0 intacta y ahora más fuerte: **nada se pierde en silencio** — el conflicto conserva AMBOS estados antes de pedirle nada al usuario.

### 2.4 Re-aplicación de la decisión

Tres resoluciones, todas acciones EXPLÍCITAS del usuario (nunca automáticas — la política implícita de sobrescritura es justo lo que PG-04 reprocha):

| Decisión | Mecánica |
|---|---|
| **Conservar servidor** | Se descarta la entrada de dead-letter y se fuerza un pull de esa entidad para refrescar el caché local (el servidor ya tiene su versión — no hay nada que empujar) |
| **Conservar local** | Se re-encola la operación con `force: true`; `/api/sync/push` acepta `force` SOLO en la rama de conflicto: upsert sin precondición + re-sello de `updatedAt` |
| **Campo por campo** | El merge resultante se aplica como mutación normal del CRUD de la entidad (`PUT /api/<entidad>/[id]`) con `baseUpdatedAt = serverUpdatedAt`: si el servidor volvió a moverse, responde 409 de nuevo y el resolutor re-difdea (bucle acotado a 3 re-entradas, luego mensaje claro) |

- `force: true` es rechazado si `server.deleted` y la acción era `update` (la entidad murió en el servidor: conservar-local equivale a **re-crear**, se enruta como `create`) — caso de borde documentado en el propio código.
- Toda resolución queda en el registro (`resolution` + `resolvedAt`) — la trazabilidad que exige PG-04: fecha, entidad, acción, mensaje del servidor, intentos y decisión tomada.

### 2.5 UI — resolutor de conflictos

Pantalla/dialog (mismo lenguaje visual del resto):

1. **Lista** de conflictos activos (badge persistente en el indicador de sincronización ya existente — reutiliza, no se inventa otro).
2. **Diff por campo** de la entrada seleccionada: tres columnas legibles — campo, "tu versión" (`localState`), "versión del servidor" (`serverState`), con campos iguales colapsados y solo los distintos expandidos.
3. **Tres acciones**: conservar servidor / conservar lo mío / resolver campo por campo (esta última activa un selector por campo en el propio diff: botón por fila).
4. Caso `serverDeleted`: el diff muestra "eliminada en el servidor" y las acciones se reducen a conservar local (re-crear) o descartar.

### 2.6 Pruebas (matriz de aceptación de la auditoría + regresiones)

**Unitarias (vitest), suite nueva `session-c1-conflict-resolution`... nombre correcto: `sync-conflict-resolution.test.ts` + actualización de la suite de dead-letter existente:**

1. Conflicto en push → respuesta parseada con `server.record/updatedAt/deleted`; la dead-letter recibe copia local COMPLETA + estado servidor.
2. Resolver "servidor" → entrada purgada + pull de la entidad disparado.
3. Resolver "local" → re-encolado con `force: true`; servidor: upsert con re-sello; `force` con `serverDeleted` + `update` → enrutado como create.
4. Resolver "merged" → PUT con `baseUpdatedAt`; segundo 409 → re-diff, tope de 3 re-entradas con mensaje, sin bucle.
5. Regresión F0: ninguna operación sale del outbox/dead-letter sin decisión explícita o confirmación del servidor.
6. Migración Dexie: registro viejo (sin campos nuevos) sigue resoluble por retry/discard.

**E2E (flows, servidor local):** flujo completo de conflicto — editar offline en pestaña A, editar en pestaña B, sincronizar A → conflicto visible → resolver campo por campo → estado final correcto en la pestaña B.

### 2.7 Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Merge interminable (tercer jugador edita en vivo) | Tope de 3 re-entradas + mensaje honesto |
| `force` usado como palanca para pisar datos | Solo existe en la rama de conflicto y solo lo dispara un clic del usuario en el resolutor; queda registrado |
| Migración Dexie rompe dead-letters viejos | Campos opcionales, upgrade versionado, suite de regresión |
| Entidades sin `updatedAt` | Paso 0 de inventario + migración Prisma antes del contrato |

---

## 3. Bloque C2 — CSP con nonce por respuesta (PG-12, v4.16.0)

### 3.1 Arquitectura: middleware por-request + retirar la CSP de `next.config.ts`

1. **`src/middleware.ts` (nuevo):** genera un nonce por respuesta (`crypto.randomUUID()` en base64), lo publica como header de request `x-nonce` **y** como `Content-Security-Policy` de request — mecanismo documentado de Next App Router: el servidor de Next estampa ese nonce en SUS propios scripts (hidratación y chunks).
2. **La CSP se RETIRA de `next.config.ts`** (se conserva como comentario histórico apuntando a este plan): dos headers CSP se aplican por INTERSECCIÓN y una segunda política solo puede endurecer en falso — una sola fuente de verdad, el middleware.
3. **`CSP_MODE`** (variable de entorno, `report-only` | `enforce`):
   - `report-only` (despliegue inicial): responde con la CSP **estricta** como `Content-Security-Policy-Report-Only` y MANTIENE en `Content-Security-Policy` la política actual (con `unsafe-inline`) — producción nunca queda desprotegida ni rota mientras se observan violaciones.
   - `enforce`: responde con la CSP estricta como `Content-Security-Policy` y la legacy desaparece.
4. En los server components que necesiten script propio, el nonce se lee: `const nonce = (await headers()).get('x-nonce')` — patrón documentado de App Router.

Boceto de referencia (a validar en repo — NO copiar ciegamente):

```ts
// src/middleware.ts
import { NextRequest, NextResponse } from 'next/server';

const LEGACY_CSP = /* la de next.config.ts:111-144 hoy, con unsafe-inline */;
const STRICT_CSP = (nonce: string) =>
  `default-src 'self'; script-src 'nonce-${nonce}' 'strict-dynamic' https:; ` +
  `style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; ` +
  `connect-src 'self' https:; font-src 'self' data:; object-src 'none'; ` +
  `base-uri 'self'; frame-ancestors <§3.4>; upgrade-insecure-requests`;

export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const reqHeaders = new Headers(request.headers);
  reqHeaders.set('x-nonce', nonce);
  reqHeaders.set('content-security-policy', STRICT_CSP(nonce));
  const res = NextResponse.next({ request: { headers: reqHeaders } });
  const enforcing = process.env.CSP_MODE === 'enforce';
  res.headers.set(enforcing ? 'content-security-policy' : 'content-security-policy-report-only', STRICT_CSP(nonce));
  if (!enforcing) res.headers.set('content-security-policy', LEGACY_CSP);
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|webm)).*)'],
};
```

La allowlist de terceros vigente (GIS/Sentry/Cloudinary — la que ya vive en `next.config.ts`) migra dentro de `STRICT_CSP` con `https:` en `script-src` solo si la fase report-only lo exige; con `'strict-dynamic'` + nonce, las cargas dinámicas de GIS quedan cubiertas por el nonce raíz.

### 3.2 Migración de los scripts inline (la causa del `unsafe-inline`)

1. **Inventario primero** (paso de ejecución): los anti-flash del layout y cualquier `<script>` inline propio.
2. Anti-flash → **archivo externo** en `public/` cargado en `<head>` (bloqueante, diminuto) o `<script nonce={nonce}>` desde el server component leyendo `x-nonce`. Opción preferida: archivo externo — sobrevive a cualquier cambio del mecanismo de nonce.
3. Los scripts de hidratación de Next ya quedan cubiertos por el nonce del request (§3.1.1).
4. `style-src 'unsafe-inline'` **se mantiene** y documentado (Next/styles dinámicos — la auditoría lo permite tras medir impacto; el PG es `script-src`).

### 3.3 Rollout: report-only primero, enforce después

1. Despliegue con `CSP_MODE=report-only` (Vercel).
2. **Observación de violaciones 24–48 h:** captura por Playwright en smoke (todas las rutas de humo + login Google + QvaPay si aplica en prod) revisando `page.on('console')` por violaciones CSP reportadas; opcionalmente `report-uri`/`report-to` a un endpoint propio (`CSP_REPORT_URI`, sin dependencia de Sentry).
3. Cero violaciones relevantes → flip `CSP_MODE=enforce` en Vercel ( redeploy sin cambio de código) + smoke completo de nuevo.
4. `frame-ancestors` **auditado** con la lista real: `'self'`, `https://web.telegram.org`, `https://*.telegram.org` (mini-app en iframe de Telegram) y el origen del webview de QvaPay **exactamente el que use la mini-app** (confirmar en ejecución contra la doc de integración ya en el repo).

### 3.4 Pruebas

1. **Unitarias** (`csp-middleware.test.ts`): nonce único por respuesta (dos requests → nonces distintos), modo report-only emite AMBOS headers, modo enforce emite solo la estricta, matcher excluye `_next/static`.
2. **Smoke (producción):** header CSP presente en `/`; con `CSP_MODE=enforce`, `script-src` SIN `unsafe-inline` y con `nonce-`; cero violaciones en consola en las rutas de humo.
3. **e2e-flows (local):** 32/32 verdes con CSP estricta en enforce — el login Google, QvaPay y Telegram son los casos que pueden sorprender.
4. Regresión documentada: `sdk-sim.js` fuera de producción y ausente de la CSP.

### 3.5 Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| GIS/Sentry/Cloudinary requieren orígenes no listados | Fase report-only los revela ANTES del enforce; allowlist migrada 1:1 de la CSP vigente |
| CDN cachea una CSP con nonce vencido | HTML de la app no se cachea (Vercel/Next por defecto); matcher excluye `_next/static` |
| Doble CSP (next.config + middleware) se aplican por intersección | La CSP de next.config se RETIRA — fuente única |
| Romper la mini-app QvaPay/Telegram | e2e-flows cubren ambos canales antes del flip |

---

## 4. Cronograma y versiones

| Bloque | Versión | Contenido | Criterio de fusión |
|---|---|---|---|
| C1 — conflictos campo a campo | v4.15.0 | Contrato del servidor (§2.2) + dead-letter extendida (§2.3) + re-aplicación (§2.4) + resolutor (§2.5) + tests (§2.6) | CI verde (798+ tests + suite nueva), e2e-flows 32/32, smoke en producción tras merge |
| C2 — CSP con nonce | v4.16.0 | Middleware + retiro de la CSP de next.config + scripts inline migrados + report-only desplegado y observado 24–48 h + flip a enforce | Cero violaciones en la observación + smoke completo con enforce |

Cierre de la Fase 2 (mismo estándar del cierre de Fase 1): seguimiento en `download/`, criterios de salida (§5) confirmados contra producción, CHANGELOG/CHANGELOG-APK (la APK no requiere release: C2 no toca el shell nativo — el webview hereda la CSP del origen público; **verificar en smoke que la APK no rompe con enforce**, es el único canal nativo afectado).

---

## 5. Criterios de salida de la Fase 2

1. **PG-04 cerrado campo a campo:** todo conflicto conserva copia local COMPLETA + estado del servidor en la dead-letter; el usuario puede resolver por servidor / local / campo por campo; toda decisión queda registrada (qué, cuándo, con qué mensaje del servidor); ninguna operación se pierde en silencio (regresión F0 intacta).
2. **PG-12 cerrado:** CSP por respuesta con nonce único y `strict-dynamic`; `script-src` sin `unsafe-inline` en producción (enforce); observación report-only de 24–48 h sin violaciones relevantes como evidencia; `frame-ancestors` documentado con los orígenes reales.
3. La matriz de la auditoría: "3 fallos permanentes/transitorios → operación conservada y visible en dead-letter" con resolución real; y para CSP, violaciones medidas antes de endurecer (fase 4, ítems 1–2 del informe).
4. smoke completo + e2e-flows verdes en main; Vercel READY; seguimiento en `download/` con la cadena de evidencias.

---

## 6. Precondición de ejecución — acceso a GitHub

Este plan quedó listo el 2026-12-01, pero la sesión que lo produjo **no tiene acceso al repositorio** (sin `gh`, sin token, las herramientas MCP de GitHub que ejecutaron B0–B6 no están disponibles y el repo es privado al acceso anónimo — verificado). La ejecución necesita, cualquiera de:

- volver a habilitar las herramientas MCP de GitHub en la sesión (como en B0–B6), o
- un token clásico/fine-grained de GitHub con permisos de escritura sobre `Gestion-De-Palomares-Web-Telegram-Escritorio` (y lectura de `PalomaGest-APK`), o
- que el dueño suba este documento a `docs/plan-fase2-conflictos-csp.md` y la ejecución continúe en la próxima sesión con acceso.

Con acceso, el ciclo es el ya rodado: rama `feat/c1-conflictos` → código según §2 → PR con la descripción del bloque → CI verde → merge → smoke de producción → igual para C2 (§3) → seguimiento de cierre.
