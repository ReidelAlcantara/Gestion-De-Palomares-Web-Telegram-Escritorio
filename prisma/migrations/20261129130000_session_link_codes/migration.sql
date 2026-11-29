-- Códigos de enlace web → APK (plan fase 1, bloques B1/B4 — PG-10).
--
-- Código de un solo uso (60 s) que canjea la sesión web del navegador por
-- un token nativo del shell de la APK. Ni el JWT legacy ni el token opaco
-- vuelven a viajar por URL/fragment/deep link: viaja un código opaco + un
-- nonce generado por el shell cuyo eco se verifica en el canje (quien
-- intercepte solo el código no puede canjearlo). Se consume en CUALQUIER
-- intento con código válido — también con nonce erróneo (fail-closed contra
-- fuerza bruta del nonce).
--
-- Sin FK (mismo criterio que step_up_challenges): filas de vida cortísima
-- (60 s + limpieza por expiresAt); el borrado de un usuario no debe frenar
-- por un código ya muerto.
CREATE TABLE "session_link_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "creatingSessionId" TEXT,
    "codeHash" TEXT NOT NULL,
    "nonceHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "session_link_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "session_link_codes_codeHash_key" ON "session_link_codes"("codeHash");

-- CreateIndex
CREATE INDEX "session_link_codes_userId_idx" ON "session_link_codes"("userId");

-- CreateIndex
CREATE INDEX "session_link_codes_expiresAt_idx" ON "session_link_codes"("expiresAt");
