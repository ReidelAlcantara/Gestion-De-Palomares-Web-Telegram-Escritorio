// ============================================
// EXPORTACIÓN DEL PERFIL DE PALOMA - PalomaGest
// ============================================
// v4.3.18: ficha PDF profesional y texto de compartición.
//
// - El PDF se genera EN EL CLIENTE con jsPDF (import dinámico:
//   el bundle de ~350 kB solo se descarga al exportar por primera
//   vez; funciona sin red igual que el resto de la app).
// - El texto de share sirve para WhatsApp y Telegram (bold con
//   asteriscos lo interpreta WhatsApp; Telegram lo muestra plano).
// - Compartir el archivo PDF usa la Web Share API (móvil: aparece
//   WhatsApp/Telegram entre los destinos); si el navegador no
//   soporta compartir archivos, se comparte solo el texto.
// ============================================

import { conditionRoleGender, getSexLabel, getBajaTypeLabel } from '@/lib/age-calculator';
import { optimizedImageUrl } from '@/lib/image-url';

// Tipos mínimos que la pantalla ya tiene cargados (evita re-fetch:
// el PDF y el share funcionan también offline con los datos en pantalla)
export interface PigeonExportData {
  id: string;
  name: string;
  ringNumber: string | null;
  color: string;
  breed: string | null;
  sex: string;
  birthDate: string | null;
  role: string;
  photo: string | null;
  status: string;
  bajaType: string | null;
  bajaDate: string | null;
  bajaReason: string | null;
  observations: string | null;
  motherId: string | null;
  fatherId: string | null;
  motherName: string | null;
  fatherName: string | null;
  mother?: { id: string; name: string; color: string; role: string; sex: string };
  father?: { id: string; name: string; color: string; role: string; sex: string };
  children?: { id: string; name: string; color: string; role: string; sex: string; birthDate: string | null }[];
  sons?: { id: string; name: string; color: string; role: string; sex: string; birthDate: string | null }[];
  age: { value: number; unit: string; label: string } | null;
  createdAt: string;
  // v4.4.0: token del enlace público (null/undefined = sin enlace)
  shareToken?: string | null;
  // v4.4.0: árbol genealógico (opcional — el PDF imprime la sección
  // de abuelos solo si llega)
  pedigree?: {
    father: { name: string } | null;
    mother: { name: string } | null;
    paternalGrandfather: { name: string } | null;
    paternalGrandmother: { name: string } | null;
    maternalGrandfather: { name: string } | null;
    maternalGrandmother: { name: string } | null;
    // V5 Fase B (P1): generaciones 4-5 (opcional — los espejos
    // offline viejos no las traen; el PDF las imprime si llegan).
    // Contrato tolerante: array con posibles huecos null (el PDF
    // los filtra al imprimir)
    greatGrandparents?: ({ name: string } | null)[] | null;
    greatGreatGrandparents?: ({ name: string } | null)[] | null;
  } | null;
  // V5 Fase B (P1): COI del ejemplar (si la pantalla lo cargó: la
  // sección «Genética» del PDF se imprime solo si llega)
  coi?: { coi: number } | null;
}

export interface BreedingExportRow {
  id: string;
  state: string;
  createdAt: string;
  chickCount: number;
  male?: { name: string } | null;
  female?: { name: string } | null;
}

export interface TreatmentExportRow {
  id: string;
  disease: string;
  medication: string;
  dosage: string;
  duration: number | string;
  startDate: string;
}

export interface CaptureExportRow {
  id: string;
  captureDate: string;
  capturedName: string;
  capturedColor: string;
  ringNumber: string | null;
}

export interface ProfileExportLists {
  breedings: BreedingExportRow[];
  treatments: TreatmentExportRow[];
  captures: CaptureExportRow[];
}

// ============================================
// Texto de compartición (WhatsApp / Telegram)
// ============================================
export function buildPigeonShareText(
  pigeon: PigeonExportData,
  lists: ProfileExportLists,
  opts: { publicUrl?: string | null } = {}
): string {
  const lines: string[] = [];
  const role = conditionRoleGender(pigeon.role, pigeon.sex);
  const offspring = [...(pigeon.children ?? []), ...(pigeon.sons ?? [])];

  lines.push(`🪶 *${pigeon.name}* — Ficha de Ejemplar`);
  if (pigeon.ringNumber) lines.push(`🏷️ Anilla: ${pigeon.ringNumber}`);
  lines.push(
    `🧬 ${pigeon.breed || 'Cruza'} · ${pigeon.color} · ${getSexLabel(pigeon.sex)} · ${role}`
  );
  if (pigeon.birthDate) {
    const nac = new Date(pigeon.birthDate).toLocaleDateString('es-ES', {
      day: 'numeric', month: 'long', year: 'numeric',
    });
    lines.push(`🎂 Nacimiento: ${nac}${pigeon.age ? ` (${pigeon.age.label})` : ''}`);
  }
  const padre = pigeon.father?.name || pigeon.fatherName || 'Desconocido';
  const madre = pigeon.mother?.name || pigeon.motherName || 'Desconocida';
  if (pigeon.father || pigeon.mother || pigeon.fatherName || pigeon.motherName) {
    lines.push(`👪 Padre: ${padre} · Madre: ${madre}`);
  }
  if (pigeon.status !== 'ACTIVE') {
    lines.push(`📉 Estado: ${getBajaTypeLabel(pigeon.bajaType)}`);
  }
  lines.push(
    `📊 ${offspring.length} descendiente${offspring.length !== 1 ? 's' : ''} · ` +
    `${lists.breedings.length} cruce${lists.breedings.length !== 1 ? 's' : ''} · ` +
    `${lists.treatments.length} tratamiento${lists.treatments.length !== 1 ? 's' : ''} · ` +
    `${lists.captures.length} captura${lists.captures.length !== 1 ? 's' : ''}`
  );
  if (pigeon.observations) {
    const obs = pigeon.observations.length > 180
      ? `${pigeon.observations.slice(0, 177)}…`
      : pigeon.observations;
    lines.push(`📝 ${obs}`);
  }
  // v4.4.0: enlace público (solo si el usuario lo activó)
  if (opts.publicUrl) {
    lines.push('');
    lines.push(`🔗 Ver la ficha siempre actualizada:`);
    lines.push(opts.publicUrl);
  }
  lines.push('');
  lines.push('— Generado con PalomaGest · gestiondepalomares.cu');
  return lines.join('\n');
}

/**
 * Base pública de los enlaces compartibles (fichas /p/ y perfiles /loft/):
 * en web es el propio origen; en la APK el WebView corre sobre el origen
 * INTERNO de Capacitor (https://localhost) — compartir ese origen rompería
 * el enlace para quien lo reciba (la página pública vive en el dominio
 * web), así que se prefiere NEXT_PUBLIC_APP_URL (horneada al build: el
 * pipeline APK la fija a gestiondepalomares.cu). v4.32.1: antes el
 * origin interno de la APK ganaba SIEMPRE en el cliente y los enlaces
 * compartidos desde la APK apuntaban a https://localhost.
 */
function publicAppBase(): string {
  const internalWebView =
    typeof window !== 'undefined' &&
    (window.location.origin === 'https://localhost' || window.location.origin === 'http://localhost');
  if (typeof window !== 'undefined' && !internalWebView) {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_APP_URL || 'https://gestiondepalomares.cu';
}

/** URL pública del token del ejemplar (para copiar, QR y mensajes). */
export function publicPigeonUrl(token: string): string {
  return `${publicAppBase().replace(/\/$/, '')}/p/${token}`;
}

/** URL pública del perfil del palomar (P6-1, tarjeta para presumir P6-6). */
export function publicLoftUrl(slug: string): string {
  return `${publicAppBase().replace(/\/$/, '')}/loft/${slug}`;
}

export function openWhatsAppShare(text: string) {
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

export function openTelegramShare(text: string) {
  window.open(
    `https://t.me/share/url?url=${encodeURIComponent('https://gestiondepalomares.cu')}&text=${encodeURIComponent(text)}`,
    '_blank',
    'noopener'
  );
}

export async function copyShareText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** ¿El navegador permite compartir ARCHIVOS (PDF) por el menú del sistema? */
export function canShareFiles(): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [new File([new Blob(['a'])], 'x.pdf', { type: 'application/pdf' })] })
    );
  } catch {
    return false;
  }
}

export async function sharePdfFile(blob: Blob, fileName: string): Promise<boolean> {
  const file = new File([blob], fileName, { type: 'application/pdf' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: fileName });
      return true;
    }
  } catch {
    // usuario canceló o el SO lo rechazó: caer al guardado
  }
  return false;
}

// ============================================
// Generación del PDF (jsPDF, import dinámico)
// ============================================

// Paleta (versión para impresión de la identidad synthwave de la app:
// magenta del rol por defecto oklch(0.65 0.29 350) y violeta secundario)
const INK = '#1E293B';          // texto principal (slate-800)
const INK_SOFT = '#475569';     // texto secundario (slate-600)
const INK_FAINT = '#94A3B8';    // texto terciario (slate-400)
const BRAND = '#C41E7A';        // magenta profundo (títulos/encabezados)
const BRAND_SOFT = '#FDF0F7';   // tinte de fila alterna
const BRAND_LINE = '#F0C7DD';   // bordes suaves
const VIOLET = '#6D28D9';       // acento secundario (secciones)
const PAGE_BG = '#FFFFFF';
const CARD_LINE = '#E2E8F0';

const A4_W = 210;
const A4_H = 297;
const MARGIN_X = 16;
const CONTENT_W = A4_W - MARGIN_X * 2;

function sanitizeFileName(pigeon: PigeonExportData): string {
  const base = (pigeon.ringNumber || pigeon.name || pigeon.id)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `Ficha_${base || 'paloma'}.pdf`;
}

function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const opts: Intl.DateTimeFormatOptions = {
    day: '2-digit', month: '2-digit', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  };
  return d.toLocaleDateString('es-ES', opts);
}

// Etiqueta de sexo SIN los glifos ♂/♀: las fuentes estándar de jsPDF
// (Helvetica WinAnsi) no los codifican y en el visor saldrían como
// caracteres corruptos. El texto de WhatsApp/Telegram sí los conserva.
function pdfSexLabel(sex: string): string {
  return getSexLabel(sex).replace(/^[♂♀?]\s*/, '').trim() || 'Sin definir';
}

/** Descarga la foto como dataURL para incrustarla (Cloudinary permite CORS). */
async function fetchPhotoDataUrl(
  photo: string | null
): Promise<{ data: string; format: 'JPEG' | 'PNG' } | null> {
  if (!photo) return null;
  try {
    const res = await fetch(optimizedImageUrl(photo, 400) ?? photo, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    const dataUrl: string = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return {
      data: dataUrl,
      format: blob.type.includes('png') ? 'PNG' : 'JPEG',
    };
  } catch {
    return null; // sin red o CORS: se dibuja el monograma
  }
}

/** QR del enlace público como dataURL PNG (import dinámico de qrcode). */
async function fetchQrDataUrl(url: string): Promise<string | null> {
  try {
    const QR = await import('qrcode');
    return await QR.toDataURL(url, {
      margin: 1,
      width: 240,
      errorCorrectionLevel: 'M',
      color: { dark: '#1E293B', light: '#FFFFFF' },
    });
  } catch {
    return null; // falló la generación: el PDF imprime solo el URL
  }
}

export async function generatePigeonPdf(
  pigeon: PigeonExportData,
  lists: ProfileExportLists,
  opts: { publicUrl?: string | null } = {}
): Promise<{ blob: Blob; bytes: Uint8Array; fileName: string }> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

  const photo = await fetchPhotoDataUrl(pigeon.photo);
  const role = conditionRoleGender(pigeon.role, pigeon.sex);
  const offspring = [...(pigeon.children ?? []), ...(pigeon.sons ?? [])];
  const isActive = pigeon.status === 'ACTIVE';
  const docRef = `PG-${pigeon.id.slice(-8).toUpperCase()}`;
  // v4.4.0: QR del enlace público (import dinámico, igual que jsPDF:
  // solo se paga el coste del bundle si el usuario activó el enlace)
  const qrDataUrl = opts.publicUrl ? await fetchQrDataUrl(opts.publicUrl) : null;

  // --- Estado de dibujo ---
  let y = 0;
  let page = 1;

  const setPageBg = () => {
    doc.setFillColor(PAGE_BG);
    doc.rect(0, 0, A4_W, A4_H, 'F');
  };

  const drawFooter = (pageNum: number) => {
    doc.setDrawColor(CARD_LINE);
    doc.setLineWidth(0.3);
    doc.line(MARGIN_X, A4_H - 14, A4_W - MARGIN_X, A4_H - 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(BRAND);
    doc.text('PalomaGest', MARGIN_X, A4_H - 9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(INK_FAINT);
    doc.text('gestiondepalomares.cu · Ficha de Ejemplar', MARGIN_X + 22, A4_H - 9);
    doc.text(`Página ${pageNum}`, A4_W - MARGIN_X, A4_H - 9, { align: 'right' });
  };

  const newPage = () => {
    drawFooter(page);
    doc.addPage();
    page += 1;
    setPageBg();
    y = 18;
  };

  // Garantiza hueco vertical; corta la página si no cabe
  const ensureSpace = (needed: number) => {
    if (y + needed > A4_H - 22) newPage();
  };

  type SectionColor = typeof BRAND | typeof VIOLET;
  let sectionIndex = 0;
  const drawSectionTitle = (title: string) => {
    ensureSpace(16);
    const color: SectionColor = sectionIndex % 2 === 0 ? BRAND : VIOLET;
    sectionIndex += 1;
    y += 5;
    // Barra de acento + título en mayúsculas espaciadas
    doc.setFillColor(color);
    doc.rect(MARGIN_X, y, 2.4, 6.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(INK);
    doc.text(title.toUpperCase(), MARGIN_X + 5.5, y + 4.6);
    doc.setDrawColor(CARD_LINE);
    doc.setLineWidth(0.3);
    doc.line(MARGIN_X, y + 8.4, A4_W - MARGIN_X, y + 8.4);
    y += 12;
  };

  /**
   * Tabla genérica con encabezado de marca, filas cebra y corte de página
   * automático (repite el encabezado en la página nueva).
   */
  const drawTable = (
    headers: string[],
    colWidths: number[], // suma = CONTENT_W
    rows: string[][],
    opts: { emptyText: string } = { emptyText: 'Sin registros' }
  ) => {
    const rowH = 7;
    const headerH = 6.5;
    const drawHeader = () => {
      doc.setFillColor(BRAND);
      doc.rect(MARGIN_X, y, CONTENT_W, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor('#FFFFFF');
      let cx = MARGIN_X + 2.5;
      headers.forEach((h, i) => {
        doc.text(h, cx, y + 4.4);
        cx += colWidths[i];
      });
      y += headerH;
    };
    if (rows.length === 0) {
      ensureSpace(headerH + rowH);
      drawHeader();
      doc.setFillColor(BRAND_SOFT);
      doc.rect(MARGIN_X, y, CONTENT_W, rowH, 'F');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(INK_SOFT);
      doc.text(opts.emptyText, MARGIN_X + 2.5, y + 4.6);
      y += rowH;
      return;
    }
    rows.forEach((row, idx) => {
      // altura real de la fila según el texto más alto de sus celdas
      const cellTexts = row.map((cell, i) =>
        doc.splitTextToSize(cell, colWidths[i] - 5) as string[]
      );
      const maxLines = Math.max(...cellTexts.map((t) => t.length), 1);
      const realRowH = Math.max(rowH, maxLines * 3.4 + 3.6);
      if (y + realRowH > A4_H - 22) {
        newPage();
        drawHeader();
      } else if (idx === 0) {
        drawHeader();
      }
      if (idx % 2 === 1) {
        doc.setFillColor(BRAND_SOFT);
        doc.rect(MARGIN_X, y, CONTENT_W, realRowH, 'F');
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(INK_SOFT);
      let cx = MARGIN_X + 2.5;
      cellTexts.forEach((textLines, i) => {
        textLines.forEach((line, li) => {
          doc.text(line, cx, y + 4.6 + li * 3.4);
        });
        cx += colWidths[i];
      });
      doc.setDrawColor(BRAND_LINE);
      doc.setLineWidth(0.15);
      doc.line(MARGIN_X, y + realRowH, A4_W - MARGIN_X, y + realRowH);
      y += realRowH;
    });
  };

  const drawChip = (
    x: number,
    label: string,
    opts: { bg: string; fg: string }
  ): number => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    const w = doc.getTextWidth(label) + 5;
    doc.setFillColor(opts.bg);
    doc.setTextColor(opts.fg);
    const chipH = 5.4;
    doc.roundedRect(x, y, w, chipH, 1.6, 1.6, 'F');
    doc.text(label, x + 2.5, y + 3.7);
    return x + w + 2.5;
  };

  // ============ PÁGINA 1: CABECERA ============
  setPageBg();

  // Banda superior con doble bloque (magenta + violeta) para dar identidad
  doc.setFillColor(BRAND);
  doc.rect(0, 0, A4_W * 0.78, 4.6, 'F');
  doc.setFillColor(VIOLET);
  doc.rect(A4_W * 0.78, 0, A4_W * 0.22, 4.6, 'F');

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(BRAND);
  doc.text('PalomaGest', MARGIN_X, y + 4);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(INK_FAINT);
  doc.text('FICHA DE EJEMPLAR · Documento oficial del palomar', MARGIN_X, y + 9.5);
  // Referencia + fecha de emisión (alineada a la derecha)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(INK_SOFT);
  doc.text(`Ref. ${docRef}`, A4_W - MARGIN_X, y + 1, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Emitido: ${fmtDate(new Date().toISOString(), true)}`, A4_W - MARGIN_X, y + 5.5, {
    align: 'right',
  });
  y += 15;

  // ============ IDENTIDAD: FOTO + NOMBRE + CHIPS ============
  const photoSize = 30;
  const photoX = MARGIN_X + 1;
  const textX = photoX + photoSize + 7;
  ensureSpace(photoSize + 14);
  // Marco de la foto con acento de marca
  doc.setFillColor('#FFFFFF');
  doc.setDrawColor(BRAND);
  doc.setLineWidth(0.6);
  doc.roundedRect(photoX - 1.2, y - 1.2, photoSize + 2.4, photoSize + 2.4, 3, 3, 'FD');
  if (photo) {
    try {
      doc.addImage(photo.data, photo.format, photoX, y, photoSize, photoSize);
    } catch {
      drawMonogram(photoX, y, photoSize);
    }
  } else {
    drawMonogram(photoX, y, photoSize);
  }

  // Nombre + anilla
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(INK);
  const nameLines = doc.splitTextToSize(pigeon.name, CONTENT_W - photoSize - 10) as string[];
  nameLines.slice(0, 2).forEach((line, i) => {
    doc.text(line, textX, y + 6 + i * 7);
  });
  let ny = y + 6 + Math.min(nameLines.length, 2) * 7;
  if (pigeon.ringNumber) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(INK_SOFT);
    doc.text(`Anilla ${pigeon.ringNumber}`, textX, ny + 1);
    ny += 5.5;
  }
  // Chips: rol · sexo · edad · estado
  y = Math.max(ny + 2, y + photoSize + 3);
  let chipX = textX;
  const chipRowY = y;
  const chip = (label: string, bg: string, fg: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    chipX = drawChip(chipX, label, { bg, fg });
    if (chipX > A4_W - MARGIN_X - 24) {
      chipX = textX;
      y += 7;
    }
  };
  chip(role.toUpperCase(), '#FDF0F7', BRAND);
  chip(pdfSexLabel(pigeon.sex).toUpperCase(), '#EDE9FE', VIOLET);
  if (pigeon.age) chip(pigeon.age.label.toUpperCase(), '#F1F5F9', INK_SOFT);
  chip(
    isActive ? 'ACTIVO' : `BAJA · ${getBajaTypeLabel(pigeon.bajaType).toUpperCase()}`,
    isActive ? '#ECFDF5' : '#FEF2F2',
    isActive ? '#047857' : '#B91C1C'
  );
  y = Math.max(y + 8, chipRowY + 8);

  // ============ DATOS GENERALES ============
  drawSectionTitle('Datos generales');
  const kv = (label: string, value: string) => ({ label, value });
  const generalRows: { label: string; value: string }[] = [
    kv('Nombre / Identificador', pigeon.name),
    kv('No. de Anilla', pigeon.ringNumber || 'Sin anilla'),
    kv('Raza', pigeon.breed || 'Cruza / Desconocida'),
    kv('Color de plumaje', pigeon.color || '—'),
    kv('Sexo', pdfSexLabel(pigeon.sex)),
    kv('Rol operativo', role),
    kv(
      'Nacimiento',
      pigeon.birthDate
        ? `${new Date(pigeon.birthDate).toLocaleDateString('es-ES', {
            day: 'numeric', month: 'long', year: 'numeric',
          })}${pigeon.age ? ` (${pigeon.age.label})` : ''}`
        : 'No registrada'
    ),
    kv('Registrada en el sistema', fmtDate(pigeon.createdAt)),
  ];
  if (!isActive) {
    generalRows.push(kv('Fecha de baja', fmtDate(pigeon.bajaDate)));
    if (pigeon.bajaReason) generalRows.push(kv('Motivo de baja', pigeon.bajaReason));
  }
  // Dos columnas de pares clave-valor con línea divisoria
  const half = Math.ceil(generalRows.length / 2);
  const colGap = 6;
  const colW = (CONTENT_W - colGap) / 2;
  const rowH = 8;
  ensureSpace(Math.ceil(generalRows.length / 2) * rowH + 4);
  generalRows.forEach((row, idx) => {
    const col = idx < half ? 0 : 1;
    const within = idx % half;
    const rx = MARGIN_X + col * (colW + colGap);
    const ry = y + within * rowH;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(INK_FAINT);
    doc.text(row.label.toUpperCase(), rx, ry + 3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(INK);
    const valLines = doc.splitTextToSize(row.value, colW - 2) as string[];
    valLines.slice(0, 2).forEach((line, i) => {
      doc.text(line, rx, ry + 7 + i * 3.6);
    });
    doc.setDrawColor(CARD_LINE);
    doc.setLineWidth(0.2);
    doc.line(rx, ry + rowH - 2, rx + colW, ry + rowH - 2);
  });
  y += Math.ceil(generalRows.length / 2) * rowH + 2;

  // ============ GENEALOGÍA ============
  const hasParents = Boolean(
    pigeon.father || pigeon.mother || pigeon.fatherName || pigeon.motherName
  );
  if (hasParents) {
    drawSectionTitle('Genealogía · ascendencia');
    ensureSpace(20);
    const cardW = (CONTENT_W - 6) / 2;
    drawParentCard(MARGIN_X, y, cardW, 'PADRE', pigeon.father?.name || pigeon.fatherName);
    drawParentCard(MARGIN_X + cardW + 6, y, cardW, 'MADRE', pigeon.mother?.name || pigeon.motherName);
    y += 17;
  }
  // v4.4.0: abuelos (tercera generación) — solo si la pantalla pasó el
  // pedigree. Tabla 2×2 con las cuatro ramas.
  const grandparents = pigeon.pedigree
    ? [
        ['Abuelo paterno', pigeon.pedigree.paternalGrandfather?.name],
        ['Abuela paterna', pigeon.pedigree.paternalGrandmother?.name],
        ['Abuelo materno', pigeon.pedigree.maternalGrandfather?.name],
        ['Abuela materna', pigeon.pedigree.maternalGrandmother?.name],
      ].filter(([, name]) => Boolean(name)) as [string, string][]
    : [];
  if (grandparents.length > 0) {
    ensureSpace(18);
    const gcW = (CONTENT_W - 6) / 2;
    const gcH = 11;
    grandparents.forEach(([label, name], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const gx = MARGIN_X + col * (gcW + 6);
      const gy = y + row * (gcH + 3);
      doc.setFillColor('#F8FAFC');
      doc.setDrawColor(CARD_LINE);
      doc.setLineWidth(0.3);
      doc.roundedRect(gx, gy, gcW, gcH, 2, 2, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.setTextColor(INK_FAINT);
      doc.text(label.toUpperCase(), gx + 4, gy + 4.4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.4);
      doc.setTextColor(INK);
      doc.text(name, gx + 4, gy + 8.8);
    });
    y += Math.ceil(grandparents.length / 2) * (gcH + 3) + 3;
  }
  // V5 Fase B (P1): bisabuelos (gen 4) y tatarabuelos (gen 5) —
  // el pedigrí de 5 generaciones del plan V5. Se imprimen como
  // líneas compactas múltiples (16 tarjetas no caben en A4): el
  // documento CERTIFICADO de raza estilo colombófilo lista los
  // ancestros profundos por texto. Solo si la pantalla los pasó.
  const greats = (pigeon.pedigree?.greatGrandparents ?? []).filter(Boolean) as { name: string }[];
  if (greats.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(INK_FAINT);
    doc.text('GEN 4 · BISABUELOS (8 POSICIONES)', MARGIN_X, y + 4);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(INK);
    // dos columnas de nombres, 4 por línea
    for (let i = 0; i < greats.length; i += 2) {
      doc.text(greats[i].name, MARGIN_X, y + 4);
      if (greats[i + 1]) doc.text(greats[i + 1].name, MARGIN_X + CONTENT_W / 2, y + 4);
      y += 5;
    }
    y += 2;
  }
  const greatGreats = (pigeon.pedigree?.greatGreatGrandparents ?? []).filter(Boolean) as { name: string }[];
  if (greatGreats.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(INK_FAINT);
    doc.text(`GEN 5 · TATARABUELOS (${greatGreats.length} REGISTRADOS)`, MARGIN_X, y + 4);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(INK);
    // cuatro columnas de nombres compactos
    const colW = CONTENT_W / 4;
    for (let i = 0; i < greatGreats.length; i += 4) {
      const row = greatGreats.slice(i, i + 4);
      row.forEach((g, c) => doc.text(g.name, MARGIN_X + c * colW, y + 4));
      y += 5;
    }
    y += 2;
  }
  // V5 Fase B (P1): sección «Genética» — el COI cuantificado del
  // ejemplar (criterio de salida de la Fase B: PDF con el dato).
  if (pigeon.coi && typeof pigeon.coi.coi === 'number') {
    ensureSpace(16);
    const coiPct = (pigeon.coi.coi * 100).toFixed(2);
    doc.setFillColor('#FDF2F8');
    doc.setDrawColor('#F9A8D4');
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN_X, y, CONTENT_W, 12, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor('#9D174D');
    doc.text('GENÉTICA · COI (5 GENERACIONES)', MARGIN_X + 4, y + 4.4);
    doc.setFontSize(9);
    doc.setTextColor(INK);
    doc.text(`${coiPct} %`, MARGIN_X + 4, y + 9.6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.6);
    doc.setTextColor(INK_FAINT);
    doc.text(
      'Consanguinidad sobre el pedigrí de 5 generaciones · < 6.25 % abierto · 6.25–12.5 % línea · > 12.5 % alto',
      MARGIN_X + 22,
      y + 9.6
    );
    y += 15;
  }
  if (offspring.length > 0) {
    drawSectionTitle('Genealogía · descendencia');
    drawTable(
      ['Nombre', 'Color', 'Sexo', 'Nacimiento'],
      [CONTENT_W * 0.34, CONTENT_W * 0.24, CONTENT_W * 0.16, CONTENT_W * 0.26],
      offspring.map((d) => [d.name, d.color || '—', pdfSexLabel(d.sex), fmtDate(d.birthDate)]),
      { emptyText: 'Sin descendencia registrada' }
    );
  }

  // ============ HISTORIAL DE CRÍA ============
  drawSectionTitle('Historial de cría');
  drawTable(
    ['Fecha', 'Pareja', 'Estado', 'Pichones'],
    [CONTENT_W * 0.16, CONTENT_W * 0.44, CONTENT_W * 0.22, CONTENT_W * 0.18],
    lists.breedings.map((b) => [
      fmtDate(b.createdAt),
      `${b.male?.name ?? '?'} × ${b.female?.name ?? '?'}`,
      b.state,
      String(b.chickCount ?? 0),
    ]),
    { emptyText: 'Sin cruces registrados' }
  );

  // ============ HISTORIAL MÉDICO ============
  drawSectionTitle('Historial médico · tratamientos');
  drawTable(
    ['Inicio', 'Enfermedad', 'Medicamento', 'Dosis', 'Duración'],
    [CONTENT_W * 0.14, CONTENT_W * 0.24, CONTENT_W * 0.28, CONTENT_W * 0.18, CONTENT_W * 0.16],
    lists.treatments.map((t) => [
      fmtDate(t.startDate),
      t.disease,
      t.medication,
      t.dosage,
      `${t.duration} día${Number(t.duration) !== 1 ? 's' : ''}`,
    ]),
    { emptyText: 'Sin tratamientos registrados' }
  );

  // ============ CAPTURAS ============
  drawSectionTitle('Historial de capturas');
  drawTable(
    ['Fecha', 'Capturada', 'Color', 'Anilla'],
    [CONTENT_W * 0.18, CONTENT_W * 0.34, CONTENT_W * 0.24, CONTENT_W * 0.24],
    lists.captures.map((c) => [
      fmtDate(c.captureDate),
      c.capturedName,
      c.capturedColor,
      c.ringNumber || '—',
    ]),
    { emptyText: 'Sin capturas registradas' }
  );

  // ============ OBSERVACIONES ============
  if (pigeon.observations) {
    drawSectionTitle('Observaciones');
    const obsLines = doc.splitTextToSize(pigeon.observations, CONTENT_W - 8) as string[];
    const boxH = obsLines.length * 4.2 + 8;
    ensureSpace(boxH + 2);
    doc.setFillColor('#F8FAFC');
    doc.setDrawColor(CARD_LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN_X, y, CONTENT_W, boxH, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(INK_SOFT);
    obsLines.forEach((line, i) => {
      doc.text(line, MARGIN_X + 4, y + 6 + i * 4.2);
    });
    y += boxH + 3;
  }

  // ============ RESUMEN NUMÉRICO ============
  drawSectionTitle('Resumen del ejemplar');
  const chicksTotal = lists.breedings.reduce((acc, b) => acc + (b.chickCount ?? 0), 0);
  const stats: [string, string][] = [
    ['Descendientes', String(offspring.length)],
    ['Cruces', String(lists.breedings.length)],
    ['Pichones producidos', String(chicksTotal)],
    ['Tratamientos', String(lists.treatments.length)],
    ['Capturas', String(lists.captures.length)],
  ];
  const statW = (CONTENT_W - 4 * 3) / 5;
  ensureSpace(18);
  stats.forEach(([label, value], i) => {
    const sx = MARGIN_X + i * (statW + 3);
    doc.setFillColor(BRAND_SOFT);
    doc.roundedRect(sx, y, statW, 15, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(BRAND);
    doc.text(value, sx + statW / 2, y + 6.5, { align: 'center' });
    doc.setFontSize(5.6);
    doc.setTextColor(INK_SOFT);
    doc.text(label.toUpperCase(), sx + statW / 2, y + 11, { align: 'center' });
  });
  y += 20;

  // ============ VERSIÓN DIGITAL (QR) — v4.4.0 ============
  if (opts.publicUrl) {
    const qrSize = 26;
    const boxH = qrSize + 10;
    ensureSpace(boxH + 4);
    doc.setFillColor('#F8FAFC');
    doc.setDrawColor(CARD_LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN_X, y, CONTENT_W, boxH, 2.5, 2.5, 'FD');
    const qrX = MARGIN_X + 5;
    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', qrX, y + 5, qrSize, qrSize);
    } else {
      // sin QR (fallo de generación): marco vacío con la marca
      doc.setDrawColor(BRAND_LINE);
      doc.roundedRect(qrX, y + 5, qrSize, qrSize, 1.5, 1.5, 'S');
    }
    const textX = qrX + qrSize + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(INK);
    doc.text('VERSIÓN DIGITAL', textX, y + 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(INK_SOFT);
    const qrHelp = doc.splitTextToSize(
      'Consulta la ficha siempre actualizada desde cualquier teléfono:',
      CONTENT_W - qrSize - 20
    ) as string[];
    qrHelp.forEach((line, i) => {
      doc.text(line, textX, y + 15 + i * 3.4);
    });
    doc.setTextColor(BRAND);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text(opts.publicUrl, textX, y + 15 + qrHelp.length * 3.4 + 2);
    y += boxH + 5;
  }

  // ============ NOTA DE CIERRE ============
  ensureSpace(12);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7);
  doc.setTextColor(INK_FAINT);
  const nota =
    'Documento generado localmente en el dispositivo del criador con los datos registrados en ' +
    'PalomaGest. Verifique la vigencia del estado del ejemplar en la aplicación antes de ' +
    'cualquier transacción o cruce.';
  const notaLines = doc.splitTextToSize(nota, CONTENT_W) as string[];
  notaLines.forEach((line, i) => {
    doc.text(line, MARGIN_X, y + 3 + i * 3.2);
  });

  drawFooter(page);

  // jsPDF 'blob' delega en el Blob del entorno (jsdom no implementa
  // arrayBuffer): devolvemos también los bytes crudos, portables
  const bytes = new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    bytes,
    fileName: sanitizeFileName(pigeon),
  };

  // ---- helpers internos que usan `doc` por clausura ----

  function drawMonogram(x: number, yy: number, size: number) {
    doc.setFillColor(BRAND_SOFT);
    doc.roundedRect(x, yy, size, size, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(BRAND);
    const initials = pigeon.name
      .split(/\s+/)
      .map((w) => w[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
    doc.text(initials || 'P', x + size / 2, yy + size / 2 + 2, { align: 'center' });
  }

  function drawParentCard(x: number, yy: number, w: number, label: string, name: string | null) {
    doc.setFillColor(label === 'PADRE' ? '#EFF6FF' : '#FDF2F8');
    doc.setDrawColor(label === 'PADRE' ? '#BFDBFE' : BRAND_LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, yy, w, 15, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(label === 'PADRE' ? '#1D4ED8' : BRAND);
    doc.text(label, x + 4, yy + 5);
    doc.setFontSize(8.8);
    doc.setTextColor(INK);
    const nameLine = (doc.splitTextToSize(name || 'Desconocido', w - 8) as string[])[0] ?? '';
    doc.text(nameLine, x + 4, yy + 11);
  }
}

/** Guarda el PDF en el dispositivo (descarga del navegador / PWA). */
export function downloadPigeonPdfBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
