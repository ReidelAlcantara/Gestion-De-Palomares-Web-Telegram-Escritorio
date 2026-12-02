# Fase 4 — Pasos manuales del propietario

Fecha de creación: 2026-12-02 · Estado del código: **en ejecución** (B2 desplegado, v4.22.0)

La Fase 4 (endurecimiento, observabilidad y producto, informe §7 ítems 1–9) automatiza
todo lo verificable en CI y lo documenta con evidencia. Lo siguiente **solo puedes
hacerlo tú** — cada bloque añade aquí sus pasos manuales al cerrar (B5 añadirá el pentest
autorizado; B6 la rotación de credenciales).

---

## 1. Revisión veterinaria del catálogo médico (ítem 4, plan §B2)

**Por qué:** el catálogo de `GET /api/treatments/medical-knowledge` (enfermedades,
medicamentos, categorías, frecuencias) es contenido **orientativo** de colombicultura
común: la app lo sirve con `disclaimer` por contrato (v4.22.0), pero **ningún sustituto
de validación profesional** — el informe pide formalizar una revisión veterinaria del
contenido, con firma y fecha. Hasta firmarla, el catálogo sigue siendo "best-effort
de criadores".

### Qué revisar (fuente única de contenido)

Todo vive en **un solo archivo**: `src/app/api/treatments/medical-knowledge/route.ts`
(constantes `DISEASES`, `MEDICATIONS`, `CATEGORIES`, `FREQUENCIES`). La revisión cubre:

1. **`DISEASES` (9 entradas)** — para cada enfermedad:
   - `name`: ¿nombre correcto y reconocido en colombicultura?
   - `cause`: ¿agente etiológico correcto?
   - `symptoms`: ¿cuadros clínicos descritos con precisión (sin inducir
     autodiagnóstico peligroso)?
   - `treatment`: ¿principios activos de uso común correctos para palomas?
     (p. ej. Tricomoniasis→Metronidazol, Coccidiosis→Toltrazuril/Sulfonamidas,
     Ornitosis→Doxiciclina/Enrofloxacino…)
2. **`MEDICATIONS` (14 nombres)** — nombres comerciales/genéricos correctos, sin
   medicamentos obsoletos o de uso restringido que no deban sugerirse a criadores.
3. **`CATEGORIES` (6)** — descripciones correctas por categoría farmacológica.
4. **`FREQUENCIES` (6)** — pautas razonables como opciones de frecuencia.
5. **Disclaimers**: confirmar que el aviso (`src/lib/medical-disclaimer.ts`) expresa
   el alcance correcto: orientativo, sin diagnóstico ni prescripción.

> Las **dosis** no viven en el catálogo (el usuario las introduce en cada tratamiento)
> — si la revisión lo estima necesario, elevarlo como hallazgo: p. ej. acotar rangos
   orientativos por medicamento o marcar la dosis como "solo con prescripción".

### Cómo documentar la revisión

| Resultado por entrada | Acción |
|---|---|
| Correcta | Marcar en el checklist de abajo |
| Corrección de texto | Editar la entrada en `route.ts` (PR con `fix(treatments)`, referencia a esta sección) |
| Entrada peligrosa/obsoleta | Eliminarla en un PR y dejar el motivo aquí |

### Firma de la revisión

- [ ] `DISEASES` — 9/9 entradas revisadas
- [ ] `MEDICATIONS` — 14/14 revisados
- [ ] `CATEGORIES` — 6/6 revisadas
- [ ] `FREQUENCIES` — 6/6 revisadas
- [ ] Disclaimer confirmado por el revisor
- [ ] Hallazgos (si hubo): ______________________
- [ ] **Revisado por (nombre/credencial del profesional):** ______________________
- [ ] **Fecha de la revisión:** ______________________

> Con la firma, esta sección queda como registro inmutable (D4) y el criterio de
> salida 8 de la fase ("revisión veterinaria formalizada") queda cerrado.

---

## 2. Pentest autorizado (ítem 9, plan §B5)

> El informe §7 (ítem 9) pide pentest CON CUENTAS DE PRUEBA sobre la app: trabajo humano
> autorizado por el dueño. La suite DAST automatizada (B5) ya cubre el barrido estructurado
> contra producción (`tests/e2e/dast.spec.ts`, 18 verificaciones diarias); ESTA sección es
> el checklist del paso manual: qué contratar/ejecutar, alcance mínimo, reglas de
> compromiso y cómo canalizar los hallazgos.

### Qué ya está cubierto por la automatización (no duplicar en el pentest)

- Rutas sensibles no expuestas + 404 sin contenido (D1) · sin endpoint genérico /api (D2)
- Matriz de métodos sin eco de cuerpo (TRACE incluido) (D3) · cookies con flags (D4)
- Ráfaga de rate-limit sin degenerar el servicio (D5) · headers+CSP en rutas públicas (D6)
- 401 en colección privada sin sesión (smoke diario, 12 rutas + 3 POST)

### Alcance mínimo recomendado (lo que la automatización NO puede ver)

1. **Autenticación y sesión:** login Telegram (initData firmada válida), login Google
   (credential real), rotación de refresh, canje de link-code, revocación — con cuentas de
   PRUEBA creadas para el pentest (nunca la cuenta del dueño).
2. **Aislamiento entre usuarios (IDOR/BOLA):** con dos cuentas de prueba, verificar que
   TODO recurso (paloma, captura, tratamiento, transacción, reproducción, licencia)
   responde 404/403 cuando pertenece a la OTRA cuenta — incluye IDs secuenciales y rutas
   anidadas (`/api/pigeons/[id]/captures`, etc.).
3. **Flujo de pagos QvaPay (webhooks):** replay con firma válida, factura ajena (el
   anti-fraude `remoteId !== userId`), idempotencia por `transaction_uuid`.
4. **Elevación de rol:** la ruta `/api/admin/*` con usuario NO admin → 403/401.
5. **Sincronización offline (Dexie):** replay de `sync/push` con conflictos forjados,
   techo de tamaño de payload, campos de servidor (`userId`, timestamps) ignorados
   de verdad al conflactar.

### Reglas de compromiso

- Solo contra `https://gestiondepalomares.cu` con autorización explícita escrita del
  dueño (este checklist la documenta) y cuentas de prueba — NUNCA datos de usuarios reales.
- Sin DoS/flood masivo (el rate-limit ya está verificado por D5; ráfagas cortas bastan).
- Sin modificación destructiva de datos de las cuentas de prueba (crear y limpiar).
- Ventana preferida: horas de bajo uso (02:00-06:00 Cuba), coordinar por si hay deploy.

### Cómo documentar y canalizar los hallazgos

- Cada hallazgo → issue en el repo con severidad, repro, evidencia — y entrada en
  `docs/auditoria-*` de la fase que corresponda (canal de la auditoría vigente).
- Hallazgo crítico → hotfix inmediato (flujo D5 normal) + re-ejecutar la suite DAST.
- Cierre del pentest → firmar abajo (registro inmutable, D4).

### Firma del pentest

- [ ] Alcance ejecutado: ______________________
- [ ] Hallazgos (número y severidades): ______________________
- [ ] **Ejecutado por (empresa/profesional):** ______________________
- [ ] **Fecha de cierre:** ______________________

## 3. Rotación de credenciales (Vercel/GitHub/Neon, plan §B6 — compromiso §D9 al cierre de fases 3-4)

> El checklist detallado paso a paso (orden, dónde actualizar y verificación post-rotación)
> vive en `docs/SEGUIMIENTO-2026-12-02-FASE4-ENDURECIMIENTO.md` §"Rotación de credenciales".
> Resumen operativo:

- [ ] **GitHub PAT:** Developer settings → PAT → generar nuevo → verificar push/PR → revocar viejo.
- [ ] **Vercel:** Settings → Tokens → crear (scope del proyecto) → verificar deploy READY → revocar viejo.
- [ ] **Neon:** Console → API keys → regenerar → verificar backup semanal + connection string intacta.
- [ ] **Post-rotación:** CI verde en un PR + deploy READY + backup Neon completando + gitleaks verde.
- [ ] **Fecha de rotación completada:** ______________________

> Nota: ningún secret de CI depende del PAT/Vercel/Neon token del dueño (los workflows usan
> el `GITHUB_TOKEN` efímero; Neon backup usa `NEON_DATABASE_URL`). Los tokens rotados son los
> del flujo de desarrollo facilitados al agente (§D9).
