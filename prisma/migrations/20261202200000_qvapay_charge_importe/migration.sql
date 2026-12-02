-- v4.23.0 (plan QvaPay §7-F9, contabilidad): registrar el importe y la
-- moneda de cada cobro EN el momento del reclamo. Los dos webhooks ya
-- validan el importe esperado contra pricing.ts (QvaPay: amount == 4 qUSD;
-- Stars: total_amount == 200 XTR); congelarlo aquí hace el registro
-- contable fiel aunque el precio cambie en el futuro (el histórico no
-- se recalcula con el precio nuevo).
--
-- Nullable a propósito: las filas históricas (cobros previos a v4.23.0)
-- no tienen importe registrado — el export mensual las reconstruye con
-- el precio vigente de entonces y lo marca como "histórico".
ALTER TABLE "qvapay_charges" ADD COLUMN "importe" DECIMAL(10,2);
ALTER TABLE "qvapay_charges" ADD COLUMN "moneda" TEXT;
