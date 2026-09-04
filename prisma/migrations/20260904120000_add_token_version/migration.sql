-- Fase 2 (auditoría): revocación de JWT
-- Columna tokenVersion en users: al incrementarla, todos los JWT emitidos
-- con versiones anteriores dejan de validar (extractUserId compara
-- payload.tv con este valor). Valor por defecto 0 = los JWT existentes
-- (emitidos sin tv, tratados como 0) siguen siendo válidos.
ALTER TABLE "users" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
