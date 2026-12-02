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

## 2. Pentest autorizado (ítem 9, plan §B5) — pendiente de redactar al cerrar B5

## 3. Rotación de credenciales (Vercel/GitHub/Neon, plan §B6) — pendiente de redactar al cerrar B6

> Borrador vigente mientras tanto: sección "2. Rotación de credenciales" de
> `docs/fase3-pasos-manuales.md` (Vercel: Settings → Tokens → nuevo → actualizar secrets →
> revocar viejo · GitHub: Developer settings → PAT → rotar · Neon: Console → API keys →
> regenerar · tras rotar: verificar CI verde + deploy sano).
