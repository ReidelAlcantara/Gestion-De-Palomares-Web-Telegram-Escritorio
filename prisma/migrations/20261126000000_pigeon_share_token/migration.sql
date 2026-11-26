-- v4.4.0 (mejora 1): enlace público de la ficha del ejemplar.
-- Token aleatorio por paloma; NULL = sin enlace (privado, por defecto).
-- Nullable + unique: retrocompatible (las filas existentes quedan NULL)
-- y no bloquea la tabla.

ALTER TABLE "pigeons" ADD COLUMN "shareToken" TEXT;

-- Único: la consulta pública /p/[token] resuelve por este índice.
CREATE UNIQUE INDEX "pigeons_shareToken_key" ON "pigeons"("shareToken");
