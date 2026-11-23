-- v4.3.3 (P2-08 del informe): licencias obtenidas por canje de puntos
-- (500 pts = 1 año). El endpoint /api/license/redeem-points escribe
-- type = 'POINTS' para distinguirlas de regalos (GIFT) y pagos
-- (STARS/QVAPAY) en el panel de administración.

ALTER TYPE "LicenseType" ADD VALUE 'POINTS';
