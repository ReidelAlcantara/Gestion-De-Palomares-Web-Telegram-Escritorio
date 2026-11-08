-- Fase 6 (plan §7-F6, v1.1): la versión de escritorio se elimina.
-- Las rutas /api/auth/desktop/request-code y /api/auth/desktop/verify-code
-- se retiraron del código; la tabla `verification_codes` solo almacenaba
-- códigos efímeros de 6 dígitos (5 min de vida, un solo uso) de ese flujo.
-- La sesión web/APK NO depende de esta tabla (usa JWT firmados +
-- /api/auth/desktop/session), así que el DROP es seguro.
-- El acceso a la mini-app de Telegram (initData) y su webhook tampoco
-- la usan: Telegram se mantiene como canal (decisión 2026-11-09).
-- (SQL verificado con `prisma migrate diff` contra el schema anterior.)

-- DropTable
DROP TABLE "verification_codes";
