# API v1 de PalomaGest — guía de integración

> **Versión 1 (5.0.0).** API de solo lectura para los datos de TU cuenta,
> autenticada con tokens personales. Superficie pequeña y honesta: lo que
> está aquí está probado por contrato; lo que no está aquí no existe.
> Plan: **Pro** (creación y uso de tokens). Hospedaje:
> `https://gestiondepalomares.cu/api/v1/...`

## 1. Obtener un token

1. En la app: **Configuración → Sistema → «API e integraciones» → Nuevo token**.
2. Dale un nombre reconocible (p. ej. «Script del club»).
3. El token (`pgk_` + 40 hex) se muestra **UNA SOLA VEZ**: cópialo en el acto.
   - La base de datos guarda solo su **SHA-256**: si lo pierdes, revoca y crea otro.
   - Máximo **5 tokens activos**; revocar libera el cupo.
4. La revocación es **inmediata**: cada petición exige que el token siga activo.

## 2. Autenticación

Cabecera HTTP estándar (RFC 6750):

```
Authorization: Bearer pgk_<tu_token>
```

Reglas del extractor: esquema `Bearer` exacto (mayúsculas indiferentes), un
solo espacio, sin comillas. Cualquier desviación responde `401`.

## 3. Contrato de respuestas

| Situación | HTTP | `code` | Notas |
|---|---|---|---|
| Token ausente/inválido/revocado | 401 | `INVALID_TOKEN` | Mismo mensaje para los tres casos (no filtramos cuál fue) |
| Dueño sin plan Pro | 402 | `PRO_PLAN_REQUIRED` | Distinto del genérico `PRO_FEATURE_REQUIRED` para que un script lo distinga sin parsear español |
| Cuota de ritmo excedida | 429 | `RATE_LIMITED` | Cabecera `Retry-After` en segundos |
| OK | 200 | — | Sobre `{ "data": [...], "meta": {...} }` |

**Cuota de ritmo: 120 peticiones por ventana de 10 minutos POR TOKEN**
(persistida — exacta entre instancias del servidor; la cuota es del token, no
del usuario: dos tokens no comparten presupuesto).

## 4. Endpoints

### GET /api/v1/pigeons

Palomas del dueño del token.

Query: `status` (`ACTIVE` por defecto | `INACTIVE`), `limit` (1–200, default
50), `offset` (≥ 0).

```bash
curl -H "Authorization: Bearer pgk_..." \
  "https://gestiondepalomares.cu/api/v1/pigeons?limit=100"
```

Respuesta (campos por fila): `id, name, ringNumber, chipCode, sex, role,
status, color, breed, birthDate, lineageName, eyeColor, featherPattern, coi,
createdAt, updatedAt`. `meta` trae `total, limit, offset, status`.

### GET /api/v1/pigeons/{id}

Ficha del ejemplar: los campos del listado + `observations` y genealogía
(`mother`, `father` como `{id, name}`). `404 NOT_FOUND` si la paloma no es
del dueño del token.

### GET /api/v1/captures

Capturas del dueño del token en orden cronológico inverso.

Query: `limit`, `offset`.

Campos por fila: `id, capturer {id, name}, capturedName, ringNumber,
capturedColor, capturedSex, capturedBreed, captureDate (YYYY-MM-DD),
captureTime, weatherConditions, windDirection, windSpeedKmh, temperatureC,
roundId, observations, createdAt`.

## 5. Qué NO hay (y por qué)

- **Escrituras**: la v1 es de solo lectura. Los datos del palomar entran por
  la app (auditoría de reglas de negocio incluida); una superficie pública de
  escritura exige otro diseño de auditoría.
- **PII**: los tokens no registran a qué endpoints entraron ni con qué
  parámetros (misma política del copiloto — docs/COPILOTO-PRIVACIDAD.md).
- **Otra entidad**: si necesitas otra colección (p. ej. temporadas), pídela;
  no se scrapea la API interna con un token v1.

## 6. Ejemplo de script mínimo

```js
const TOKEN = process.env.PALOMAGEST_TOKEN;
const BASE = 'https://gestiondepalomares.cu/api/v1';

const res = await fetch(`${BASE}/pigeons?limit=200`, {
  headers: { Authorization: `Bearer ${TOKEN}` },
});
if (!res.ok) throw new Error(`API v1: ${res.status} ${res.statusText}`);
const { data, meta } = await res.json();
console.log(`${meta.total} palomas; primera: ${data[0]?.name}`);
```

> La velocidad m/min de las capturas (cuando tienen jornada) vive en el CSV
> (Configuración → Sistema → «Exportar a hoja de cálculo») calculada por el
> mismo motor del ranking.
