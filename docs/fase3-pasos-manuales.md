# Fase 3 — Pasos manuales del propietario

Fecha: 2026-12-02 · Estado del código: **completado y desplegado** (B1 → B5, v4.17.0 → v4.21.0)

La Fase 3 (rendimiento y escalabilidad, informe §7) incluyó: cuotas a reportes costosos, paginación
por cursor + límites por defecto, índices compuestos justificados con EXPLAIN ANALYZE real,
procesamiento de imágenes antes de subir y el blindaje del Service Worker (sin caché de respuestas
de `/api/**` + aviso de nueva versión con pestaña abierta).

Todo lo verificable en CI quedó automatizado y verde. Lo siguiente **solo puedes hacerlo tú**:

---

## 1. Actualización PWA con pestaña abierta — matriz de producción (B5, PG-30)

Tras el deploy de la v4.21.0 (o cualquier deploy posterior), con una pestaña de la app
**abierta desde antes del deploy**:

1. **Aviso de nueva versión:** en la pestaña abierta aparece "Nueva versión disponible"
   (toast con botón "Recargar", no bloqueante). La pestaña sigue usable mientras
   tanto — nada se recarga solo.
2. **Recarga segura:** pulsar "Recargar" → la app carga la versión nueva y funciona
   normal (verificar p. ej. que el Dashboard responde).
3. **Chunk renombrado:** si en vez de recargar navegas a una pantalla aún no visitada
   (p. ej. Estadísticas) y el navegador pide un chunk que ya no existe, aparece la
   pantalla "Hay una versión nueva de la app" con el botón "Recargar la app".
4. **Sin datos ajenos en caché:** cerrar sesión y entrar con otra cuenta en el MISMO
   navegador: lo que se ve debe ser SOLO de la cuenta activa (el SW ya no cachea
   respuestas de `/api/**`; los datos offline viven en el espejo IndexedDB, que se
   limpia con la sesión).
5. **Verificación objetiva (DevTools, opcional):** Application → Cache Storage: no
   debe existir la cache `apis` (solo `precache-v2`, `pages`, `static-*`, etc.).

> Lo automatizado equivalente: `scripts/verify-sw.mjs` (CI, tras cada build), el smoke
> diario de producción (aserción sobre el sw.js desplegado) y `scripts/verify-sw-update.mjs`
> (reproducible local con `next build && next start`: ejecutado 5/5 en verde en esta fase).

## 2. Rotación de credenciales (acordado: al cierre de las fases 3–4)

Pendiente explícito con el dueño desde el cierre de la Fase 1: los tokens expuestos en el
historial de la sesión deben rotarse al terminar la Fase 4. Recordatorio de cómo se hace
cada uno:

- **Vercel:** Settings → Tokens → crea uno nuevo → actualiza los secrets que lo usen →
  revoca el viejo (el usado en esta sesión ya fue revocado durante la Fase 3;
  el listado del proyecto quedó limpio — verificado).
- **GitHub:** Settings → Developer settings → Personal access tokens → rotar.
- **Neon:** Console → Account → API keys → regenerar.
- **Tras rotar:** verificar un CI verde y un deploy de producción sano (el pipeline usa
  los tokens de GitHub Actions; los locales solo los usamos en esta sesión).
