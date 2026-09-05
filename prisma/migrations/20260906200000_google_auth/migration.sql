-- Google OAuth (preparativos v3.10):
-- 1) passwordHash opcional: las cuentas creadas vía Google no tienen
--    contraseña (login exclusivo con ID token de Google).
--    Las cuentas email existentes conservan su hash (ambos métodos
--    quedan disponibles tras el "linking").
-- 2) googleId único: lookup directo O(1) al login con Google y
--    garantía de que una identidad Google solo accede a UNA cuenta
--    de la app. Postgres permite múltiples NULLs (cuentas no-Google).
ALTER TABLE "email_accounts" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- Índice único explícito (equivalente al @unique del schema Prisma)
CREATE UNIQUE INDEX "email_accounts_googleId_key" ON "email_accounts"("googleId");
