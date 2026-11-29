# AGENTS.md — Directrices de Desarrollo del Repositorio PalomaGest

> **REGLA PERMANENTE DEL REPOSITORIO.** Este documento es vinculante para
> cualquier agente de IA o colaborador que trabaje aquí. Se consulta y se
> aplica en TODAS las interacciones, antes de escribir una sola línea.
> El propietario puede añadir o ajustar directrices; cada cambio se refleja
> aquí y rige desde ese momento.
>
> Especificación técnica del producto (la "biblia"):
> [`docs/AGENTS-palomagest.md`](docs/AGENTS-palomagest.md) — sus reglas de
> negocio (§7–§9) y de desarrollo (§19–§20) siguen vigentes y son
> complementarias a estas directrices.

---

## D1 — Comunicación siempre en español

Toda la comunicación con el propietario se hace en **español**, siempre,
sin excepciones. Esto incluye explicaciones, informes, preguntas y este
mismo documento.

## D2 — Código comentado en español y de forma explícita

Los comentarios del código son **siempre en español y explícitos**: deben
explicar el *porqué* de la decisión (contexto, riesgo mitigado, referencia
al hallazgo o plan), no repetir el *qué*. Identificadores en inglés.
(Es la regla §19.1 de la biblia, mantenida.)

## D3 — Versionado en cada interacción con cambios de código

Cada interacción que introduzca **cambios en el código de la app** sube la
versión en **todas las plataformas** (los 5 puntos, siempre sincronizados):

| # | Archivo | Qué se actualiza |
|---|---|---|
| 1 | `src/lib/version.ts` | `APP_VERSION` + entrada del array `CHANGELOG` (fuente de verdad, la ve la app) |
| 2 | `package.json` | `"version"` |
| 3 | `android/app/build.gradle` | `versionName` + `versionCode` (regla: `major·10000 + minor·100 + patch`) |
| 4 | Repo `PalomaGest-APK` | `VERSION` (dispara el pipeline) + entrada en `CHANGELOG-APK.md` |
| 5 | `CHANGELOG.md` (raíz) | Entrada de la versión con los cambios |

- Esquema SemVer: funcionalidad nueva → **MINOR**; corrección → **PATCH**;
  cambio incompatible de contrato → **MAJOR** (consensuar antes).
- Los cambios **solo de documentación** no suben versión ni generan APK;
  sí se reflejan en el `CHANGELOG.md` de la versión en curso.
- El pipeline de la APK **valida la sincronía** (versión del repo principal
  vs `VERSION` vs `versionCode`) y falla si no coinciden.

## D4 — Documentación actualizada y centralizada

- En cada interacción con cambios se actualiza la documentación afectada:
  `README.md`, `CHANGELOG.md`, docs del módulo, `.env.example` si aplica.
- La documentación vive **en un solo lugar: `docs/`**. Todo documento que
  pueda moverse de la raíz se mueve a `docs/`. En la raíz solo permanecen,
  por convención de plataforma, los que no se pueden mover:
  `README.md`, `CHANGELOG.md`, `AGENTS.md` (este archivo) y `.env.example`.
- Los enlaces se actualizan al mover archivos; los docs históricos
  (`docs/ESTADO-DESARROLLO.md`, auditorías, planes cerrados) son registros
  inmutables y no se reescriben.

## D5 — Flujo git por bloque de trabajo

Cada bloque de trabajo sigue el flujo completo, sin atajos:

```
rama feature → commit → push → PR a main → CI completo en verde
→ merge (squash) → verificación del deploy en Vercel → smoke de producción
```

- **Identidad git (CRÍTICO)**: `Reidel Alcantara <reidelalcantarac@gmail.com>`.
  Verificarla antes de cada commit/push — Vercel (plan Hobby) bloquea los
  deploys con firma automatizada (`z@container`). Ver biblia §19.21.
- **Commits**: Conventional Commits con alcance y descripción en español
  (`feat(auth): …`, `fix(sync): …`, `docs: …`, `chore(release): …`).
- **Coautoría**: cuando el código lo escribe un agente de IA, el commit
  lleva el trailer `Co-authored-by: GLM 5.3 <glm-5.3@z.ai>`.
- Las ramas de PRs fusionadas se conservan en el remoto (convención del
  repo; no se borran).

## D6 — Seguimiento del CI hasta verde

Tras cada push se sigue el CI de GitHub Actions
(`.github/workflows/ci.yml`: auditoría de dependencias + typecheck + tests
+ lint + build + e2e-flows) **hasta que termine verde**. Si falla, se
corrige y se vuelve a empujar. No se mergea con CI rojo.

## D7 — Seguimiento del deploy en Vercel

Tras cada merge a `main` se verifica el deploy de producción en Vercel
(proyecto `gestion-de-palomares-web-telegram-escritorio`, dominio
`gestiondepalomares.cu`): estado **READY** + smoke mínimo sobre producción
(`/api/version` y los endpoints tocados por el cambio).

## D8 — Compilación de la APK en cada interacción con cambios de código

La APK se compila **en cada interacción que sube versión**, correspondiente
al versionado del avance. El proceso **está automatizado por CI**: el
pipeline `release-apk.yml` del repo público
[PalomaGest-APK](https://github.com/ReidelAlcantara/PalomaGest-APK) se
dispara al subir el archivo `VERSION`, clona el repo principal en `main`,
valida la sincronía de versión, compila el bundle web, firma con la
keystore v2 (desde Secrets), verifica huella/digest y publica la release
con el asset `PalomaGest-v{X}.apk`. Tras dispararlo se sigue el pipeline
hasta la release publicada y se verifica su SHA-256. La app instalada
detecta la actualización vía `/api/release` con verificación de digest.

## D9 — Tokens facilitados por el propietario

- El propietario proporciona **tokens válidos** en cada interacción
  (GitHub, Vercel, Neon) para facilitar el trabajo.
- Los tokens **nunca se imprimen, copian a la salida ni se exponen**; se
  usan solo para las operaciones requeridas (clone/push/PR, API de Vercel,
  ensayos contra Neon).
- Al cierre de TODO el trabajo de fases se **rotan** los tres tokens
  (GitHub, Vercel, Neon) — compromiso pendiente con la seguridad del repo.

---

## Orden operativo de una interacción (resumen secuencial)

1. Verificar estado real antes de operar: `git log`, rama/PR/CI, deploy de
   Vercel, variables de entorno (el sandbox se recicla: re-clonar si hace
   falta y fijar la identidad git de D5).
2. Leer este archivo + la biblia (`docs/AGENTS-palomagest.md`) y el plan
   vigente en `docs/`.
3. Implementar el bloque (D2: comentarios en español y explícitos).
4. Tests: unitarios + e2e afectados, suite completa en verde local.
5. Versionado según D3 + documentación según D4.
6. Flujo git completo de D5, CI de D6, deploy de D7, APK de D8.
7. Informar al propietario en español: qué se hizo, evidencias (PR, CI,
   deploy, release) y qué viene después.

## Historial de revisiones de estas directrices

- **2026-11-29** — Versión inicial fijada por el propietario: comunicación
  en español, versionado por interacción, documentación centralizada, flujo
  git/CI/Vercel, APK automatizada por pipeline, tokens y coautoría.
