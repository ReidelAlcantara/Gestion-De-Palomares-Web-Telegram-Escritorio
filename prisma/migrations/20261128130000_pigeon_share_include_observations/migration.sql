-- Ficha pública con privacidad granular (v4.9.0 — PG-24 del informe de
-- auditoría 2026-11-28): las observaciones del ejemplar pueden contener
-- datos que el dueño no pretendía publicar; ahora se excluyen del enlace
-- público salvo decisión explícita (opt-in por enlace, default FALSE).
-- Los enlaces existentes pasan a NO mostrar observaciones hasta que el
-- dueño active el interruptor (privacidad por defecto).

ALTER TABLE "pigeons" ADD COLUMN "shareIncludeObservations" BOOLEAN NOT NULL DEFAULT false;
