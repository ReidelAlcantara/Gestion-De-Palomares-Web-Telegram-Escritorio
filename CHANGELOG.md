# 📋 Changelog - PalomaGest

Historial completo de versiones de PalomaGest, gestión integral de palomares.

---

## [3.5.0] — 2026-08-16
### Plataforma Social: Competiciones Globales + Mercado + Puntos

#### Competiciones Globales
- Competiciones ahora son compartidas entre todos los criadores
- Solo el admin puede crear competiciones y subir resultados
- Resultados visibles para todos los usuarios
- Soporte para participantes externos (no registrados en la app)

#### Sistema de Puntos
- Puntos acumulables por usuario
- Competiciones: 1º=100pts, 2º=60pts, 3º=40pts
- Rankings de capturas: 1º=200pts, 2º=120pts, 3º=80pts
- 500 puntos = 1 año de licencia gratis
- Historial de transacciones de puntos

#### Rankings Automáticos
- Rankings de criadores por capturas realizadas
- Filtros: semana, mes, año, histórico
- Top 3 destacado con medallas
- Usuario actual marcado en el ranking

#### Mercado Común
- Publicaciones de venta de palomas y artículos
- Visible para todos los usuarios
- Formulario de publicación con tipo, precio, contacto
- Acciones: marcar como vendido, cancelar
- Contador de vistas

#### Dialog de Actualización
- Detecta automáticamente nuevas versiones
- Muestra changelog con los cambios
- Botón "Actualizar Ahora" recarga la app

---

## [3.4.0] — 2026-08-15
### UX Móvil + Búsqueda Global + Offline

- Bottom Navigation Bar con 5 items aurora (Inicio, Palomar, Cría, Salud, Stats)
- Pull-to-refresh en listados con indicador neón
- Haptic feedback nativo para APK (Capacitor + web fallback)
- Skeleton loaders premium con shimmer aurora
- Búsqueda global de palomas en Command Palette (Ctrl+K)
- Cola de sincronización offline con IndexedDB
- Indicadores de offline/sincronizando en header

---

## [3.3.0] — 2026-08-15
### Aurora Synthwave Completo + Toasts Premium

- Aurora Synthwave extendido a TODAS las pantallas
- Cards holográficas con glow por color de rol
- Drawer lateral con tinte de color por módulo
- Charts neón en estadísticas
- Command Palette holográfico
- Toasts premium con barra neón superior
- PigeonProfileScreen con glow del color del rol
- BreedingDetailScreen con macho cian + hembra magenta

---

## [3.2.0] — 2026-08-14
### Aurora Synthwave — Rediseño Completo

- Nuevo sistema de paleta: magenta + cian + violeta + amarillo neón
- Fondos aurora boreal animados en todas las pantallas
- Efectos neón reales: glow-border, holo-border, text-neon
- SplashScreen con partículas neón + logo holográfico
- Landing hero con aurora completa + partículas
- Dashboard con contadores animados + insight holográfico
- Modo oscuro forzado por defecto (synthwave)

---

## [3.1.0] — 2026-08-14
### Efectos Premium + Command Palette + Responsive

- Command Palette con Ctrl+K (búsqueda global de pantallas)
- Responsive: app se adapta a escritorio/tablet sin romper móvil
- 18 efectos CSS premium (glow-pulse, shimmer, breathe, mesh-gradient)
- Contadores animados en dashboard (Framer Motion useInView)
- Skeleton loaders premium con shimmer aurora
- Botones con efecto magnético + glow neón

---

## [3.0.0] — 2026-08-13
### Migración PWA + Landing + Seguridad

- Migración de Tauri a PWA (Service Worker + manifest + icons)
- Landing page ultramoderna con 7 secciones
- Cerrado agujero de seguridad en /api/license/status
- Notificaciones automáticas (TreatmentPlan + Notification)
- Pago con Telegram Stars (createInvoiceLink)
- Cache de extractUserId + rate limiting
- Cron job GitHub Actions cada 15 minutos
- Testing con Vitest (54 tests)
- Configuración Capacitor APK (Opción B)
- Admin seguro via ADMIN_TELEGRAM_ID (sin exponer ID al cliente)
- Botones del dashboard funcionales (campana, avatar, Ver Todo, actividad)

---

## [2.1.0] — 2026-04-12
### App Original con Tauri

- Gestión integral de palomares (9 módulos)
- CRUD de palomas con genealogía
- Reproducción con corredores + cálculo de eclosión
- Tratamientos médicos con calendario
- Registro de capturas
- Compra y venta con balance financiero
- Estadísticas con gráficos interactivos
- Sistema de licencias con trial de 30 días
- Integración Telegram MiniApp
- Autenticación dual: Telegram initData + JWT

---

> **Desarrollado por:** Reidell Alcantara Castellanos
> **Licencia:** Privada
> **Architected in Cuba** 🇨🇺
