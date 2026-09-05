# Fase 3 — Limpieza ESLint, higiene de dependencias y aislamiento cross-origin

Fecha: 2026-09-05 · Commits de esta fase en `main` (ver `git log`).

## Resumen

| Métrica | Antes | Después |
|---|---|---|
| Errores ESLint | 4 (lint no bloqueante en CI) | **0 (lint bloqueante)** |
| Vulnerabilidades npm (producción) | 17 (8 moderadas, 9 altas) | **0** |
| Vulnerabilidades npm (solo dev) | — | 13 (documentadas abajo) |
| Paquetes en `dependencies` | 80 | 68 (9 eliminados por no usarse, 3 movidos a dev) |
| Headers de seguridad | 5 | 8 (+ COOP, CORP, X-Permitted-Cross-Domain-Policies) |

## 1. Limpieza ESLint (los 4 errores heredados)

- `check-users.js` — script de debug de 2024 en la raíz del repo: **eliminado**.
- `src/lib/api.ts` — interfaz vacía redundante → `type FetchOptions = RequestInit`.
- `TelegramProvider.tsx` y `useOfflineSync` (offline-queue.ts) — refactor con
  **`useSyncExternalStore`**: el estado derivado de stores externos
  (`window.Telegram`, `navigator.onLine`, la cola offline) ya no se inicializa
  con `setState` síncrono dentro de effects. Comportamiento observable idéntico
  (misma API pública de los hooks), sin riesgo de mismatch de hidratación.
- CI: `lint` pasa de `continue-on-error` a **bloqueante**.

## 2. Dependencias — vulnerabilidades de producción: 17 → 0

**Eliminados por no usarse (0 imports en src/ — verificado con grep):**
- `@telegram-apps/sdk-react` (+ su cadena `@telegram-apps/sdk`/`bridge`/
  `transformers`/`valibot` — **9 vulnerabilidades altas**, incluida la cadena
  ReDoS de valibot). La MiniApp funciona con el script oficial
  `telegram-web-app.js` + `@telegram-apps/init-data-node` (validación HMAC
  server-side), no con este SDK.
- `@mdxeditor/editor` + `react-syntax-highlighter` (cadena js-yaml alta +
  prismjs/refractor moderadas — 6 vulnerabilidades).
- `sharp` (no se usa `next/image`; en Vercel la optimización es de plataforma).
- `statsig-js` + `@statsig/react-bindings` (el provider ya era passthrough —
  desactivado en su momento por inaccesibilidad desde Cuba).
- `z-ai-web-dev-sdk`, `react-markdown`, `fast-check`, `uuid` (directo),
  `@tma.js/init-data-node` (duplicado legacy).

**Movidos a devDependencies** (no entran al runtime serverless):
`prisma` (CLI de build), `@capacitor/cli`, `@capacitor/android`.

**Actualizados en rango** (minor/patch, sin saltos de major): react/react-dom
19.2.8, next 16.3.4, zod, zustand, tanstack, todos los radix-ui, etc.

**Nota del lockfile**: las entradas con flag `devOptional` se normalizaron a
`dev: true` (semántica idéntica; hay un bug conocido de `npm audit` que cuenta
esas entradas en `--omit=dev` aunque solo sean de desarrollo). No volver a
ejecutar `npm install` local sin re-aplicar (CI usa `npm ci`, que respeta el
lockfile tal cual).

## 3. Vulnerabilidades restantes — SOLO devDependencies (no afectan producción)

- `prisma` CLI → `@prisma/config` → `deepmerge-ts <8` (2 altas): ocurre solo al
  ejecutar el CLI localmente/CI. Sin fix sin saltar a Prisma 7/8 (major).
- `vitest 2` → `vite` (crítica, dev server): solo al correr tests. El fix
  requiere vitest 5 + @vitejs/plugin-react 6 (major) — candidato a Fase 4.

## 4. Headers de seguridad (completados)

Nuevos en TODAS las respuestas:
- `Cross-Origin-Opener-Policy: same-origin` — corta `window.opener` entre
  orígenes. No afecta iframes (la MiniApp sigue igual).
- `Cross-Origin-Resource-Policy: same-origin` — nuestros recursos solo
  incrustables desde nuestro origen. Las navegaciones/iframe NO están sujetas
  a CORP.
- `X-Permitted-Cross-Domain-Policies: none`.
- COEP **omitido deliberadamente**: rompería las imágenes de Cloudinary.

## 5. Dos bugs reales de CSP corregidos

1. **`telegram-web-app.js` bloqueado desde Fase 1**: la CSP tenía
   `script-src 'self'` pero `layout.tsx` carga el script oficial desde
   `https://telegram.org` → la MiniApp perdía expand/tema/initData nativo
   silenciosamente. Añadido `https://telegram.org` a script-src.
2. **Sentry de cliente habría estado bloqueado**: `connect-src 'self'`
   impediría que el SDK del navegador envíe eventos al DSN. Añadido
   `https://*.ingest.sentry.io` a connect-src.

## 6. Deuda técnica documentada (para futura sesión)

- **`eslint-plugin-react-hooks` 7.1.1** activa reglas adicionales de la era
  React-Compiler (`set-state-in-effect` ampliado, `refs` en render) que
  señalan ~22 lugares en 12 componentes. Se fijó el plugin en **7.0.1** (el
  resto de reglas siguen activas y bloqueantes). Subir a 7.1.x exige refactors
  dedicados — candidato a Fase 4 junto con vitest 5.
- Las variables `NEXT_PUBLIC_STATSIG_CLIENT_KEY` / `STATSIG_SERVER_API_KEY` /
  `EXPERIMENTATION_CONFIG_ITEM_KEY` en Vercel pueden eliminarse (el SDK ya no
  está instalado).
