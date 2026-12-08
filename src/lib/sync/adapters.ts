// ============================================
// SYNC OFFLINE (cliente) - Adaptadores espejo → datos de pantalla
// ============================================
// Convierten filas crudas del espejo local (SyncRow) a los shapes que
// esperan las tarjetas/pantallas de Tratamientos, Reproducción y
// CompraVenta, resolviendo las referencias a palomas desde el propio
// espejo (offline incluido). Los campos calculados (progreso, isActive,
// duración, eclosión esperada, edad de pichones) se recalculan en lectura
// porque dependen de la fecha actual; los relacionales (pigeonCount,
// pigeons cacheados del GET, chicks vía birthBreedingId) vienen en la
// fila del espejo tal como los devolvió el servidor.
// ============================================
import { calculateAge } from '@/lib/age-calculator';
import type { TreatmentCardData } from '@/components/treatment/TreatmentCard';
import type { BreedingCardData } from '@/components/breeding/BreedingCard';
import type { SyncRow } from './types';
// V5 Fase C (P2-2): fórmula única de la ventana de retirada para el
// espejo offline (núcleo puro, cliente-seguro).
import { computeWithdrawalUntil } from '@/lib/withdrawal-core';

// ============================================
// Helpers de coerción (el espejo es plano y sin tipos)
// ============================================
function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function nstr(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

/** Mapa id → fila del espejo de palomas (resolución de referencias offline). */
export function pigeonsByIdMap(pigeons: SyncRow[]): Map<string, SyncRow> {
  return new Map(pigeons.map((p) => [p.id, p]));
}

// Referencia mínima de paloma (mismo shape que devuelven los GET REST)
interface PigeonRef {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
}

function pigeonRef(p: SyncRow | undefined, fallbackId: string): PigeonRef {
  if (!p) return { id: fallbackId, name: '—', color: '', sex: '', role: '' };
  return {
    id: str(p.id, fallbackId),
    name: str(p.name, '—'),
    color: str(p.color),
    sex: str(p.sex, 'UNDEFINED'),
    role: str(p.role, 'UNDEFINED'),
  };
}

// ============================================
// TRATAMIENTOS
// ============================================
// Métricas dependientes de hoy (misma fórmula que /api/treatments)
export function treatmentMetrics(startDate: string, endDate: string): { progress: number; isActive: boolean; durationDays: number } {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const today = new Date();
  const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  const elapsedDays = Math.max(0, Math.ceil((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  const progress = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));
  const isActive = today >= start && today <= end;
  return { progress, isActive, durationDays: totalDays };
}

// Referencia de paloma con campos opcionales de detalle (status/photo)
export type TreatmentPigeonRef = TreatmentCardData['pigeons'][number] & {
  status?: string;
  photo?: string | null;
};

// Resultado del adaptador de tratamientos (pigeons enriquecidos)
export interface TreatmentMirrorData extends TreatmentCardData {
  pigeons: TreatmentPigeonRef[];
}

function treatmentPigeonRef(p: SyncRow | undefined, fallbackId: string): TreatmentPigeonRef {
  const base = pigeonRef(p, fallbackId);
  if (!p) return base;
  return { ...base, status: str(p.status, 'ACTIVE'), photo: nstr(p.photo) };
}

// Fila del espejo → TreatmentMirrorData (+ pigeons para el detalle)
export function toTreatmentData(t: SyncRow, pigeonsById?: Map<string, SyncRow>): TreatmentMirrorData {
  const startDate = str(t.startDate, new Date().toISOString());
  const endDate = str(t.endDate, new Date().toISOString());
  const { progress, isActive, durationDays } = treatmentMetrics(startDate, endDate);

  // Pacientes: (a) RESOLUCIÓN por pigeonIds — la lista autoritativa del
  // servidor que llega en el pull (v4.3.14, P1-05 3ª verificación:
  // ANTES el array `pigeons` cacheado de un GET online tenía prioridad
  // y ocultaba cambios hechos desde otro dispositivo — un paciente
  // quitado seguía visible); (b) array cacheado del GET online como
  // RESPALDO cuando no hay pigeonIds (tratamiento aún sin sync), (c) vacío
  let pigeons: TreatmentPigeonRef[] = [];
  if (Array.isArray(t.pigeonIds) && pigeonsById) {
    pigeons = (t.pigeonIds as unknown[])
      .map((id) => pigeonsById.get(String(id)))
      .filter((p): p is SyncRow => !!p)
      .map((p) => treatmentPigeonRef(p, p.id));
  } else if (Array.isArray(t.pigeons)) {
    pigeons = (t.pigeons as unknown[]).map((p) => treatmentPigeonRef(p as SyncRow, str((p as SyncRow | null)?.id)));
  }
  // Nota: cuando el pull ya invalidó la clave local `pigeons` y la fila
  // trae pigeonIds (siempre, tras v4.3.14), el espejo refleja la lista
  // REAL del servidor; el respaldo (b) solo cubre tratamientos creados
  // offline que aún no pasaron por el servidor.
  // v4.3.19 (P1-05 residuo, 5ª verificación): pigeonIds (presente SIEMPRE
  // en filas del servidor desde v4.3.14) es la fuente REAL del conteo;
  // el pigeonCount numérico queda como RESPALDO — cruzar HTTP no elimina
  // la clave (`JSON.stringify` omite undefined y el merge conserva la
  // previa), así que podía quedar obsoleto si otro dispositivo quitó un
  // paciente: la lista del detalle se actualizaba pero la tarjeta seguía
  // mostrando el número anterior.
  const pigeonCount = Array.isArray(t.pigeonIds)
    ? (t.pigeonIds as unknown[]).length
    : Number.isInteger(t.pigeonCount)
      ? num(t.pigeonCount, 0)
      : pigeons.length;

  return {
    id: str(t.id),
    disease: str(t.disease),
    medication: str(t.medication),
    dosage: str(t.dosage),
    frequency: str(t.frequency),
    startDate,
    endDate,
    duration: num(t.duration, durationDays),
    veterinarian: nstr(t.veterinarian),
    observations: nstr(t.observations),
    isAllLoft: bool(t.isAllLoft),
    // V5 Fase C (P2-2): retirada del espejo — paridad offline con el
    // contrato del servidor. withdrawalUntil ISO (o null); inWithdrawal
    // se deriva HOY con la MISMA fórmula (until > ahora). Tratamientos
    // v4 sin retirada: días 0/null → badge apagado (aditivo). Los
    // creados OFFLINE sin withdrawalUntil (el servidor lo resolverá al
    // confirmar) se recalculan aquí con la MISMA fórmula del núcleo puro
    // — el chip de retirada enciende sin red, sin duplicar lógica.
    withdrawalDays: num(t.withdrawalDays, 0),
    withdrawalUntil: (() => {
      const iso = nstr(t.withdrawalUntil);
      if (iso) return iso;
      const days = num(t.withdrawalDays, 0);
      if (days <= 0) return null;
      return computeWithdrawalUntil(new Date(endDate), days)?.toISOString() ?? null;
    })(),
    inWithdrawal: (() => {
      const iso = nstr(t.withdrawalUntil);
      if (iso) return new Date(iso).getTime() > Date.now();
      const days = num(t.withdrawalDays, 0);
      if (days <= 0) return false;
      const until = computeWithdrawalUntil(new Date(endDate), days);
      return !!until && until.getTime() > Date.now();
    })(),
    createdAt: str(t.createdAt, t.updatedAt),
    progress,
    isActive,
    pigeonCount,
    pigeons,
  };
}

// ============================================
// CALENDARIO DE TRATAMIENTOS (Fase C2)
// ============================================
// Deriva la vista de calendario mensual del espejo local (cálculo puro,
// misma lógica que /api/treatments/calendar): tratamientos que solapan el
// mes, días del mes en que aplican, progreso/isActive según hoy.
export interface CalendarTreatment {
  id: string;
  disease: string;
  medication: string;
  dosage: string;
  frequency: string;
  startDate: string;
  endDate: string;
  duration: number;
  isAllLoft: boolean;
  isActive: boolean;
  progress: number;
  pigeonCount: number;
  daysInMonth: number[];
}

export interface TreatmentCalendarData {
  month: string;
  year: number;
  totalDaysInMonth: number;
  treatments: CalendarTreatment[];
}

/** Filas del espejo → shape de /api/treatments/calendar (paridad total). */
export function buildTreatmentCalendar(rows: SyncRow[], month: string, today: Date = new Date()): TreatmentCalendarData {
  const [yearStr, monthStr] = month.split('-');
  const year = parseInt(yearStr, 10);
  const monthNum = parseInt(monthStr, 10);
  // v4.2.0 (auditoría A-1): límites del mes en UTC — el servidor corre
  // en UTC (Vercel) y calcula `new Date(y, m-1, 1)` como medianoche UTC;
  // el cliente en TZ≠UTC lo calculaba como medianoche LOCAL → el mismo
  // tratamiento mostraba días distintos (o desaparecía) offline.
  // Paridad = mismos instantes absolutos, recorridos con getUTCDate.
  const monthStart = new Date(Date.UTC(year, monthNum - 1, 1));
  const monthEnd = new Date(Date.UTC(year, monthNum, 0, 23, 59, 59, 999));

  const treatments: CalendarTreatment[] = [];
  for (const t of rows) {
    if (t.deletedAt) continue;
    const start = new Date(str(t.startDate, ''));
    const end = new Date(str(t.endDate, ''));
    if (isNaN(start.getTime()) || isNaN(end.getTime())) continue;
    // Solapamiento con el mes (misma condición que la ruta REST)
    if (start > monthEnd || end < monthStart) continue;

    const effectiveStart = start < monthStart ? monthStart : start;
    const effectiveEnd = end > monthEnd ? monthEnd : end;

    const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    const elapsedDays = Math.max(0, Math.ceil((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    const progress = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));
    const isActive = today >= start && today <= end;

    // Recorrido en UTC (los límites y las fechas de los tratamientos
    // son instantes absolutos — el "día del mes" debe leerse en UTC)
    const days: number[] = [];
    const current = new Date(effectiveStart);
    while (current <= effectiveEnd) {
      days.push(current.getUTCDate());
      current.setUTCDate(current.getUTCDate() + 1);
    }

    const isAllLoft = bool(t.isAllLoft);
    const pigeonCount = isAllLoft
      ? -1
      : Array.isArray(t.pigeonIds)
        ? (t.pigeonIds as unknown[]).length
        : Array.isArray(t.pigeons)
          ? (t.pigeons as unknown[]).length
          : 0;

    treatments.push({
      id: str(t.id),
      disease: str(t.disease),
      medication: str(t.medication),
      dosage: str(t.dosage),
      frequency: str(t.frequency),
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      duration: num(t.duration, totalDays),
      isAllLoft,
      isActive,
      progress,
      pigeonCount,
      daysInMonth: days,
    });
  }

  return {
    month,
    year,
    totalDaysInMonth: monthEnd.getUTCDate(),
    treatments,
  };
}

// ============================================
// REPRODUCCIONES
// ============================================
// Eclosión esperada: segundo huevo + 17 días (misma regla que el servidor)
export function expectedHatchFrom(secondEggDate: string | null): string | null {
  if (!secondEggDate) return null;
  return new Date(new Date(secondEggDate).getTime() + 17 * 24 * 60 * 60 * 1000).toISOString();
}

// Fila del espejo → BreedingCardData
export function toBreedingData(b: SyncRow, pigeonsById: Map<string, SyncRow>): BreedingCardData {
  const firstEggDate = nstr(b.firstEggDate);
  const secondEggDate = nstr(b.secondEggDate);
  return {
    id: str(b.id),
    maleId: str(b.maleId),
    femaleId: str(b.femaleId),
    firstEggDate,
    secondEggDate,
    expectedHatchDate: nstr(b.expectedHatchDate) ?? expectedHatchFrom(secondEggDate),
    useFosters: bool(b.useFosters),
    fosterMaleId: nstr(b.fosterMaleId),
    fosterFemaleId: nstr(b.fosterFemaleId),
    state: str(b.state, 'CROSS_REGISTERED'),
    notes: nstr(b.notes),
    chickCount: 0, // lo completa el llamador con breedingChicks()
    // Preferir la referencia anidada cacheada del GET online (incluye
    // palomas cuya tumba ya salió del espejo); si no, resolver por id
    male: typeof b.male === 'object' && b.male !== null
      ? (b.male as unknown as PigeonRef)
      : pigeonRef(pigeonsById.get(str(b.maleId)), str(b.maleId)),
    female: typeof b.female === 'object' && b.female !== null
      ? (b.female as unknown as PigeonRef)
      : pigeonRef(pigeonsById.get(str(b.femaleId)), str(b.femaleId)),
    fosterMale: b.fosterMaleId
      ? (typeof b.fosterMale === 'object' && b.fosterMale !== null
          ? (b.fosterMale as unknown as PigeonRef)
          : pigeonRef(pigeonsById.get(str(b.fosterMaleId)), str(b.fosterMaleId)))
      : null,
    fosterFemale: b.fosterFemaleId
      ? (typeof b.fosterFemale === 'object' && b.fosterFemale !== null
          ? (b.fosterFemale as unknown as PigeonRef)
          : pigeonRef(pigeonsById.get(str(b.fosterFemaleId)), str(b.fosterFemaleId)))
      : null,
  };
}

// Pichones de una reproducción: palomas del espejo con birthBreedingId
// (misma relación que usa el servidor: Pigeon.birthBreeding → Breeding)
export interface BreedingChick {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
  birthDate: string | null;
  status: string;
  photo: string | null;
  age: { value: number; unit: string; label: string } | null;
}

export function breedingChicks(allPigeons: SyncRow[], breedingId: string): BreedingChick[] {
  return allPigeons
    .filter((p) => p.birthBreedingId === breedingId && !p.deletedAt)
    .map((c) => {
      const birthDate = nstr(c.birthDate);
      return {
        id: str(c.id),
        name: str(c.name, 'Pichón'),
        color: str(c.color),
        sex: str(c.sex, 'UNDEFINED'),
        role: str(c.role, 'CHICK'),
        birthDate,
        status: str(c.status, 'ACTIVE'),
        photo: nstr(c.photo),
        age: birthDate ? calculateAge(new Date(birthDate)) : null,
      };
    });
}

// ============================================
// TRANSACCIONES
// ============================================
export interface TransactionMirrorData {
  id: string;
  type: string;
  itemType: string;
  value: number;
  contact: string | null;
  observations: string | null;
  createdAt: string;
  pigeonId: string | null;
  pigeonName: string | null;
  pigeonColor: string | null;
  articleName: string | null;
  articleCategory: string | null;
  pigeon: {
    id: string;
    name: string;
    color: string;
    photo: string | null;
    status: string;
  } | null;
}

// Fila del espejo → TransactionMirrorData (value llega como string Decimal)
export function toTransactionData(t: SyncRow, pigeonsById: Map<string, SyncRow>): TransactionMirrorData {
  const pigeonId = nstr(t.pigeonId);
  const pigeonRow = pigeonId ? pigeonsById.get(pigeonId) : undefined;
  // Preferir la referencia anidada cacheada del GET online; si no, por id
  const nested = typeof t.pigeon === 'object' && t.pigeon !== null
    ? (t.pigeon as { id?: unknown; name?: unknown; color?: unknown; photo?: unknown; status?: unknown })
    : undefined;
  const source = nested ?? (pigeonRow
    ? {
        id: pigeonRow.id,
        name: str(pigeonRow.name, '—'),
        color: str(pigeonRow.color),
        photo: nstr(pigeonRow.photo),
        status: str(pigeonRow.status, 'ACTIVE'),
      }
    : undefined);
  return {
    id: str(t.id),
    type: str(t.type, 'PURCHASE'),
    itemType: str(t.itemType, 'ARTICLE'),
    value: num(t.value),
    contact: nstr(t.contact),
    observations: nstr(t.observations),
    createdAt: str(t.createdAt, t.updatedAt),
    pigeonId,
    pigeonName: nstr(t.pigeonName),
    pigeonColor: nstr(t.pigeonColor),
    articleName: nstr(t.articleName),
    articleCategory: nstr(t.articleCategory),
    pigeon: source && typeof source.id === 'string'
      ? {
          id: str(source.id),
          name: str(source.name, '—'),
          color: str(source.color),
          photo: nstr(source.photo),
          status: str(source.status, 'ACTIVE'),
        }
      : null,
  };
}

// Resumen financiero local (mismo cálculo que /api/transactions/summary).
// value puede llegar como number (adaptado) o string (Decimal del servidor)
export function transactionsSummary(rows: { type: string; value: number | string }[]): { totalIncome: number; totalExpenses: number; netBalance: number } {
  let totalIncome = 0;
  let totalExpenses = 0;
  for (const r of rows) {
    const v = typeof r.value === 'number' ? r.value : Number(r.value) || 0;
    if (r.type === 'SALE') totalIncome += v;
    else totalExpenses += v;
  }
  return { totalIncome, totalExpenses, netBalance: totalIncome - totalExpenses };
}
