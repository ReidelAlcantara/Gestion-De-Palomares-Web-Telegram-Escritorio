-- Fase 3 (ítems 4-5 del informe §7 — PG-22): índices compuestos
-- JUSTIFICADOS POR EXPLAIN (ANALYZE, BUFFERS) real sobre una rama aislada
-- de Neon con volumen sintético (112.001 capturas, 46.000 transacciones,
-- 18.060 tratamientos, 11.202 reproducciones — evidencia completa en
-- docs/fase3-explain-analisis.md, reproducible con
-- scripts/fase3-explain-audit.mjs).
--
-- 1) Listados/cursor (B2): (userId, columna de orden, id).
--    ANTES (medido): el listado de capturas y transacciones paginaba con
--    el índice GLOBAL de fecha caminando filas de OTROS usuarios
--    (922-975 buffers para servir 100 filas propias — el coste crecía con
--    el TAMAÑO TOTAL de la tabla, no con el del usuario); tratamientos,
--    reproducciones y palomas ordenaban TODO el conjunto del usuario en
--    memoria (Sort top-N). AHORA: Index Scan directo a las filas del
--    usuario (103 buffers, 0.159 ms) y sin sort.
-- 2) Mayor venta/compra (estadísticas): (userId, type, value DESC).
--    ANTES: bitmap de TODAS las filas del usuario + top-N sort
--    (1.672 ms). AHORA: lectura del top-1 directo por índice (0.103 ms).
-- 3) Los (userId) sueltos de las 5 tablas quedan SUBSUMIDOS por el
--    prefijo izquierdo de los compuestos: se retiran para no pagar su
--    coste de escritura en cada INSERT/UPDATE del sync.
--
-- No se añaden índices que el plan NO justifique (documentado en el
-- doc): p.ej. (userId, updatedAt, id) para el sync pull — el
-- (userId, updatedAt) existente ya resuelve el keyset con un incremental
-- sort de ≤500 filas (0.16 ms medidos); y (userId, capturerPigeonId) para
-- el top captores — la agregación debe leer todas las filas del usuario
-- de cualquier forma (4.4 ms a 12k filas propias, cuota B1 aplicada).

-- Listados + cursor: columna de orden por ruta
CREATE INDEX "captures_userId_captureDate_id_idx" ON "captures"("userId", "captureDate", "id");

CREATE INDEX "transactions_userId_createdAt_id_idx" ON "transactions"("userId", "createdAt", "id");

CREATE INDEX "treatments_userId_createdAt_id_idx" ON "treatments"("userId", "createdAt", "id");

CREATE INDEX "breedings_userId_createdAt_id_idx" ON "breedings"("userId", "createdAt", "id");

CREATE INDEX "pigeons_userId_createdAt_id_idx" ON "pigeons"("userId", "createdAt", "id");

-- Mayor venta / mayor compra (estadísticas financieras)
CREATE INDEX "transactions_userId_type_value_idx" ON "transactions"("userId", "type", "value" DESC);

-- Los userId sueltos quedan subsumidos por el prefijo de los compuestos
DROP INDEX "captures_userId_idx";

DROP INDEX "transactions_userId_idx";

DROP INDEX "treatments_userId_idx";

DROP INDEX "breedings_userId_idx";

DROP INDEX "pigeons_userId_idx";
