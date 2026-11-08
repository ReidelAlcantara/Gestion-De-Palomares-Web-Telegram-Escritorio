-- QvaPay charges (F5): cierre de la deuda técnica de idempotencia de F4
-- (docs/ESTADO-DESARROLLO.md §4-quinter, decisión 5).
--
-- Cada cobro QvaPay (transaction_uuid) se reclama UNA sola vez mediante
-- el UNIQUE de esta tabla: la carrera entre el webhook y la consulta de
-- estado la decide el constraint, no un chequeo-then-act sobre
-- licenses.notes (que la factura siguiente sobrescribe). Cierra el caso
-- límite: dos facturas pagadas + reintento tardío del webhook de la
-- primera → antes extendía un año extra; ahora el claim falla y no
-- extiende.
--
-- Sin FK a users (propósito de auditoría/contabilidad §8.4): el borrado
-- de una cuenta no debe romper el historial de cobros.

CREATE TABLE "qvapay_charges" (
    "id" TEXT NOT NULL,
    "transactionUuid" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qvapay_charges_pkey" PRIMARY KEY ("id")
);

-- Idempotencia: un transaction_uuid = una sola extensión de licencia
CREATE UNIQUE INDEX "qvapay_charges_transactionUuid_key" ON "qvapay_charges"("transactionUuid");
