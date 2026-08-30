# 🚀 Hoja de Ruta de Mejoras — PalomaGest

> Análisis técnico del estado actual (v3.5.2) con mejoras priorizadas.
> Generado tras auditoría completa del código, base de datos y despliegue.

---

## ✅ Implementado en v3.5.2 (esta entrega)

### Seguridad (P0)
| # | Mejora | Estado |
|---|--------|--------|
| 1 | `/api/auth/user` exige autenticación (antes exponía al primer usuario) | ✅ |
| 2 | `/api/auth/setup` exige sesión y usa el telegramId autenticado (anti apropiación de perfiles) | ✅ |
| 3 | Rate limiting en `verify-code` (8/10min) y `license/validate` (10/15min) | ✅ |
| 4 | Webhook Telegram fail-closed + validación de importe (500 XTR) + fix del payload JSON | ✅ |
| 5 | Cron endpoints fail-closed con `CRON_SECRET` | ✅ |
| 6 | JWT con comparación timing-safe; códigos con `crypto.randomInt` | ✅ |
| 7 | CORS corregido (sin `Credentials` + `Origin: *`) | ✅ |
| 8 | `isAdminUser()` unificado (antes duplicado en 5 rutas) | ✅ |
| 9 | Credenciales de BD redactadas de DEPLOY.md | ✅ |

### Bugs críticos (P0)
| # | Mejora | Estado |
|---|--------|--------|
| 10 | Nueva ruta `/api/upload` con Cloudinary (subida de fotos reparada) | ✅ |
| 11 | Activación de licencias por Telegram Stars reparada (payload JSON) | ✅ |
| 12 | Gráfico de Evolución Económica con datos reales (antes mock) | ✅ |
| 13 | Botones admin y "Limpiar Feed" funcionales | ✅ |
| 14 | Código muerto eliminado (`blob.ts`, `TelegramScript.tsx`) | ✅ |

### Documentación (P1)
| # | Mejora | Estado |
|---|--------|--------|
| 15 | AGENTS.md §16 reescrito con las 62+ rutas reales | ✅ |
| 16 | CHANGELOG, DEPLOY.md, INSTRUCCIONES y Landing al día | ✅ |
| 17 | `NEXT_PUBLIC_APP_URL` y `CRON_SECRET` configuradas en Vercel | ✅ |

---

## 🔜 Próximas mejoras recomendadas

### P1 — Alta prioridad (1-2 semanas)

1. **Exportación PDF de perfiles** — El botón de exportar perfil a PDF está en la especificación
   (AGENTS.md §6) pero no existe. Implementar con `@react-pdf/renderer` o `puppeteer` serverless:
   ficha completa de la paloma + genealogía + historial con marca de la app.

2. **Rotación de credenciales** — La URL de Neon estuvo commiteada en DEPLOY.md (histórico de git).
   Rotar contraseña desde la consola de Neon y regenerar `LICENSE_SECRET_SEED` (invalida sesiones).

3. **Migraciones Prisma formales** — El deploy usa `prisma db push --accept-data-loss` (peligroso:
   puede perder datos). Crear migración baseline desde el esquema actual y cambiar `vercel-build`
   a `prisma migrate deploy`.

4. **Tests de rutas API** — Solo hay 54 tests unitarios de `lib/`. Añadir tests de integración
   de los endpoints críticos (auth, licencias, upload) con Vitest + MSW.

5. **Verificación de email** — `EmailAccount.verified` existe pero siempre es `false` (TODO en el
   código). Añadir flujo de verificación o eliminar el campo.

### P2 — Media prioridad (1-2 meses)

6. **Rate limiting persistente** — El limitador actual es en memoria por instancia serverless
   (fácil de eludir). Migrar a Upstash Redis (plan gratuito) o Vercel KV.

7. **Exportación Excel** — Reportes financieros y estadísticas a XLSX (`exceljs`), documentado
   en AGENTS.md §16 pero no implementado.

8. **Feed de actividad real** — El dashboard usa timestamps hardcodeados ("Hace poco"). Crear
   tabla `ActivityLog` o reutilizar `PigeonProfileHistory` para un feed global del usuario.

9. **Notificaciones push nativas en APK** — Capacitor tiene PushNotifications configurado como
   "futuro". Integrar FCM para avisos sin depender del bot de Telegram.

10. **Canje de puntos automático** — El canje de 500 puntos por 1 año de licencia parece manual;
    automatizarlo con confirmación y transacción atómica.

11. **PWA: caché selectiva** — El SW cachea agresivamente (`aggressiveFrontEndNavCaching: true`),
    lo que puede servir versiones viejas de la app tras un deploy. Ajustar estrategia
    stale-while-revalidate + bump de cache ID en releases.

### P3 — Baja prioridad / producto

12. **Árbol genealógico visual** — Endpoint `/genealogy` documentado pero inexistente; el perfil
    muestra linaje básico. Dibujar árbol con `d3-hierarchy` o similar.

13. **Internacionalización** — `next-intl` está instalado pero sin uso. Extraer strings si se
    planea expandir fuera del mercado hispanohablante.

14. **Modo claro pulido** — El tema Aurora Synthwave está diseñado para oscuro; revisar contraste
    del modo claro en todas las pantallas.

15. **Telemetría de errores** — Integrar Sentry (plan gratuito) para visibilidad de errores en
    producción; ahora solo hay console.error.

16. **Multi-foto por paloma** — El modelo solo soporta 1 foto; permitir galería.

---

## 📊 Notas de la auditoría

- **Build**: TypeScript estricto compila sin errores; 54/54 tests pasan.
- **Producción**: Vercel plan Hobby, dominio `gestion-de-palomares-web-telegram-e.vercel.app`.
- **Base de datos**: Neon PostgreSQL, 22 tablas, 2 usuarios (fase pre-lanzamiento).
- **Stack**: Next.js 16 · React 19 · Prisma 6 · Tailwind 4 · Zustand · Framer Motion · Cloudinary.
