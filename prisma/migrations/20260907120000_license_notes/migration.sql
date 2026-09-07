-- v4.2.0: idempotencia de pagos Telegram Stars
-- Registro del id de cargo (telegram_payment_charge_id) en la licencia
-- para que los reintentos del webhook no re-extiendan +1 año.
ALTER TABLE "licenses" ADD COLUMN "notes" TEXT;
