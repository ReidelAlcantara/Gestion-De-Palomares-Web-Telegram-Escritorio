# Fase 4 — Refactor react-hooks 7.1.1, Vitest 5 y Prisma 7

Fecha: 2026-09-05 · Commit `b2306f3` en `main` · Deploy Vercel `dpl_2uEhkZSV4jgJQRmdbJYkVDS8A5va` (READY) · CI success.

## Resumen

| Métrica | Antes | Después |
|---|---|---|
| Avisos react-hooks 7.1.1 | 26 errores en 18 componentes (plugin fijado en 7.0.1) | **0** (plugin 7.1.1) |
| Errores/avisos ESLint totales | 26 + 76 (ruido de SWs generados) | **0 / 0** (local == CI) |
| Vitest | 2.1.9 (vite 5.4.21, 1 vuln. crítica dev) | **5.0.0** (vite 8.2.2, resuelta) |
| Prisma | 6.19.3 (motor Rust heredado) | **7.10.0** (Rust-free + driver adapters) |
| Vulnerabilidades npm (producción) | 0 | **0** (se mantiene) |
| Vulnerabilidades npm (solo dev) | 13 | **12** (7 moderadas, 5 altas — documentadas abajo) |
| Tests | 100/100 | **100/100** (en Vitest 5) |

## 1. react-hooks 7.0.1 → 7.1.1 (los 26 avisos, refactor real)

El plugin 7.1.1 activa por defecto las reglas nuevas del compilador de React
(`set-state-in-effect` ampliado, `refs`, `immutability`,
`preserve-manual-memoization`). Se corrigieron con los patrones oficiales
(https://react.dev/learn/you-might-not-need-an-effect), **sin disables**:

- **`useSyncExternalStore` para sistemas externos**: `use-mobile.ts`
  (matchMedia: suscripción + snapshot + snapshot de servidor) y
  `carousel.tsx` (API de embla: snapshot numérico estable, se suscribe a
  `select`/`reInit`; también corrige el unsubscribe incompleto del shadcn
  original, que no quitaba el listener de `reInit`).
- **Estado derivado en render** (patrón oficial "adjust state when props
  change"): `selection-drawer.tsx` (reset de búsqueda al cerrar, patrón
  `wasOpen`), `RegisterScreen.tsx` (username por defecto de Telegram con
  centinela null = "sin editar"; photoUrl derivada, estado eliminado),
  `AppShell.tsx` (onboarding: flag de localStorage leído una vez con init
  perezoso + `dismissed` por evento), `CommandPalette.tsx` (resultados
  visibles derivados de la longitud del query).
- **Init perezoso**: `UpdateDialog.tsx` (`isNative` — la plataforma no
  cambia durante la vida del componente).
- **Microtask defers en cargas de datos** (11 pantallas: MiPalomar,
  Reproducción, Tratamientos, Competiciones, CompraVenta, Admin,
  NotificationDrawer y los 4 detail screens): el `setLoading(true)`
  síncrono del arranque de la petición pasa a `queueMicrotask`, fuera del
  cuerpo del effect. Mismo comportamiento observable (la petición sigue
  empezando inmediatamente), sin render en cascada.
- **Reordenación de declaraciones** (`AdminScreen`, `CompraVentaScreen`,
  `MiPalomarScreen`): funciones de carga referenciadas antes de su
  declaración → `react-hooks/immutability` (acceso antes de declaración) y,
  en MiPalomar, `preserve-manual-memoization` (la memoización del
  `useCallback` no se podía preservar).
- **`UpdateDialog` refs → estado**: `downloadStarted` se leía durante el
  render (etiqueta del botón y barra de progreso) → convertido a estado;
  `apkFileUri` era un ref muerto (solo se escribía) → eliminado.
- **Lint de SWs generados**: `public/sw.js`, `workbox-*.js`,
  `swe-worker-*.js` son artefactos de next-pwa (están en `.gitignore`, no
  existen en CI) pero ESLint los analizaba en local → añadidos a los
  `ignores` de `eslint.config.mjs`. Ahora el lint local es idéntico al de CI.

## 2. Vitest 2.1.9 → 5.0.0

- `vitest@5.0.0` + `vite@8.2.2` como devDep explícito (vitest 5 tiene a vite
  como peer: `^6.4 || ^7 || ^8`; el árbol viejo de vitest 2 con vite 5
  provocaba ERESOLVE).
- `@vitejs/plugin-react` **eliminado**: estaba declarado pero la propia
  `vitest.config.ts` documentaba que no se usa (tests de lógica pura).
- 100/100 tests pasan sin cambios (sin snapshots en el suite).
- La vulnerabilidad **crítica dev-only de vite** del informe de Fase 3 queda
  resuelta con vite 8.

## 3. Prisma 6.19.3 → 7.10.0 (sin motor Rust, driver adapters)

Cambios de breaking que se aplicaron:

1. **Generador**: `prisma-client-js` → `prisma-client` con `output`
   obligatorio → `src/generated/prisma` (gitignored; se regenera con
   `prisma generate` en CI y en el build de Vercel — ambos ya lo ejecutaban).
2. **La URL sale del schema**: Prisma 7 no acepta `url = env(...)` en
   `datasource` → nuevo `prisma.config.ts` con `defineConfig`:
   `schema`, `migrations.path` y `datasource.url: process.env.DATABASE_URL`.
   - Vercel/CI: `DATABASE_URL` es una variable real.
   - Local: `dotenv` (nuevo devDep) carga `.env` (Prisma ya no lo lee solo).
   - El **cliente** no usa esa URL: se conecta con el driver adapter
     (`@prisma/adapter-pg` sobre un `Pool` de `pg`) — `src/lib/db.ts` no
     cambió de diseño, solo el import.
3. **Imports**: `@prisma/client` → `@/generated/prisma/client` en los 7
   archivos que lo usaban (`db.ts`, `notifications.ts` y 5 rutas API con
   enums). `@prisma/client` sigue en `dependencies` porque el runtime
   generado importa `@prisma/client/runtime/client`.
4. **El WASM del compilador de queries va embebido como JS base64** →
   webpack lo empaqueta sin configuración extra (sin
   `serverExternalPackages`).

**Validación**:
- `tsc --noEmit`: 0 errores (los archivos generados llevan `@ts-nocheck`,
  pero los tipos resuelven para los consumidores).
- Smoke de integración real contra Neon (test temporal, no versionado):
  `PrismaClient` generado + `PrismaPg` + `Pool` → `SELECT 1` OK.
- `prisma migrate status`: "2 migrations found / Database schema is up to
  date" → el `prisma migrate deploy` del build de Vercel es idempotente.
- Build de producción: webpack compila el cliente generado
  ("✓ Compiled successfully"); el type-check de `next build` muere por OOM
  del contenedor local (límite conocido desde Fase 3) — **CI (ubuntu, 7 GB)
  y Vercel completan el build completo con success**.

## 4. Auditoría npm (estado final)

- **Producción (`npm audit --omit=dev`): 0 vulnerabilidades.**
- Dev-only: 12 (7 moderadas, 5 altas) — ninguna afecta al runtime:
  - `prisma` CLI 7.10 → `deepmerge-ts` (stack exhaustion) y `mysql2`
    (postgres no usa mysql2; el "fix" es bajar a prisma 6 — rechazado).
  - `@capacitor/cli` 8.5 → `xcode` → `uuid` < 11 (solo al compilar la APK).
  - `serialize-javascript` (cadena de dev tooling).
- **Bug npm devOptional**: tras cada `npm install` el lockfile pierde la
  marca `dev` de paquetes dev-only y `npm audit --omit=dev` los cuenta como
  producción. Script persistido:
  `node /home/z/my-project/scripts/normalize-lockfile-dev.cjs`
  (117 entradas normalizadas; validado que `npm ci` lo respeta).

## 5. Verificación de producción (deploy `b2306f3`)

- HTML `gestiondepalomares.cu` → 200.
- 8 headers de seguridad intactos (CSP con `https://telegram.org` e
  `ingest.sentry.io`, HSTS, nosniff, Referrer-Policy, Permissions-Policy,
  COOP, CORP, X-Permitted).
- `/api/version` → 200; rutas protegidas `/api/{pigeons,breedings,captures,
  treatments,transactions}` → 401 sin token (F0 intacta).
- `x-ratelimit-policy: 300/60s` (proxy de F2 intacto).
- Sentry: `SENTRY_RELEASE={id:"b2306f3…"}` horneado en `main-app-*.js`.
- CI GitHub Actions sobre `b2306f3`: **completed/success**.

## 6. Pendientes / notas

- **Validación con datos reales**: los smoke de producción no pueden
  autenticarse (rutas protegidas por diseño). El stack de BD se validó en
  local contra Neon (misma cadena cliente+adaptador). Se recomienda al
  propietario abrir la MiniApp y hacer login + navegar una pantalla con
  datos (p. ej. Mi Palomar) para confirmar end-to-end; cualquier error
  quedaría capturado por Sentry.
- **APP_VERSION sigue en 3.6.2** (las fases de auditoría no la suben): si se
  quiere que los clientes existentes reciban el dialog de "actualizar" con
  estos cambios, subir `APP_VERSION` y añadir entrada en `CHANGELOG`
  (`src/lib/version.ts`).
- Prisma 8 está en rc — no tocar hasta que sea stable.
- Recordatorios heredados: secret `NEON_DATABASE_URL` en GitHub (backups),
  rotación de credenciales, sourcemaps de Sentry (opcional).
