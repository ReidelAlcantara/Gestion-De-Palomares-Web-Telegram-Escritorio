// ============================================
// TESTS: src/lib/gpx-core.ts — núcleo de telemetría (V5 Fase H, P7-2)
// ============================================
// Contrato (criterio de salida de la fase «GPX verificado»):
//   1. GPX 1.1: trkpt/rtept con lat/lon (orden de atributos libre),
//      ele y time ISO; múltiples segmentos concatenados en orden.
//   2. KML: bloques <coordinates> con «lng,lat[,ele]» (¡el estándar
//      invierte el orden!) y entidades XML decodificadas.
//   3. Haversine con distancia conocida (ecuador, 1° de lat).
//   4. Resumen: distancia, duración SOLO con horas (KML → null),
//      desnivel positivo acumulado.
//   5. ROUNDTRIP: parse(serialize(parse(x))) conserva puntos y
//      resumen — el archivo guardado es el viaje que entró.
//   6. Topes y errores explícitos (0 puntos, <2 puntos, >TRACK_MAX_POINTS).
// ============================================
import { describe, it, expect } from 'vitest';
import {
  TrackParseError,
  haversineM,
  parseGpx,
  parseKml,
  parseTrack,
  serializeGpx,
  summarizeTrack,
  trackDistanceM,
  formatDistance,
  formatDuration,
  TRACK_MAX_POINTS,
  escapeXml,
  type TrackPoint,
} from '@/lib/gpx-core';

/** GPX de ejemplo con 2 segmentos, ele y time. */
const GPX_TWO_SEGMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RelojTest" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Suelta Bejucal</name>
    <trkseg>
      <trkpt lon="-82.100000" lat="22.600000"><ele>90.0</ele><time>2026-12-20T10:00:00Z</time></trkpt>
      <trkpt lat="22.610000" lon="-82.110000"><ele>95.0</ele><time>2026-12-20T10:20:00Z</time></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="22.620000" lon="-82.120000"><ele>93.0</ele><time>2026-12-20T10:40:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;

describe('gpx-core — parser GPX 1.1', () => {
  it('extrae todos los puntos de todos los segmentos en orden', () => {
    const pts = parseGpx(GPX_TWO_SEGMENTS);
    expect(pts).toHaveLength(3);
    expect(pts[0]).toMatchObject({ lat: 22.6, lng: -82.1, ele: 90 });
    expect(pts[2]).toMatchObject({ lat: 22.62, lng: -82.12 });
  });

  it('lee ele y time ISO; puntos sin ele quedan null', () => {
    const pts = parseGpx(
      `<gpx><trk><trkseg>
        <trkpt lat="10" lon="10"><ele>5.5</ele><time>2026-12-20T10:00:00Z</time></trkpt>
        <trkpt lat="10.1" lon="10.1"/>
      </trkseg></trk></gpx>`
    );
    expect(pts[0].ele).toBeCloseTo(5.5);
    expect(pts[0].time?.toISOString()).toContain('2026-12-20');
    expect(pts[1].ele).toBeNull();
    expect(pts[1].time).toBeNull();
  });

  it('soporta rtep (rutas sin track)', () => {
    const pts = parseGpx(`<gpx><rte><rtept lat="1" lon="2"/></rte></gpx>`);
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ lat: 1, lng: 2 });
  });

  it('descarta puntos con coordenadas fuera de rango sin romper el resto', () => {
    const pts = parseGpx(
      `<gpx><trk><trkseg>
        <trkpt lat="95" lon="10"/>
        <trkpt lat="10" lon="10"/>
      </trkseg></trk></gpx>`
    );
    expect(pts).toHaveLength(1);
  });
});

describe('gpx-core — parser KML', () => {
  it('lee bloques coordinates con el orden lng,lat,ele del estándar', () => {
    const pts = parseKml(
      `<kml><Document><Placemark><LineString>
        <coordinates>-82.1,22.6,90 -82.11,22.61,95 -82.12,22.62,93</coordinates>
      </LineString></Placemark></Document></kml>`
    );
    expect(pts).toHaveLength(3);
    expect(pts[0]).toMatchObject({ lat: 22.6, lng: -82.1, ele: 90 });
  });

  it('sin ele: tercer token ausente → ele null (nunca inventa)', () => {
    const pts = parseKml(`<kml><coordinates>10,20 11,21</coordinates></kml>`);
    expect(pts[0].ele).toBeNull();
  });

  it('KML sin horas: time null (duración null honesta)', () => {
    const pts = parseKml(`<kml><coordinates>10,20 11,21</coordinates></kml>`);
    expect(pts.every((p) => p.time === null)).toBe(true);
  });

  it('decodifica entidades XML básicas del texto de coordenadas', () => {
    // raro pero válido: entidades numéricas dentro del bloque
    const pts = parseKml(`<kml><coordinates>&#45;82.1,22.6</coordinates></kml>`);
    expect(pts[0].lng).toBeCloseTo(-82.1);
  });

  it('concatena varios bloques coordinates en orden de aparición', () => {
    const pts = parseKml(
      `<kml><Placemark><LineString><coordinates>10,10</coordinates></LineString></Placemark>
      <Placemark><LineString><coordinates>20,20</coordinates></LineString></Placemark></kml>`
    );
    expect(pts).toHaveLength(2);
    expect(pts[1].lat).toBeCloseTo(20);
  });

  it('KML hostil con muchas aperturas sin cierre: termina en tiempo lineal (regresión ReDoS)', () => {
    // Regresión del hallazgo js/polynomial-redos del CodeQL del primer
    // CI completo (run 50687243498): la versión con regex lazy
    // /<coordinates>([\s\S]*?)<\/coordinates>/ re-escaneaba desde cada
    // apertura sin cierre — cuadrático. El escaneo indexOf debe masticar
    // 20.000 aperturas huérfanas en milisegundos, sin colgar la petición.
    const hostile = '<coordinates>'.repeat(20_000);
    const t0 = Date.now();
    const pts = parseKml(hostile);
    const elapsed = Date.now() - t0;
    expect(pts).toHaveLength(0); // sin cierres no hay bloques válidos
    expect(elapsed).toBeLessThan(2_000); // guardia de latencia generosa
  });

  it('bloques tras una apertura huérfana: los válidos posteriores se leen igual', () => {
    // La apertura sin cierre NO consume el resto del archivo: el cursor
    // salta al primer cierre que le sigue y el bloque siguiente (el
    // válido) se parsea normal — misma semántica que la regex original.
    const pts = parseKml('<coordinates>10,10 <coordinates>20,20</coordinates> <coordinates>30,30</coordinates>');
    // bloque 1: «10,10 <coordinates>20,20» (hasta el primer cierre):
    // «10,10» es punto válido; «<coordinates>20,20» no (lng no numérico).
    // bloque 2: «30,30» → punto válido. Total 2, igual que la regex.
    expect(pts).toHaveLength(2);
    expect(pts[0]).toMatchObject({ lat: 10, lng: 10 });
    expect(pts[1]).toMatchObject({ lat: 30, lng: 30 });
  });
});

describe('gpx-core — haversine y resumen', () => {
  it('1° de latitud en el ecuador ≈ 110,6 km', () => {
    const d = haversineM(0, 0, 1, 0);
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(111_300);
  });

  it('distancia simétrica y cero consigo mismo', () => {
    expect(haversineM(22.6, -82.1, 22.61, -82.11)).toBe(
      haversineM(22.61, -82.11, 22.6, -82.1)
    );
    expect(haversineM(5, 5, 5, 5)).toBe(0);
  });

  it('resumen con horas: duración y fechas exactas', () => {
    const pts = parseGpx(GPX_TWO_SEGMENTS);
    const s = summarizeTrack(pts);
    expect(s.pointCount).toBe(3);
    expect(s.durationSec).toBe(40 * 60);
    expect(s.startedAt?.toISOString()).toContain('2026-12-20T10:00:00');
    expect(s.endedAt?.toISOString()).toContain('2026-12-20T10:40:00');
    // desnivel: +5 y luego -2 → ganancia positiva acumulada 5
    expect(s.elevationGainM).toBeCloseTo(5);
  });

  it('resumen sin horas: duración/fechas null (KML jamás inventa)', () => {
    const pts = parseKml(`<kml><coordinates>10,10 11,11 12,12</coordinates></kml>`);
    const s = summarizeTrack(pts);
    expect(s.durationSec).toBeNull();
    expect(s.startedAt).toBeNull();
    expect(s.distanceM).toBeGreaterThan(0);
  });

  it('trackDistanceM suma los segmentos consecutivos', () => {
    const pts = parseGpx(GPX_TWO_SEGMENTS);
    const total = trackDistanceM(pts);
    const d01 = haversineM(22.6, -82.1, 22.61, -82.11);
    const d12 = haversineM(22.61, -82.11, 22.62, -82.12);
    expect(total).toBeCloseTo(d01 + d12, 6);
  });
});

describe('gpx-core — serialización y roundtrip («GPX verificado»)', () => {
  it('serializeGpx emite XML válido con nombre escapado', () => {
    const pts = parseGpx(GPX_TWO_SEGMENTS);
    const xml = serializeGpx(pts, 'Suelta & «Bejucal» <2026>');
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('xmlns="http://www.topografix.com/GPX/1/1"');
    expect(xml).toContain('<name>Suelta &amp; «Bejucal» &lt;2026&gt;</name>');
    expect(xml).not.toContain('<2026>');
  });

  it('ROUNDTRIP: parse(serialize(parse(x))) conserva puntos y resumen', () => {
    const original = parseGpx(GPX_TWO_SEGMENTS);
    const xml = serializeGpx(original, 'roundtrip');
    const reParsed = parseGpx(xml);
    expect(reParsed).toHaveLength(original.length);
    for (let i = 0; i < original.length; i++) {
      expect(reParsed[i].lat).toBeCloseTo(original[i].lat, 10);
      expect(reParsed[i].lng).toBeCloseTo(original[i].lng, 10);
      expect(reParsed[i].ele ?? 0).toBeCloseTo(original[i].ele ?? 0, 1);
      // time se re-emite en ISO UTC: mismo instante
      expect(reParsed[i].time?.getTime()).toBe(original[i].time?.getTime());
    }
    const s1 = summarizeTrack(original);
    const s2 = summarizeTrack(reParsed);
    expect(s2.pointCount).toBe(s1.pointCount);
    expect(s2.distanceM).toBeCloseTo(s1.distanceM, 3);
    expect(s2.durationSec).toBe(s1.durationSec);
    expect(s2.elevationGainM).toBeCloseTo(s1.elevationGainM ?? 0, 1);
  });

  it('escapeXml cubre las cinco entidades', () => {
    expect(escapeXml('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&apos;');
  });
});

describe('gpx-core — topes y errores explícitos', () => {
  it('archivo sin puntos → TrackParseError con mensaje en español', () => {
    expect(() => parseTrack('<gpx></gpx>', 'gpx')).toThrow(TrackParseError);
    expect(() => parseTrack('<kml><Document/></kml>', 'kml')).toThrow(/coordenadas|coordinates/i);
  });

  it('un solo punto válido → rechazo (pista necesita ≥2)', () => {
    expect(() => parseTrack('<gpx><trkseg><trkpt lat="1" lon="1"/></trkseg></gpx>', 'gpx')).toThrow(
      /al menos 2 puntos/
    );
  });

  it('tope de puntos: una pista gigante se rechaza con el tope exacto', () => {
    const pt = '<trkpt lat="1" lon="1"/>';
    const huge = `<gpx><trkseg>${pt.repeat(TRACK_MAX_POINTS + 5)}</trkseg></gpx>`;
    expect(() => parseTrack(huge, 'gpx')).toThrow(/tope/);
  });
});

describe('gpx-core — formateo de presentación', () => {
  it('formatDistance usa km con coma decimal y m por debajo', () => {
    expect(formatDistance(null)).toBe('—');
    expect(formatDistance(850)).toBe('850 m');
    expect(formatDistance(12_345)).toBe('12,35 km');
  });

  it('formatDuration: horas+min, minutos y null honesto', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(45 * 60)).toBe('45 min');
    expect(formatDuration(3 * 3600 + 5 * 60)).toBe('3 h 05 min');
  });
});
