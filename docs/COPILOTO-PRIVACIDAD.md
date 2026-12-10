# Privacidad del Copiloto IA — qué datos salen y cuáles no

> Documento exigido por el plan V5 §6.5 (P5) para la función Copiloto
> IA: «documentación clara de qué datos salen y cuáles no» y §7.4
> («el copiloto opera con consultas mínimas y anonimizadas, nunca
> envía datos de identificación personal y documenta qué sale del
> sistema»). Versión de la app: 4.33.0 (Fase G).

## Resumen en una línea

El copiloto **no sale del sistema**: las respuestas se construyen con
agregaciones de la propia cuenta (conteos, sumas, promedios) calculadas
en el servidor de PalomaGest, y ninguna pregunta, foto ni dato personal
viaja a servicios de terceros.

## Qué datos usa para responder

| Fuente | Qué se lee | Qué sale en la respuesta |
| --- | --- | --- |
| Palomas (`pigeons`) | conteos por estado | totales activos/inactivos |
| Reproducciones (`breedings`) | conteos por estado activo | nº de parejas por fase, última completada |
| Tratamientos (`treatments`) | conteos activos y retiradas | nº y ventanas de retirada (sin fechas de un ejemplar concreto) |
| Botiquín (`medication_stock`) | lotes por vencer | nº de lotes ≤30 días |
| Capturas (`captures`) | conteos por semana/mes/año | tendencias y rankings por nombre del captor |
| Temporadas/jornadas (`seasons`/`rounds`) | fechas de ventana | ritmo y proyección (estimación etiquetada) |
| Pedigrí (`genetics`) | COI de parejas activas | umbrales y porcentajes |
| Transacciones (`transactions`) | sumas por tipo/año | ingresos/gastos/balance |

**Nunca** se incluyen: el punto de captura (campo opt-in que el plan
prohíbe publicar), el rival de una captura, coordenadas de suelta,
teléfonos, correos, IDs de Telegram ni ningún campo de contacto.

## Registro de auditoría (`copilot_queries`)

Cada consulta deja constancia **sin PII** (pregunta borrada de la
memoria al responder):

- `intent`: código cerrado de la intención detectada (p. ej.
  `CAPTURE_PERFORMANCE`) — nunca el texto de la pregunta.
- `source`: canal (`APP` o `BOT`).
- `recordsUsed`: nº de registros agregados para responder.
- `latencyMs`: tiempo de respuesta (verificación del objetivo <4 s).
- `status`/`error`: éxito o error técnico (solo para depuración).

**Retención corta**: el tick semanal purga las filas con más de 90
días (`COPILOT_QUERY_RETENTION_DAYS`). El borrado es físico, no lógico.

## Análisis de foto (P5-3)

La imagen viaja únicamente en el request hacia el endpoint
`/api/copilot/photo` y se procesa en memoria con `sharp` (local). No
se persiste la imagen, ni sus métricas, ni nada en la BD. La
valoración (nitidez, exposición, encuadre, resolución) vuelve al
cliente y no queda rastro en el servidor.

## Límites de uso

- Función del **plan Pro** (plan §7.3) con límite diario de **30
  consultas** por usuario (APP + BOT comparten el mismo contador,
  reinicio a medianoche UTC).
- El informe semanal se genera **una vez por palomar y semana ISO**
  (cache `copilot_insights`) — no por usuario conectado, para
  contener coste y ruido.

## Verificación de los objetivos del plan

- **Aceptación «pregunta típica respondida en menos de 4 segundos»**:
  el motor es determinista y sin llamadas externas; la latencia se
  registra por consulta (`latencyMs`) y es auditable.
- **«Informe semanal entregado por el bot»**: Notification
  `COPILOT_INSIGHTS` programada al lunes 09:00 UTC por el pipeline
  existente de notificaciones.
- **«Bandera de función»**: el gating por plan (`ProFeature.copilot`)
  cumple el papel de liberación progresiva sin bifurcar código.

## Historial de cambios

- 4.33.0 — Fase G: documento creado junto con el módulo Copiloto IA
  (P5-1..P5-5 del plan V5 §6.5).
