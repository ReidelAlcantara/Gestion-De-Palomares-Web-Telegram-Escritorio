# F7 — Checklist en persona: simulador QvaPay + móvil real (Android)

> Parte de la **Fase 7 (pruebas integrales)** que SOLO puede validar el
> orquestador con dispositivos y cuentas reales: el simulador oficial de
> QvaPay (https://www.qvapay.com/miniapps/simulator), un Android físico
> y el bot de Telegram. Lo automatizable ya quedó cubierto por la
> máquina (unit 337/337, E2E de flujos 13/13 en CI, auditoría
> `docs/F7-auditoria-seguridad.md`).
>
> **Cómo usarlo**: marca ✅/❌ y anota la fecha en cada ítem. Este
> checklist firmado es requisito de F7 y de la salida a revisión (F8).

Orquestador: **Reidel Alcantara Castellano** · Fecha: 2026-11-__ ·
Firma: ____________________

---

## A. Simulador oficial de QvaPay (directrices de calidad §4.6)

Mini-app: `palomagest` · URL de entrada: `https://gestiondepalomares.cu`
· Modo prueba: **ON** (cobros de prueba únicamente).

| # | Ítem | Criterio de aprobación | OK |
|---|---|---|---|
| A1 | Carga en el simulador | La mini-app abre dentro del iframe del simulador sin errores de consola relevantes | ☐ |
| A2 | Barra superior de QvaPay | La barra propia de PalomaGest NO se duplica bajo la de QvaPay (clase `in-qvapay`) | ☐ |
| A3 | Botón atrás | Navega hacia atrás dentro de la SPA (misma pantalla que el botón interno) y no cierra la mini-app con historial vivo | ☐ |
| A4 | Tema claro/oscuro | Cambiar el tema del simulador cambia el de la mini-app EN CALIENTE (sin recargar) | ☐ |
| A5 | Login solo QvaPay | La pantalla de acceso dentro del contenedor ofrece ÚNICAMENTE QvaPay (sin Google ni Telegram) | ☐ |
| A6 | Datos mínimos + explicación | El login pide solo scope `profile` y la UI explica para qué se usan los datos | ☐ |
| A7 | Cuenta nueva desde cero | `requestLogin` → cuenta creada → onboarding → 30 días de prueba visibles en Suscripción | ☐ |
| A8 | Hoja de pago nativa | Licencia → QvaPay → `payInvoice` abre la hoja nativa del simulador | ☐ |
| A9 | Cobro de PRUEBA → Pro activo | Factura de 1 qUSD de prueba → webhook → «Nivel Premium» + 365 d visibles | ☐ |
| A10 | Idempotencia visible | Repetir/cancelar el pago de prueba no duplica ni extiende la licencia | ☐ |
| A11 | Logout | Cerrar sesión cierra la mini-app y vuelve al catálogo (`Q.close()`) | ☐ |
| A12 | Notificaciones in-app | Una cuenta QvaPay (sin Telegram) recibe notificaciones en la bandeja interna | ☐ |

## B. Móvil real Android (APK o web/PWA)

Mismo build que producción (`gestiondepalomares.cu`).

| # | Ítem | Criterio de aprobación | OK |
|---|---|---|---|
| B1 | Carga | La app carga en el móvil en < 5 s con red normal | ☐ |
| B2 | Login real (QvaPay por código) | «Entrar con QvaPay» → código → canje en la app QvaPay → sesión en < 1 min | ☐ |
| B3 | Login real (Google) | «Continuar con Google» completa y llega al dashboard (valida el fix F7 del retorno redirect) | ☐ |
| B4 | APK auto-update | Una APK antigua detecta la versión nueva vía `/api/release` y ofrece actualizar | ☐ |
| B5 | APK antigua + Google | Una APK con sesión Google previa SIGUE funcionando (JWT no roto) | ☐ |
| B6 | Cobro de prueba | Pago de prueba de 1 qUSD desde el móvil → licencia activa (sin dinero real) | ☐ |
| B7 | Offline | Modo avión: la app abre con la sesión local y los datos de Dexie; al reconectar sincroniza | ☐ |
| B8 | PWA instalable | «Instalar app» en Chrome Android funciona y abre standalone | ☐ |

## C. Mini-app de Telegram (F6 — bot)

| # | Ítem | Criterio de aprobación | OK |
|---|---|---|---|
| C1 | Pantalla de elección | Al abrir el bot sin sesión aparecen «Continuar con Telegram» y «Entrar con QvaPay» | ☐ |
| C2 | Login Telegram tras tap | «Continuar con Telegram» autentica con initData SOLO tras el tap explícito | ☐ |
| C3 | Entrar con QvaPay desde Telegram | El flujo de código completa desde la mini-app de Telegram en < 1 min (canje desde QvaPay) | ☐ |
| C4 | Elección recordada | Reabrir el bot no vuelve a preguntar (localStorage) | ☐ |
| C5 | Cerrar sesión | «Cerrar Sesión» (hoja Más / Drawer) devuelve a la pantalla de elección | ☐ |
| C6 | Telegram Stars | Pago con Stars sigue operativo en LicenciaScreen dentro de Telegram | ☐ |
| C7 | APK/Telegram intactos | El bot, `ADMIN_TELEGRAM_ID` y las notificaciones por Telegram siguen funcionando | ☐ |

## D. Regresión visual rápida (todas las plataformas)

| # | Ítem | OK |
|---|---|---|
| D1 | Dashboard renderiza con datos (no vacío) | ☐ |
| D2 | Mi Palomar / Reproducción / Capturas listan y crean registros | ☐ |
| D3 | Configuración → «Vincular sesión web» visible SOLO en la mini-app QvaPay | ☐ |
| D4 | Suscripción refleja trial/Pro correcto por plataforma | ☐ |

---

## Resultado

- [ ] **APROBADO** — F7 completa; se puede planificar F8 (ficha de
      publicación + envío a revisión, REQUIERE orden expresa del
      orquestador; `sandbox_mode` se desactiva solo entonces).
- [ ] **CON OBSERVACIONES** — listar debajo y volver a validar solo lo afectado.
- [ ] **RECHAZADO** — bloqueadores listados debajo.

Observaciones: _________________________________________________

_______________________________________________________________

> Recordatorio de reglas vigentes: **NO enviar la mini-app a revisión**
> hasta orden expresa (F8). El Modo prueba permanece ON. Commits con
> autoría compartida `Reidel Alcantara` + `Co-authored-by: GLM 5.3`.
