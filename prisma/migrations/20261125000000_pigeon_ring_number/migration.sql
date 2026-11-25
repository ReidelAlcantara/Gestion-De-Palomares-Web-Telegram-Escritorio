-- v4.3.15: No. de anilla opcional en el registro de palomas.
-- Campo pedido por el usuario (25/11/2026): identificación federada
-- del anillo (anilla) en el formulario Nueva Paloma. Opcional —
-- retrocompatible con todos los registros existentes (NULL).

ALTER TABLE "pigeons" ADD COLUMN "ringNumber" TEXT;
