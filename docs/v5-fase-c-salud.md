# V5 · Fase C «Salud 2.0» (P2) — v4.29.0

> **Estado: COMPLETADA (2026-12-09).** Documento del módulo de salud de la
> transformación V5 (plan maestro §6.2, pilar P2). Registra qué se construyó,
> dónde vive cada pieza y las reglas de negocio que gobiernan el pilar —
> referencia para las fases que CONSUMEN la retirada (D temporada / E torneos).

## Qué trae la fase

| Función (plan V5) | Entregado | Dónde |
|---|---|---|
| P2-1 Calendario sanitario anual | Planes preventivos recurrentes (todo el palomar o grupo) con recordatorio por bot | `HealthProtocol` + pestaña **Prevención** de Tratamientos |
| P2-2 Período de retirada | Vademécum con días por medicamento; ventana por tratamiento; compuerta de inscripción probada | `withdrawalDays/withdrawalUntil` en `Treatment` + `src/lib/withdrawal-core.ts` |
| P2-3 Stock de medicamentos (Pro) | Lotificación con vencimiento y consumo derivado de tratamientos | `MedicationStock` + pestaña **Stock** |
| P2-5 Biblioteca ampliada | 14 fichas de enfermedad (prevención + temporada) + medicamentos con vía y retirada | `src/lib/vademecum.ts` (semilla versionada) |
| P2-6 Historia clínica consolidada | Resumen de salud en la ficha del ejemplar | `/api/pigeons/[id]/health-summary` + tarjeta «Salud» |
| P2-4 Triaje con IA | **Fuera del alcance de la Fase C** (requiere el copiloto de la Fase G; no se marca como hecha) | — |

## Reglas de negocio del pilar (innegociables)

1. **La retirada informa y bloquea la inscripción, no el tratamiento.** Un
   ejemplar dentro de su ventana no puede competir; el criador sigue
   medicando a su criterio (el aviso veterinario del contrato manda).
2. **Ventana = `endDate + withdrawalDays`, liberación a mediodía UTC** del
   día de vencimiento (la federación cuenta días, no horas). El bloqueo de
   inscripción cubre la fecha del evento si `startDate <= fecha < withdrawalUntil`
   (tratamientos aplicados o programados).
3. **Snapshot congelado**: los días de retirada se persisten CON el
   tratamiento; revisiones futuras del vademécum no reescriben historia.
4. **Defensa v4**: tratamientos previos sin ventana (columna a null) se
   recalculan en memoria con la misma fórmula — jamás se reescribe BD v4.
5. **Idempotencia del calendario**: cada ocurrencia se identifica por
   `protocol:{id}:{YYYY-MM-DD}`; el tick de 15 min puede correr dos veces
   sin duplicar recordatorios.
6. **Consumo FEFO**: un curso de tratamiento descuenta 1 unidad del lote más
   próximo a vencer que case por medicamento (dentro de la MISMA transacción
   del tratamiento; el descuento revierte si algo falla).
7. **Declaración offline**: tratamientos siguen offline-first (la retirada
   viaja en el whitelist del sync y se recalcula en el espejo); protocolos y
   botiquín son funciones ONLINE declaradas (aviso honesto sin red).

## Monetización

- **Free**: 1 plan preventivo ACTIVO (pausar libera el cupo), retirada y
  biblioteca completas (pilar «Todos» del plan).
- **Pro**: planes ilimitados + botiquín (`requireProFeature 'stock'`).

## Tubos de notificación (sin infraestructura nueva)

`notifications-cron.yml` (cada 15 min) llama
`GET /api/health/protocols/materialize` (CRON_SECRET) → materializa
ocurrencias de [ayer, hoy+3] como `Notification HEALTH_PROTOCOL`
(scheduledAt 09:00 UTC) → el procesador existente las entrega por el bot.
Vercel Hobby conserva sus 2 crons (snapshot mensual + recompute de genética).

## La compuerta de inscripción (consumo futuro)

```ts
import { assertNoWithdrawal, withdrawalStatusForPigeonsDefensive } from '@/lib/withdrawal';

// Fase D/E, dentro de la transacción de la inscripción:
const gate = assertNoWithdrawal(sources, pigeonIds, fechaDelEvento);
if (gate.blocked) {
  // rechazo con aviso: gate.blockedPigeons → [{ pigeonId, until, medication, disease }]
}
```

Los criterios de salida de la fase se ejercitan en
`src/lib/__tests__/withdrawal-core.test.ts` (bloqueo dentro de ventana,
liberación al vencer, todo-el-palomar, tratamientos programados).

## Migración

`20261209120000_v5_fase_c_salud` — aditiva y reversible: dos columnas + índice
en `treatments`, tres tablas nuevas (`health_protocols`,
`health_protocol_pigeons`, `medication_stock`) y
`ALTER TYPE "NotificationType" ADD VALUE 'HEALTH_PROTOCOL'`. Validada en rama
efímera de Neon (copy-on-write) antes del merge; el build de Vercel la aplica
en producción (migrate-deploy con calentamiento).

## Archivos de referencia

- Núcleo puro (cliente-seguro): `src/lib/withdrawal-core.ts` · `src/lib/vademecum.ts`
- Consulta BD: `src/lib/withdrawal.ts` · `src/lib/health-protocols.ts` · `src/lib/medication-stock.ts`
- Rutas: `/api/health/protocols` (+`[id]`, `materialize`) · `/api/health/stock` (+`[id]`) · `/api/health/withdrawal-status` · `/api/pigeons/[id]/health-summary`
- UI: pestañas Prevención/Stock (`ProtocolsSection`, `StockSection`), retirada en `TreatmentCard`/`TreatmentDetailScreen`/`AddTreatmentForm`/perfil
- Pruebas: `vademecum.test.ts`, `withdrawal-core.test.ts`, `health-protocols.test.ts` + rutas `health/`
