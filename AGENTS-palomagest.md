# AGENTS.md — PalomaGest: Gestión Integral de Palomares

> **Documento de referencia técnica para agentes de IA**
> Toda la información necesaria para construir la aplicación completa desde cero.
> **Todo el código, comentarios, documentación y comunicación debe estar en ESPAÑOL.**

---

## Tabla de Contenidos

1. [Visión General del Proyecto](#1-visión-general-del-proyecto)
2. [Stack Tecnológico](#2-stack-tecnológico)
3. [Directrices de Diseño (CRÍTICO)](#3-directrices-de-diseño-crítico)
4. [Flujo de Pantallas (ORDEN EXACTO)](#4-flujo-de-pantallas-orden-exacto)
5. [Drawer — Menú Lateral](#5-drawer--menú-lateral)
6. [Módulo 1: Mi Palomar](#6-módulo-1-mi-palomar)
7. [Módulo 2: Reproducción](#7-módulo-2-reproducción)
8. [Módulo 3: Tratamientos Médicos](#8-módulo-3-tratamientos-médicos)
9. [Módulo 4: Registro de Capturas](#9-módulo-4-registro-de-capturas)
10. [Módulo 5: Competiciones](#10-módulo-5-competiciones)
11. [Módulo 6: Compra Venta](#11-módulo-6-compra-venta)
12. [Módulo 7: Estadísticas Generales](#12-módulo-7-estadísticas-generales)
13. [Módulo 8: Configuración](#13-módulo-8-configuración)
14. [Módulo 9: Licencia](#14-módulo-9-licencia)
15. [Esquema de Base de Datos (Prisma)](#15-esquema-de-base-de-datos-prisma)
16. [Rutas API](#16-rutas-api)
17. [Sistema de Notificaciones](#17-sistema-de-notificaciones)
18. [Estructura de Archivos del Proyecto](#18-estructura-de-archivos-del-proyecto)
19. [Reglas Importantes de Desarrollo](#19-reglas-importantes-de-desarrollo)
20. [Requisitos de Pruebas](#20-requisitos-de-pruebas)

---

## 1. Visión General del Proyecto

| Campo | Valor |
|---|---|
| **Nombre de la App** | PalomaGest — Gestión Integral de Palomares |
| **Plataforma** | Telegram MiniApp |
| **Alojamiento** | Vercel (plan gratuito), Neon PostgreSQL (plan gratuito), Vercel Blob Storage (plan gratuito) |
| **Notificaciones** | Telegram Bot (node-telegram-bot-api) |
| **Desarrollador** | Reidell Alcantara Castellanos |
| **Fecha de inicio** | Enero 2025 |
| **Idioma de todo el código** | Español — comentarios detallados en español |
| **Idioma de comunicación con el usuario** | Español |
| **Licencia del proyecto** | Privada — Reidell Alcantara Castellanos |

### Descripción

PalomaGest es una aplicación móvil dentro del ecosistema de Telegram diseñada para la gestión completa de palomares (crianza de palomas mensajeras/deportivas). Permite registrar palomas, gestionar reproducciones con árboles genealógicos, llevar control médico, registrar capturas, administrar finanzas (compra/venta), visualizar estadísticas generales, y mucho más.

### Principios Fundamentales

- **Datos permanentes**: Una vez que un dato se escribe en el perfil de una paloma, permanece allí de forma permanente sin importar cambios en el módulo de origen.
- **Integración entre módulos**: Los cambios en un módulo se reflejan en los demás. Por ejemplo, una cría generada en Reproducción se registra automáticamente en Mi Palomar, y un tratamiento se refleja en el perfil de la paloma.
- **Restricciones de negocio absolutas**: Las reglas de reproducción (tiempos de desarrollo de pichones), verificación de duplicados de tratamientos, y reglas de baja son innegociables y no se pueden eludir.
- **Experiencia de usuario móvil-first**: Todo está diseñado para pantallas móviles dentro de Telegram.

---

## 2. Stack Tecnológico

### Frontend

| Tecnología | Versión/Notas |
|---|---|
| **React** | 18+ |
| **Next.js** | 15 (App Router) |
| **TypeScript** | Estricto |
| **Tailwind CSS** | 4 |
| **Framer Motion** | Animaciones y transiciones |
| **shadcn/ui** | Componentes adaptados para móvil |
| **@telegram-apps/sdk-react** | Integración con Telegram MiniApp |
| **@telegram-apps/init-data-node** | Validación de initData de Telegram en servidor |
| **Lucide React** | Iconos blancos, minimalistas, diseño consistente |
| **Recharts / Chart.js** | Gráficos estadísticos del dashboard |
| **date-fns** | Manejo de fechas |
| **Zustand** | Manejo de estado del cliente |

### Backend

| Tecnología | Notas |
|---|---|
| **Next.js API Routes** | Serverless en Vercel |
| **Prisma ORM** | Acceso a base de datos |
| **Neon PostgreSQL** | Base de datos serverless |
| **Vercel Blob** | Almacenamiento de imágenes |
| **node-telegram-bot-api** | Envío de notificaciones por Telegram |

### Autenticación y Licencia

| Tecnología | Notas |
|---|---|
| **Telegram initData** | Validación de autenticación del usuario |
| **JWT + HMAC-SHA256** | Generación de claves de licencia y sesiones web |

### Nota importante sobre licencias

Las licencias se gestionan en la base de datos PostgreSQL (modelo `License`) con activación local por clave alfanumérica de 16 caracteres. **NO** están vinculadas a correo electrónico ni número de teléfono. El sistema permite máximo 2 dispositivos por licencia, controlado mediante `deviceFingerprint` almacenado en la BD. La activación puede ser por: (1) clave de regalo (GIFT), (2) solicitud manual aprobada por admin (MANUAL), o (3) pago con Telegram Stars (STARS).

---

## 3. Directrices de Diseño (CRÍTICO)

El diseño debe ser **SUPER MODERNO** y seguir las últimas tendencias de 2025. Se deben combinar los mejores elementos de diseño de X (Twitter), Facebook, WhatsApp y Telegram.

### 3.1 Identidad Visual

- **Iconos**: Lucide React, estilo blanco/minimalista, sistema de diseño único y consistente en toda la app.
- **Estilo**: Limpio, atractivo, uniforme en TODAS las pantallas.
- **Efectos**: Glassmorphism (efecto cristal con `backdrop-blur`), gradientes sutiles, micro-animaciones en cada interacción.
- **Consistencia**: Cada pantalla debe sentirse parte de la misma aplicación. Sin variaciones abruptas de estilo.

### 3.2 Modo Claro/Oscuro

- **Detección automática**: Preferencia del sistema (`prefers-color-scheme`).
- **Toggle manual**: Botón en Configuración y en el drawer para alternar manualmente.
- **Transiciones suaves**: Animación CSS `transition` al cambiar entre modos (duración ~300ms).
- **Ambos modos igualmente atractivos**: No hay un modo "principal". Ambos deben verse modernos y bien diseñados.
- **Variables CSS**: Todos los colores definidos mediante variables CSS (custom properties) para facilitar el cambio de tema.

```css
/* Ejemplo de variables CSS para temas */
:root {
  --color-bg: #ffffff;
  --color-bg-secondary: #f8fafc;
  --color-text: #0f172a;
  --color-text-secondary: #64748b;
  --color-primary: #3B82F6;
  --color-card: rgba(255, 255, 255, 0.8);
  --color-border: rgba(0, 0, 0, 0.08);
  --glass-bg: rgba(255, 255, 255, 0.7);
  --glass-blur: 12px;
}

[data-theme="dark"] {
  --color-bg: #0f172a;
  --color-bg-secondary: #1e293b;
  --color-text: #f1f5f9;
  --color-text-secondary: #94a3b8;
  --color-primary: #60A5FA;
  --color-card: rgba(30, 41, 59, 0.8);
  --color-border: rgba(255, 255, 255, 0.08);
  --glass-bg: rgba(30, 41, 59, 0.7);
  --glass-blur: 12px;
}
```

### 3.3 Efectos y Animaciones

| Animación | Descripción | Librería |
|---|---|---|
| Transiciones de página | Slide, fade entre pantallas | Framer Motion |
| Efecto ripple en botones | Onda que se expande al tocar | CSS / Framer Motion |
| Animaciones en tarjetas | Hover/tap con elevación | Framer Motion |
| Skeletons de carga | Placeholder animado mientras cargan datos | Componente custom |
| Pull-to-refresh | Tirar para actualizar contenido | Componente custom |
| Drawer | Slide-in con física de resorte (spring) | Framer Motion |
| Listas escalonadas | Elementos aparecen uno a uno con delay | Framer Motion (stagger) |
| Parallax | Efecto de profundidad donde sea apropiado | Framer Motion |
| Micro-interacciones | En CADA elemento interactivo | Framer Motion / CSS |

### 3.4 Layout

- **Mobile-first**: La app es una Telegram MiniApp, por lo que se diseña primero y principalmente para pantallas móviles.
- **Max-width**: Contenedor con ancho máximo (~480px) para pantallas más grandes, centrado horizontalmente.
- **Sistema de espaciado**: Escala de spacing de Tailwind CSS de forma consistente (p. ej., `p-4`, `gap-3`, `mb-2`).
- **Border radius**: Consistente en toda la app (p. ej., tarjetas `rounded-xl`, botones `rounded-lg`, inputs `rounded-md`).
- **Sistema de sombras**: Niveles de profundidad definidos (cards con `shadow-sm`, modales con `shadow-xl`, etc.).

### 3.5 Tipografía

- **Familia**: System font stack o Inter/Poppins (cargada via `next/font`).
- **Jerarquía clara**:
  - Títulos de pantalla: `text-2xl font-bold`
  - Subtítulos: `text-lg font-semibold`
  - Cuerpo: `text-base`
  - Secundario: `text-sm text-[var(--color-text-secondary)]`
  - Etiquetas: `text-xs uppercase tracking-wide`
- **Legibilidad**: Buen contraste en móvil, tamaño mínimo de texto de 14px.

### 3.6 Paleta de Colores

| Rol | Color | Hex |
|---|---|---|
| **Primario** | Azul moderno | `#3B82F6` |
| **Secundario** | Acento complementario | `#8B5CF6` (violeta) |
| **Éxito** | Verde | `#22C55E` |
| **Error** | Rojo | `#EF4444` |
| **Advertencia** | Ámbar | `#F59E0B` |
| **Fondo claro** | Blanco | `#FFFFFF` |
| **Fondo oscuro** | Slate oscuro | `#0F172A` |
| **Texto claro** | Slate oscuro | `#0F172A` |
| **Texto oscuro** | Slate claro | `#F1F5F9` |

**Colores semánticos para roles de paloma:**

| Rol | Color sugerido |
|---|---|
| Seductor(a) | `#EC4899` (rosa) |
| Reproductor(a) | `#8B5CF6` (violeta) |
| Corredor(a) | `#F59E0B` (ámbar) |
| Captura | `#06B6D4` (cian) |
| Pichón | `#22C55E` (verde) |
| Sin Definir | `#94A3B8` (gris) |

### 3.7 Componentes de Glassmorphism

```tsx
// Ejemplo de tarjeta con efecto glass
<div className="bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)] 
                border border-[var(--color-border)] rounded-xl 
                shadow-sm p-4">
  {/* Contenido */}
</div>
```

---

## 4. Flujo de Pantallas (ORDEN EXACTO)

### 4.1 Pantalla 1: Pantalla de Bienvenida (Splash)

- **Cuándo se muestra**: SIEMPRE que se lanza la app.
- **Contenido**:
  - Icono/logo de la app (placeholder inicialmente).
  - Nombre de la app: "PalomaGest".
  - Breve descripción: "Gestión Integral de Palomares".
- **Animación**: Spinner circular estilo Windows 11 (anillos concéntricos que rotan).
- **Duración**: 2.5 segundos.
- **Transición posterior**:
  - Si es usuario NUEVO (primera vez) → Pantalla de Tips (Screen 2).
  - Si es usuario REGRESADO → Dashboard (Screen 4).

### 4.2 Pantalla 2: Tips Interactivos

- **Cuándo se muestra**: SOLO UNA VEZ, después de la instalación de la app.
- **Formato**: Tarjetas deslizables (swipe) o carrusel.
- **Cantidad mínima**: 8-10 tips.
- **Cada tip contiene**:
  - Icono representativo (Lucide React).
  - Título corto.
  - Descripción detallada del 2-3 líneas.
- **Navegación**:
  - Botón "Siguiente" para avanzar.
  - Botón "Omitir Todo" para saltar todos los tips.
  - Indicador de progreso (dots o barra).
- **Contenido sugerido de los tips**:

| # | Icono | Título | Descripción |
|---|---|---|---|
| 1 | `Home` | Bienvenido a PalomaGest | Tu asistente completo para gestionar tu palomar desde Telegram. |
| 2 | `Bird` | Registra tus Palomas | Agrega todas tus palomas con nombre, color, raza, rol y foto. |
| 3 | `Heart` | Control de Reproducción | Gestiona cruces, seguimiento de huevos, incubación y nacimiento de pichones. |
| 4 | `Pill` | Tratamientos Médicos | Lleva un registro completo de enfermedades, medicamentos y dosis. |
| 5 | `Target` | Registro de Capturas | Registra las capturas de tus palomos seductores con todos los detalles. |
| 6 | `Trophy` | Competiciones (Próximamente) | Pronto podrás gestionar y seguir tus competencias de palomas. |
| 7 | `DollarSign` | Compra y Venta | Controla tus finanzas: compras, ventas de palomas y artículos. |
| 8 | `BarChart3` | Estadísticas Generales | Visualiza gráficos y datos estadísticos de todo tu palomar. |
| 9 | `Settings` | Configuración | Personaliza colores, razas, roles y preferencias de la app. |
| 10 | `Key` | Licencia | Activa tu licencia para desbloquear todas las funciones de la app. |

- **Transición posterior**:
  - Después de ver todos los tips o al omitir → Pantalla de Registro (Screen 3).

### 4.3 Pantalla 3: Registro de Datos

- **Cuándo se muestra**: SOLO UNA VEZ, después de completar u omitir los tips.
- **Obligatoriedad**: El usuario DEBE completar este registro para acceder a la app.
- **Campos**:

| Campo | Requerido | Tipo | Placeholder/Nota |
|---|---|---|---|
| Foto/Logo del Palomar | Opcional | Subida de imagen | Botón para seleccionar de almacenamiento del dispositivo |
| Nombre del Palomar | Opcional | Texto | "Ej: Team Pelirrata" |
| Nombre de Usuario | **OBLIGATORIO** | Texto | Nombre real del usuario |
| Ubicación | Opcional | Texto | Dirección del palomar |
| Cuenta de Google | Opcional | Botón | Para funciones de respaldo y sincronización |

- **Uso de los datos**: Se muestran en la cabecera del drawer y se incluyen en las exportaciones.
- **Transición posterior**: → Dashboard (Screen 4).

### 4.4 Pantalla 4: Dashboard Principal

- **Cuándo se muestra**: Después del registro o en lanzamientos subsiguientes de la app.
- **Barra superior**:
  - Título/nombre de la app a la izquierda.
  - Icono de campana de notificaciones (centro-derecha).
  - Botón hamburguesa (3 líneas con animación, arriba a la derecha).
- **Contenido del Dashboard**:
  - Saludo de bienvenida con nombre del usuario ("¡Buenos días, [Nombre]!").
  - Tarjetas resumen:
    - Total de palomas.
    - Reproducciones activas.
    - Tratamientos recientes.
    - Capturas del mes.
  - Gráficos:
    - Población de palomas a lo largo del tiempo (línea).
    - Tasa de éxito de reproducción (barra/dona).
    - Capturas por mes (barras).
  - Acciones rápidas:
    - Agregar paloma.
    - Registrar reproducción.
    - Registrar tratamiento.
  - Feed de actividad reciente (últimas acciones del usuario).

---

## 5. Drawer — Menú Lateral

### Especificaciones de Comportamiento

| Aspecto | Detalle |
|---|---|
| **Disparadores** | Botón hamburguesa (arriba a la derecha) O deslizar desde el borde izquierdo |
| **Ancho** | ~55-60% del ancho de pantalla |
| **Overlay** | Fondo oscuro semitransparente sobre el contenido |
| **Animación** | Slide-in con física de resorte (spring physics) via Framer Motion |
| **Cierre** | Tap en el overlay, botón X, o deslizar hacia la izquierda |

### Cabecera del Drawer

- Foto/logo del palomar (o placeholder si no tiene).
- Nombre del palomar.
- Nombre de usuario.
- Ubicación.

### Lista de Módulos (ORDEN EXACTO)

| # | Icono | Etiqueta | Nota |
|---|---|---|---|
| 1 | 🏠 | Mi Palomar | — |
| 2 | 🐣 | Reproducción | — |
| 3 | 💊 | Tratamientos Médicos | — |
| 4 | 🎯 | Registro de Capturas | — |
| 5 | 🏆 | Competiciones | Badge: "En Desarrollo" |
| 6 | 💰 | Compra Venta | — |
| 7 | 📊 | Estadísticas Generales | — |
| 8 | ⚙️ | Configuración | — |
| 9 | 🔑 | Licencia | — |

- Cada item tiene: icono + etiqueta + badge opcional (para notificaciones o estado).
- Módulo activo resaltado visualmente.
- Sección inferior: versión de la app, crédito del desarrollador.

---

## 6. Módulo 1: Mi Palomar

> Este es el **MÓDULO PILAR**. La mayor parte de la información fluye desde aquí hacia los demás módulos.

### Layout del Módulo

- Cabecera con título "Mi Palomar" + botón de acción (esquina superior derecha, icono `Plus`) para agregar nueva paloma.
- Barra de búsqueda y filtros.
- Grilla o lista de tarjetas de palomas.
- Estados vacíos con mensajes y CTAs cuando no hay palomas registradas.

### Formulario de Agregar Paloma

Se activa con el botón `+` en la esquina superior derecha.

#### Campos del Formulario

| Campo | Requerido | Tipo | Lógica |
|---|---|---|---|
| **Nombre** | SÍ | Texto | Nombre de la paloma |
| **Color** | SÍ | Dropdown + input libre | Ver lógica de colores abajo |
| **Raza** | Opcional | Dropdown + input libre | Ver lógica de razas abajo |
| **Sexo** | SÍ | Dropdown | Hembra, Macho, Sin Definir |
| **Fecha de Nacimiento** | Opcional | Date picker | Auto-calcula edad |
| **Rol** | SÍ | Dropdown | Ver roles y acondicionamiento de género abajo |
| **Madre** | Opcional | Dropdown | Palomas registradas previamente |
| **Padre** | Opcional | Dropdown | Palomas registradas previamente |
| **Foto** | Opcional | Subida de imagen | Desde almacenamiento o cámara |
| **Observaciones** | Opcional | Textarea | Notas adicionales |

#### Botones del Formulario

- Guardar (abajo a la derecha, primario).
- Cancelar (abajo a la izquierda, secundario).
- Cerrar X (arriba a la derecha del formulario).

#### Lógica de Campos Dinámicos

**Color y Raza**:
1. El usuario puede pre-configurar listas de colores y razas en Configuración.
2. Si existen colores/razas configurados → el dropdown muestra esas opciones.
3. Si NO hay configurados → el dropdown muestra los colores/razas ingresados manualmente hasta ahora (historial).
4. El usuario SIEMPRE puede escribir un color/raza nuevo manualmente (combo editable).

**Roles disponibles**:

| Rol | Terminación | Si Hembra | Si Macho |
|---|---|---|---|
| Seductor(a) | Termina en (a) | Seductora | Seductor |
| Reproductor(a) | Termina en (a) | Reproductora | Reproductor |
| Corredor(a) | Termina en (a) | Corredora | Corredor |
| Captura | Fijo | Captura | Captura |
| Pichón | Fijo | Pichón | Pichón |
| Sin Definir | Fijo | Sin Definir | Sin Definir |

> **Acondicionamiento de género (GENDER CONDITIONING)**: Los roles que terminan en "(a)" deben mostrarse en femenino si la paloma es Hembra y en masculino si es Macho. Esta es una regla visual que aplica en toda la app (tarjetas, perfiles, listas, etc.).

**Cálculo automático de edad**:
- Si se registra fecha de nacimiento, se calcula la edad automáticamente.
- Formato dinámico: "X días", "X semanas", "X meses", o "X años" según corresponda.
- La edad se muestra en la tarjeta de la paloma y en su perfil.

### Tarjeta de Paloma

Cada paloma registrada se muestra como una tarjeta:

```
┌──────────────────────────┐
│ [Foto/Placeholder]  [Tag]│
│ Nombre de la Paloma       │
│ 🏷 Rol    🎨 Color       │
│ 📅 Edad    🐦 Raza        │
│ ● Activo / Inactivo       │
└──────────────────────────┘
```

- Tap en la tarjeta → abre el Perfil de la paloma.

### Perfil de Paloma (CRÍTICO — Documento de Identidad)

> **Este es el feature más importante de toda la aplicación.** Representa el documento de identidad de por vida de cada paloma.

#### Layout del Perfil

- Diseño moderno consistente con el resto de la app.
- Cabecera: Foto, Nombre, Rol, Badge de estado.
- Estadísticas rápidas: Edad, Raza, Color, Sexo.
- Navegación por pestañas (tabs).

#### Pestañas del Perfil

| # | Pestaña | Contenido |
|---|---|---|
| 1 | **Datos Generales** | Todos los datos de registro. Son editables. |
| 2 | **Reproducción** | Historial de reproducciones con fechas. Datos del módulo Reproducción. |
| 3 | **Tratamientos** | Historial de tratamientos con fechas. Datos del módulo Tratamientos. |
| 4 | **Capturas** | Historial de capturas con fechas. Datos del módulo Capturas. |
| 5 | **Historial** | Registro general de actividad de la paloma. |

#### REGLA CRÍTICA — Permanencia de Datos

> Los datos del perfil **DEBEN persistir** incluso si los registros del módulo de origen son eliminados. Una vez que un dato se escribe en el perfil de una paloma, **permanece allí de forma permanente** sin importar los cambios en los módulos de origen.

Esto se implementa mediante la tabla `PigeonProfileHistory` en la base de datos (ver sección de esquema). Cada vez que se crea o modifica un registro relacionado con una paloma (reproducción, tratamiento, captura), se escribe una entrada inmutable en `PigeonProfileHistory`.

### Sistema de Baja (Remoción)

El perfil incluye un botón para registrar la baja de una paloma. Tipos de baja:

| Tipo | Descripción | Reactivación |
|---|---|---|
| **Muerte** | Requiere observaciones obligatorias. | **NUNCA** puede ser reactivada. |
| **Pérdida** | Requiere observaciones obligatorias. | **SÍ** puede ser reactivada (recuperada). |
| **Venta** | Vinculada a la lógica del módulo Compra Venta. | Puede ser reincorporada si el usuario la readquiere. |

**Comportamiento al dar de baja**:

1. La paloma **deja inmediatamente** de participar en todos los demás módulos (no aparece como elegible para cruces, tratamientos, etc.).
2. El perfil muestra un badge: "Baja por: [tipo]".
3. En las listas del palomar, aparece con distinción visual (atenuada o con badge).
4. Las palomas perdidas tienen un botón **"Recuperar"** que restaura su estado activo. Todos los registros previos se mantienen intactos.
5. Las palomas muertas **NO PUEDEN** ser recuperadas jamás.
6. Las palomas vendidas pueden ser reincorporadas si el usuario las readquiere.

### Exportación del Perfil

- Botón de exportar a PDF en el perfil.
- Genera un documento completo con todos los datos e historial de la paloma.
- Formato profesional con marca de la app (logo, colores, tipografía).

---

## 7. Módulo 2: Reproducción

Gestiona la genética y el árbol genealógico de todos los cruces y nacimientos.

### Layout del Módulo

- Cabecera con título "Reproducción" + botón de acción `+`.
- Sección de reproducciones activas (en curso).
- Sección de reproducciones completadas.
- Tarjetas de estadísticas: cruces activos, huevos puestos, pichones nacidos, tasa de éxito.

### Reglas de Reproducción (CRÍTICO — ABSOLUTAS)

1. **Solo se cruza Macho + Hembra**.
2. **La misma pareja** O **las mismas palomas** en una reproducción activa **NO son elegibles** para otra reproducción hasta que la actual termine.
3. **La reproducción no garantiza éxito** hasta que los pichones nazcan.
4. **Los padres quedan LIBRES** para nuevos cruces SOLO después de que la reproducción actual se complete.

### Formulario de Agregar Reproducción

#### Campos

| Campo | Requerido | Tipo | Lógica |
|---|---|---|---|
| **Macho** | SÍ | Dropdown | Solo muestra machos elegibles (no en reproducción activa) |
| **Hembra** | SÍ | Dropdown | Solo muestra hembras elegibles (no en reproducción activa) |
| **Fecha Primer Huevo** | Opcional | Date picker | — |
| **Fecha Segundo Huevo** | Opcional | Date picker | — |
| **Utilizar Corredores** | SÍ | Toggle/Checkbox | Si SÍ → muestra campos adicionales |
| **Macho Corredor** | Condicional | Dropdown | Si se usan corredores. No puede ser el padre biológico. |
| **Hembra Corredora** | Condicional | Dropdown | Si se usan corredores. No puede ser la madre biológica. |
| **Notas** | Opcional | Textarea | — |

#### Botones

- Guardar, Cancelar, Cerrar X.

#### Lógica de Corredores

- Si se activan corredores:
  - Los **padres biológicos quedan LIBRES inmediatamente** para nuevos cruces.
  - Los **palomos corredores quedan NO DISPONIBLES** para otras reproducciones o funciones de corredor hasta que la actual termine.
- Los corredores se seleccionan entre palomas registradas que NO sean los padres biológicos de este cruce.

### Timeline de Reproducción y Notificaciones

| Día (desde 2do huevo) | Evento | Notificación |
|---|---|---|
| Día 0 | Segundo huevo puesto | Sistema calcula fecha esperada de eclosión (fecha_huevo + 18 días) |
| ~Día 18 | Posible eclosión | "Posible eclosión para la reproducción de [pareja]" |
| Día del nacimiento | Registro de nacimiento por el usuario | Pichones se agregan automáticamente al palomar con rol "Pichón" |
| Día 6 post-nacimiento | Recordatorio de anillado | "Recordatorio: anillar pichón(es) de [pareja]" |
| Día 15 post-nacimiento | Color asignable | "Ya se puede asignar color al pichón(es) de [pareja]" → Campo COLOR se vuelve editable |
| ~90 días post-nacimiento (3 meses) | Sexo determinable | "Ya se puede determinar el sexo del pichón(es) de [pareja]" → Campos SEXO y ROL se vuelven editables |

### REGLAS CRÍTICAS DE EDICIÓN DE PICHONES

| Campo | Restricción | Tiempo de espera |
|---|---|---|
| **COLOR** | NO se puede editar hasta 15 días después del nacimiento | 15 días |
| **SEXO** | NO se puede editar hasta 90 días (3 meses) después del nacimiento | 90 días |
| **ROL** | NO se puede cambiar de "Pichón" hasta 90 días después del nacimiento | 90 días |

> **Estas restricciones son absolutas e innegociables.** No hay forma de eludirlas. El frontend debe deshabilitar los campos y el backend debe rechazar cualquier intento de modificación antes de los plazos.

### Árbol Genealógico

- Vista visual del árbol de ancestros de cada paloma (padres, abuelos si están disponibles).
- Accesible desde el perfil de la paloma.
- Muestra los cruces de reproducción que produjeron cada paloma.
- Diseño de árbol invertido (raíz arriba, descendientes abajo).

### Estados de Reproducción

| # | Estado | Descripción |
|---|---|---|
| 1 | **Cruce Registrado** | Pareja seleccionada, esperando huevos |
| 2 | **Huevos Puestos** | Fechas de primer y segundo huevo registradas |
| 3 | **Incubando** | Esperando eclosión (18 días desde segundo huevo) |
| 4 | **Pichones Nacidos** | Pichones nacidos, esperando registro |
| 5 | **Completada** | Todos los pichones registrados y mayores de 3 meses |
| 6 | **Fallida** | La reproducción no produjo pichones viables |

---

## 8. Módulo 3: Tratamientos Médicos

Gestiona todo el control y registro de tratamientos médicos.

### Base de Conocimiento Médica (Pre-cargada, no editable por el usuario)

#### Enfermedades Comunes de Palomas

| # | Enfermedad | Causa | Síntomas | Tratamiento |
|---|---|---|---|---|
| 1 | **Tricomoniasis (Moquillo)** | Trichomonas gallinae | Placas amarillentas en garganta, dificultad para tragar, pérdida de peso | Metronidazol (Flagyl) |
| 2 | **Coccidiosis** | Eimeria spp. | Diarrea, pérdida de peso, letargo | Sulfonamidas, Toltrazuril |
| 3 | **Infecciones Respiratorias (Ornitosis/Micoplasmosis)** | Bacterias | Estornudos, secreción nasal, dificultad respiratoria | Enrofloxacino, Doxiciclina, Tilmicosina |
| 4 | **Parasitosis Interna (Lombrices)** | Ascaridia, Capillaria | Pérdida de peso, diarrea | Ivermectina, Albendazol, Levamisol |
| 5 | **Salmonelosis (Paratifosis)** | Salmonella | Diarrea, hinchazón articular, signos nerviosos | Enrofloxacino, Baytril |
| 6 | **Adenovirosis (Enfermedad del Pichón)** | Adenovirus | Vómitos, diarrea en pichones | Cuidados de soporte, electrolitos, probióticos |
| 7 | **Paramixovirosis (Newcastle)** | Paramixovirus | Cuello torcido, signos nerviosos, diarrea | Prevención: Vacunación |
| 8 | **Viruela Aviar (Viruela)** | Avipoxvirus | Lesiones cutáneas, costras alrededor del pico y ojos | Cuidados de soporte |
| 9 | **Infecciones Fúngicas (Candidiasis)** | Candida spp. | Placas blancas en boca, dificultad para alimentarse | Nistatina |

#### Categorías de Tratamiento

| Categoría | Descripción |
|---|---|
| Antibióticos | Tratamientos con agentes antibacterianos |
| Antiparasitarios | Tratamientos contra parásitos internos y externos |
| Antiinflamatorios | Medicamentos para reducir inflamación y dolor |
| Vitaminas y Suplementos | Suplementos nutricionales |
| Vacunas | Profilaxis inmunológica |
| Profilaxis | Tratamientos preventivos |

### Layout del Módulo

- Cabecera con título "Tratamientos Médicos" + botón de acción `+`.
- Vista de calendario mensual de tratamientos.
- Sección de tratamientos activos.
- Sección de tratamientos completados.
- Tarjetas de estadísticas rápidas.

### Formulario de Agregar Tratamiento

| Campo | Requerido | Tipo | Lógica |
|---|---|---|---|
| **Paloma(s)** | SÍ | Multi-select | De todas las palomas registradas (incluyendo pichones). Opción: "Todo el palomar" |
| **Enfermedad/Condición** | SÍ | Dropdown + custom | De la base de conocimiento o entrada personalizada |
| **Medicamento** | SÍ | Dropdown + custom | De la base de conocimiento o entrada personalizada |
| **Dosis** | SÍ | Texto | Instrucciones de dosificación |
| **Frecuencia** | SÍ | Dropdown | Diario, cada 12 horas, cada 8 horas, semanal, etc. |
| **Fecha Inicio** | SÍ | Date picker | — |
| **Fecha Fin** | SÍ | Date picker | — |
| **Duración** | Auto | Cálculo automático | Se calcula a partir de las fechas de inicio y fin |
| **Veterinario** | Opcional | Texto | Nombre del veterinario |
| **Observaciones** | Opcional | Textarea | Notas adicionales |

#### Botones

- Guardar, Cancelar, Cerrar X.

### REGLA CRÍTICA: Duplicados de Tratamiento

> La **misma paloma NO puede estar bajo el mismo tratamiento simultáneamente**. El sistema debe verificar duplicados antes de guardar. Si existe un tratamiento activo con la misma enfermedad/medicamento para la misma paloma, mostrar error al usuario.

### Calendario de Tratamientos

- Vista de calendario mensual.
- Muestra tratamientos programados con indicadores de colores.
- Tap en una fecha → muestra tratamientos de ese día.
- Permite planificar/programar tratamientos futuros con notificaciones.

### Notificaciones de Tratamientos

| Evento | Notificación |
|---|---|
| Inicio de tratamiento | "Recordatorio: Iniciar tratamiento de [medicamento] para [paloma(s)]" |
| Dosis diaria durante tratamiento | "Recordatorio: Administrar dosis de [medicamento] a [paloma(s)]" |
| Fin de tratamiento | "Tratamiento de [medicamento] completado para [paloma(s)]" |
| Dosis omitida | "¡Atención! Se omitió la dosis de [medicamento] para [paloma(s)]" |

---

## 9. Módulo 4: Registro de Capturas

Registra las capturas realizadas por los palomos seductores u otras palomas del palomar.

### Layout del Módulo

- Cabecera con título "Registro de Capturas" + botón de acción `+`.
- Tarjetas agrupadas por paloma captora.
- Estadísticas resumen: total de capturas, mejor captor, estadísticas mensuales.

### Formulario de Agregar Captura

| Campo | Requerido | Tipo | Lógica |
|---|---|---|---|
| **Palomo Seductor** | SÍ | Dropdown | Palomas registradas, mostrando las de rol SEDUCTOR primero |
| **Paloma Capturada (Nombre)** | SÍ | Texto | Nombre asignado a la paloma capturada |
| **Número de Anilla** | Opcional | Texto | Número de anilla si tiene |
| **Color** | SÍ | Dropdown | Misma lógica que en Mi Palomar (configurado o historial) |
| **Sexo** | SÍ | Dropdown | Hembra, Macho, Sin Definir |
| **Raza** | Opcional | Dropdown | Misma lógica que en Mi Palomar |
| **Fecha de Captura** | SÍ | Date picker | — |
| **Hora de Captura** | SÍ | Time picker | — |
| **Condiciones Climáticas** | Opcional | Dropdown/Texto | Soleado, Nublado, Lluvioso, Ventoso, etc. |
| **Observaciones (Detalles)** | Opcional | Textarea | Detalles adicionales de la captura |

#### Botones

- Guardar, Cancelar, Cerrar X.

### Lógica de Capturas

1. Cada captura se asocia con la paloma que la realizó.
2. La paloma capturada se **agrega automáticamente** al palomar con rol "Captura".
3. El rol de la paloma capturada puede editarse después.
4. Las estadísticas de capturas aparecen en el perfil de cada paloma (pestaña dedicada).
5. Se crea una tarjeta de captura para cada paloma seductor mostrando todas sus capturas.
6. Tap en la tarjeta → vista detallada de todas las capturas de esa paloma.

### Vista Detallada de Capturas

- Diseño similar a las vistas detalladas de Reproducción y Tratamientos.
- Lista de capturas con:
  - Fecha y hora.
  - Nombre de la paloma capturada.
  - Número de anilla.
  - Color, Sexo.
  - Condiciones climáticas.
  - Observaciones.
  - Foto si está disponible.

---

## 10. Módulo 5: Competiciones

> **ESTADO: EN DESARROLLO**

### Pantalla de "En Desarrollo"

- Diseño moderno tipo "coming soon".
- Animación atractiva (p. ej., icono de trofeo con partículas o pulso).
- Breve descripción de las funciones que estarán disponibles:
  - Registro de competencias.
  - Seguimiento de posiciones.
  - Estadísticas de rendimiento.
  - Clasificaciones.
- Opción: "Notificarme cuando esté disponible" (botón que guarda preferencia).

### Notas técnicas para implementación futura

- Reservar espacio en la navegación del drawer.
- Crear la estructura de carpetas (`src/app/modules/competiciones/`).
- Preparar el esquema de base de datos (tabla `Competition`, `CompetitionResult`, etc.).
- El módulo NO debe estar accesible funcionalmente hasta su desarrollo completo.

---

## 11. Módulo 6: Compra Venta

Control financiero, compras y ventas de palomas y artículos.

### Layout del Módulo

- Cabecera con título "Compra Venta" + botón de acción `+`.
- Tarjeta de balance resumen (ingresos, gastos, balance neto).
- Lista de transacciones con filtros (por tipo, fecha, categoría).
- Resumen mensual/anual.

### Formulario de Agregar Transacción

#### Selector de Tipo

- **COMPRA** (Purchase) o **VENTA** (Sale).
- Toggle visual claro para seleccionar.

#### Si es COMPRA

##### Compra de PALOMA

| Campo | Requerido | Tipo | Nota |
|---|---|---|---|
| Nombre | SÍ | Texto | Igual que formulario de agregar paloma |
| Color | SÍ | Dropdown | Igual que formulario de agregar paloma |
| Sexo | SÍ | Dropdown | Hembra, Macho, Sin Definir |
| Rol | SÍ | Dropdown | Roles disponibles |
| Fecha de Nacimiento | Opcional | Date picker | — |
| Foto | Opcional | Subida | — |
| Observaciones | Opcional | Textarea | — |
| **Valor (Precio)** | SÍ | Numérico | Precio de compra |
| **Contacto** | Opcional | Texto | Información del vendedor |

- La paloma comprada se **incorpora automáticamente** al palomar.

##### Compra de ARTÍCULO

| Campo | Requerido | Tipo | Nota |
|---|---|---|---|
| **Nombre del Artículo** | SÍ | Texto | — |
| **Descripción** | Opcional | Textarea | — |
| **Valor** | SÍ | Numérico | Precio del artículo |
| **Contacto** | Opcional | Texto | Información del vendedor |
| **Categoría** | Opcional | Dropdown | Alimento, Medicamento, Accesorio, Otro |

#### Si es VENTA

##### Venta de PALOMA

| Campo | Requerido | Tipo | Nota |
|---|---|---|---|
| **Paloma** | SÍ | Dropdown | Palomas activas del palomar |
| **Valor de Venta** | SÍ | Numérico | Precio de venta |
| **Contacto Comprador** | Opcional | Texto | Información del comprador |
| **Observaciones** | Opcional | Textarea | — |

- La paloma vendida se marca como **INACTIVA** con "Baja por Venta" en su perfil.
- Puede ser reincorporada si el usuario la readquiere.

##### Venta de ARTÍCULO

| Campo | Requerido | Tipo | Nota |
|---|---|---|---|
| **Artículo** | SÍ | Texto/Dropdown | Nombre del artículo |
| **Valor de Venta** | SÍ | Numérico | Precio de venta |
| **Contacto** | Opcional | Texto | Información del comprador |
| **Observaciones** | Opcional | Textarea | — |

#### Botones del Formulario

- Guardar, Cancelar, Cerrar X.

### Reportes Financieros

| Reporte | Descripción |
|---|---|
| Resumen mensual | Ingresos vs gastos de cada mes |
| Resumen anual | Total anual de ingresos, gastos y balance |
| Desglose por categoría | Distribución de gastos/ingresos por categoría |
| Seguimiento de inversión | Inversión total en palomas vs artículos |

---

## 12. Módulo 7: Estadísticas Generales

Agrega estadísticas de todos los módulos en un solo lugar.

### Secciones de Estadísticas

#### 1. Mi Palomar

| Estadística | Tipo de Gráfico |
|---|---|
| Total de palomas, activas, inactivas | Tarjetas numéricas |
| Distribución por sexo | Gráfico de dona (pie) |
| Distribución por rol | Gráfico de barras |
| Distribución por color | Gráfico de barras |
| Distribución por raza | Gráfico de barras |
| Distribución por edad | Histograma |
| Crecimiento poblacional en el tiempo | Gráfico de líneas |

#### 2. Reproducción

| Estadística | Tipo de Gráfico |
|---|---|
| Reproducciones activas | Tarjeta numérica |
| Total de cruces completados | Tarjeta numérica |
| Tasa de éxito (pichones nacidos / cruces totales) | Tarjeta con porcentaje + dona |
| Promedio de pichones por cruce | Tarjeta numérica |
| Actividad reproductiva por mes | Gráfico de barras |
| Parejas más productivas | Tabla/lista ranking |

#### 3. Tratamientos Médicos

| Estadística | Tipo de Gráfico |
|---|---|
| Tratamientos activos | Tarjeta numérica |
| Enfermedades más comunes | Gráfico de barras |
| Medicamentos más usados | Gráfico de barras |
| Tratamientos por mes | Gráfico de líneas |
| Palomas con más tratamientos | Tabla/lista ranking |

#### 4. Capturas

| Estadística | Tipo de Gráfico |
|---|---|
| Total de capturas | Tarjeta numérica |
| Capturas por mes | Gráfico de barras |
| Palomas más capturadoras (leaderboard) | Tabla ranking |
| Capturas por condiciones climáticas | Gráfico de barras |
| Capturas por sexo de la paloma capturada | Gráfico de dona |

#### 5. Financieras

| Estadística | Tipo de Gráfico |
|---|---|
| Total ingresos / Total gastos | Tarjetas numéricas |
| Balance neto | Tarjeta numérica (verde/rojo según signo) |
| Tendencia mensual | Gráfico de líneas (ingresos vs gastos) |
| Mayor compra / Mayor venta | Tarjetas destacadas |
| Inversión en palomas vs artículos | Gráfico de dona |

### Datos Históricos

- Registros mensuales históricos preservados.
- Resúmenes anuales.
- Comparaciones año contra año.
- Capacidad de exportación (PDF/Excel).

---

## 13. Módulo 8: Configuración

### Secciones de Configuración

#### 8.1 Datos del Palomar

| Opción | Acción |
|---|---|
| Foto/Logo del Palomar | Editar/cambiar foto |
| Nombre del Palomar | Editar texto |
| Nombre de Usuario | Editar texto |
| Ubicación | Editar texto |
| Cuenta de Google | Gestionar vinculación |

#### 8.2 Listas Configurables

El usuario puede agregar, editar y eliminar elementos de estas listas:

| Lista | Descripción | Se usa en |
|---|---|---|
| **Colores de Palomas** | Colores predefinidos para dropdowns | Mi Palomar, Capturas |
| **Razas de Palomas** | Razas predefinidas para dropdowns | Mi Palomar, Capturas |
| **Roles Personalizados** | Roles adicionales más allá de los predeterminados | Mi Palomar |
| **Condiciones Climáticas** | Opciones de clima para dropdown | Capturas |
| **Categorías de Artículos** | Categorías para artículos de compra/venta | Compra Venta |
| **Enfermedades** | Enfermedades personalizadas (además de las pre-cargadas) | Tratamientos |
| **Medicamentos** | Medicamentos personalizados (además de los pre-cargados) | Tratamientos |

#### 8.3 Tips de la App

- Opción para ver los tips iniciales nuevamente.
- Toggle: "Mostrar tips al inicio" (re-show).

#### 8.4 Changelog (Registro de Cambios)

- Historial de versiones con fechas (fechas ficticias comenzando enero 2025).
- Agregaciones de features y correcciones de bugs por versión.

**Ejemplo de changelog:**

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 15/01/2025 | Versión inicial. Módulos: Mi Palomar, Reproducción, Tratamientos, Capturas, Configuración. |
| 1.1.0 | 01/02/2025 | Agregado módulo de Compra Venta. Mejoras en el dashboard. |
| 1.2.0 | 15/03/2025 | Módulo de Estadísticas Generales. Exportación a PDF. |
| 1.3.0 | 01/04/2025 | Sistema de licencias. Integración con Google Drive. |
| 2.0.0 | 01/06/2025 | Rediseño completo UI. Modo oscuro. Animaciones. Módulo de Competiciones (preview). |

#### 8.5 Datos del Desarrollador

- **Nombre**: Reidell Alcantara Castellanos
- **Contacto**: (configurable en futuro)

#### 8.6 Acerca De

- Versión de la app.
- Información del desarrollador.
- Tecnologías utilizadas.
- Enlaces (si los hay).

#### 8.7 Manual de Usuario

- Manual integrado en la app.
- Guías paso a paso para cada módulo.
- Sección de Preguntas Frecuentes (FAQ).

#### 8.8 Importar/Exportar Datos

| Acción | Formato | Descripción |
|---|---|---|
| Exportar todos los datos | JSON | Respaldo completo del palomar |
| Importar datos | JSON | Restaurar desde respaldo |
| Exportar a PDF | PDF | Reporte general del palomar |
| Exportar a Excel | XLSX/CSV | Datos tabulares para análisis |
| Sincronizar con Google Drive | Google Drive | Si la cuenta de Google está vinculada |

#### 8.9 Apariencia

| Opción | Descripción |
|---|---|
| Tema (Claro/Oscuro) | Toggle manual + detección automática del sistema |
| Preferencia del sistema | Toggle para seguir la preferencia del sistema operativo |
| Reducir animaciones | Toggle para usuarios con sensibilidad al movimiento (respects `prefers-reduced-motion`) |

#### 8.10 Notificaciones

| Opción | Descripción |
|---|---|
| Recordatorios de tratamientos | Toggle on/off |
| Hitos de reproducción | Toggle on/off |
| Alertas generales | Toggle on/off |
| Horas de silencio | Configurar rango de horas sin notificaciones |

#### 8.11 Datos y Almacenamiento

| Opción | Descripción |
|---|---|
| Resumen de uso de almacenamiento | Muestra datos usados (texto, imágenes) |
| Limpiar caché | Libera caché de la app |
| Borrar todos los datos | Reset completo (requiere confirmación de seguridad) |
| Gestionar imágenes subidas | Ver y eliminar imágenes de Vercel Blob |

---

## 14. Módulo 9: Licencia

### Modelo de licencia (v4.7.0 — freemium real)

| Aspecto | Detalle |
|---|---|
| **Modelo** | Freemium real: Free para siempre con límites · Pro anual ilimitado |
| **Precios Pro (v4.8.0)** | 4 USD/año al cambio: **4 qUSD** (QvaPay) · **200 ⭐** (Telegram, in-app 100 ⭐ ≈ $1.99) · **1000 CUP/año** (manual) — fuente única `src/lib/pricing.ts` |
| **Plan Free** | 8 palomas · 2 reproducciones · 2 tratamientos · 2 capturas · 2 transacciones · 2 publicaciones del mercado (fuente única: `src/lib/freemium.ts`) |
| **Funciones Pro** | Estadísticas avanzadas · exportar/importar respaldo |
| **Filosofía de límites** | Solo se verifica la CREACIÓN (editar/borrar siempre libre); cuentan los registros NO eliminados; superar el límite no borra nada |
| **Backend** | Next.js API Routes + Prisma · guards: `requireFreeTierQuota` (402 FREE_LIMIT_REACHED) y `requireProFeature` (402 PRO_FEATURE_REQUIRED) |
| **Plan Pro** | Licencia activa no vencida (`userHasActivePremium` — SIN trial desde v4.7.0) |
| **Generación** | Clave alfanumérica de 16 caracteres |
| **Algoritmo** | JWT HMAC-SHA256 para sesiones web |

### Formato de Licencia

- Código alfanumérico de 16 caracteres.
- Almacenado en el modelo `License` con `licenseKey @unique`.
- Incluye huella digital del dispositivo (`deviceFingerprint`) para detección de duplicados.
- Fecha de expiración (`expiresAt`) calculada al activar (+1 año).
- Tipos: QVAPAY (factura), STARS (Telegram Stars), MANUAL (admin), GIFT (clave de regalo).

### Flujo de Licencia

```
1. El usuario ingresa la clave de licencia en la app (método GIFT).
2. La app envía la clave al endpoint POST /api/license/validate.
3. El backend valida en PostgreSQL:
   a. ¿La clave existe? (license.findUnique)
   b. ¿Está activa (isActive=true)?
   c. ¿No ha expirado (expiresAt > now)?
   d. ¿No está vinculada a otro usuario? (userId null o igual)
   e. ¿No está vinculada a otro dispositivo? (deviceFingerprint)
4. Si válida → se activa por 1 año, se vincula al usuario y dispositivo.
5. Si inválida/expirada → se muestra mensaje solicitando compra.
6. v4.7.0 (freemium): sin clave, el plan Free es el estado base de toda
   cuenta — gratis para siempre con las cuotas de src/lib/freemium.ts
   (GET /api/license/status responde plan/limits/usage).
```

### Flujo de Activación MANUAL automatizado (v4.5.0)

Circuito end-to-end contra el bot, pensado para usuarios en Cuba (transferencia bancaria en CUP). NO depende de `users.telegramId` (nulo para identidades QvaPay/email — causa raíz del bug «Telegram ID: null» del 27-11-2026):

```
1. El usuario pide la «Solicitud Directa» en Licencia →
   POST /api/license/request registra LicenseRequest con:
   - requestCode LQ-XXXXX (único, alfabeto sin 0/O/1/I/L)
   - contactTelegramId (initData FIRMADA del webview, cabecera
     X-Telegram-Contact-Data — SOLO metadato de contacto; la
     identidad de la sesión sigue siendo el JWT o initData clásica)
   - priceCup (equivalencia CUP fijada al solicitar)
2. El bot envía al USUARIO la tarjeta bancaria (env vars
   MANUAL_PAYMENT_CARD/MOBILE/HOLDER/BANK/PRICE_CUP) con los pasos
   del pago. MOBILE = «móvil a confirmar» de la transferencia
   (Transfermóvil, Cuba); titular/banco/móvil son opcionales: la
   línea solo aparece si la variable está configurada.
3. El bot notifica al ADMIN con identidad completa + botones
   inline ✅/❌ (callback lic:approve|reject:LQ-XXXXX, solo admin).
4. El usuario paga y envía la CAPTURA como foto al bot → el webhook
   localiza su solicitud PENDING MANUAL (por contactTelegramId O
   telegramId histórico), guarda proofFileId/proofReceivedAt y
   reenvía la foto al admin (forwardMessage) con el contexto.
5. El admin aprueba: botón ✅ o /activar LQ-XXXXX (también acepta
   telegramId histórico y userId) → activateLicense(MANUAL) + aviso
   al usuario por su canal real (telegramId ?? contactTelegramId).
   /rechazar LQ-XXXXX rechaza; /solicitudes lista los pendientes.
```

Sin `MANUAL_PAYMENT_CARD` configurada el flujo degrada con elegancia (el bot pide esperar al admin — nunca rompe). En producción (Vercel) están configuradas desde v4.5.2: `MANUAL_PAYMENT_CARD` (tarjeta real del dueño) y `MANUAL_PAYMENT_MOBILE` (móvil a confirmar) para production/preview/development; `MANUAL_PAYMENT_HOLDER`, `MANUAL_PAYMENT_BANK` y `MANUAL_PAYMENT_PRICE_CUP` siguen pendientes de definir por el dueño.

### Huella Digital del Dispositivo

- Generada a partir de `User-Agent` + `sec-ch-ua-platform` del navegador.
- Codificada en base64 y almacenada en `License.deviceFingerprint`.
- Permite máximo 1 dispositivo por licencia activa (ampliable a 2 si se requiere).

---

## 15. Esquema de Base de Datos (Prisma)

> **CRÍTICO**: La tabla `PigeonProfileHistory` NUNCA debe tener registros eliminados. Implementar a nivel de base de datos con `onDelete: Restrict` o mediante lógica de aplicación que solo hace INSERT, nunca DELETE ni UPDATE sobre registros existentes.

### Esquema Completo

```prisma
// prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ============================================
// MODELO DE USUARIO (DUEÑO DEL PALOMAR)
// ============================================
model User {
  id            String    @id @default(cuid())
  telegramId    String    @unique                         // ID de Telegram del usuario
  username      String                                     // Nombre del usuario (requerido)
  loftName      String?                                    // Nombre del palomar (opcional)
  loftPhoto     String?                                    // URL de la foto del palomar (Vercel Blob)
  location      String?                                    // Ubicación del palomar
  googleEmail   String?                                    // Email de Google vinculado
  googleToken   String?                                    // Token de Google para sincronización
  isDarkMode    Boolean   @default(false)                  // Preferencia de tema
  reducedMotion Boolean   @default(false)                  // Preferencia de animaciones
  tipsCompleted Boolean   @default(false)                  // Si completó los tips iniciales
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  // Relaciones
  pigeons           Pigeon[]
  breedings         Breeding[]
  treatments        Treatment[]
  treatmentPigeons  TreatmentPigeon[]
  captures          Capture[]
  transactions      Transaction[]
  notifications     Notification[]
  licenses          License[]
  configurableLists ConfigurableList[]

  @@map("users")
}

// ============================================
// MODELO DE PALOMA
// ============================================
model Pigeon {
  id              String       @id @default(cuid())
  userId          String
  name            String                                   // Nombre de la paloma (requerido)
  color           String                                   // Color (requerido)
  breed           String?                                  // Raza (opcional)
  sex             Sex          @default(UNDEFINED)          // Sexo
  birthDate       DateTime?                                // Fecha de nacimiento
  role            PigeonRole   @default(UNDEFINED)          // Rol
  motherId        String?                                  // ID de la madre
  fatherId        String?                                  // ID del padre
  photo           String?                                  // URL de la foto
  observations    String?                                  // Observaciones
  status          PigeonStatus @default(ACTIVE)             // Estado activo/inactivo
  bajaType        BajaType?                                 // Tipo de baja (si aplica)
  bajaDate        DateTime?                                // Fecha de baja
  bajaReason      String?                                  // Motivo/observaciones de la baja
  birthBreedingId String?                                  // ID de la reproducción que produjo esta paloma
  colorEditableAt DateTime?                                // Fecha a partir de la cual el color es editable (nacimiento + 15 días)
  sexEditableAt   DateTime?                                // Fecha a partir de la cual el sexo es editable (nacimiento + 90 días)
  roleEditableAt  DateTime?                                // Fecha a partir de la cual el rol es editable (nacimiento + 90 días)
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  // Relaciones
  user            User                  @relation(fields: [userId], references: [id])
  mother          Pigeon?               @relation("MotherChild", fields: [motherId], references: [id])
  father          Pigeon?               @relation("FatherChild", fields: [fatherId], references: [id])
  children        Pigeon[]              @relation("MotherChild")
  sons            Pigeon[]              @relation("FatherChild")
  birthBreeding   Breeding?             @relation(fields: [birthBreedingId], references: [id])
  maleBreedings   Breeding[]            @relation("MaleBreeding")
  femaleBreedings Breeding[]            @relation("FemaleBreeding")
  maleFosterBreedings  Breeding[]       @relation("MaleFosterBreeding")
  femaleFosterBreedings Breeding[]      @relation("FemaleFosterBreeding")
  treatmentPigeons    TreatmentPigeon[]
  captures           Capture[]           @relation("Capturer")
  profileHistory      PigeonProfileHistory[]

  @@index([userId])
  @@index([status])
  @@index([role])
  @@index([sex])
  @@map("pigeons")
}

// Enumeraciones
enum Sex {
  MALE        // Macho
  FEMALE      // Hembra
  UNDEFINED   // Sin Definir
}

enum PigeonRole {
  SEDUCTOR        // Seductor(a) — se acondiciona según sexo
  REPRODUCTOR     // Reproductor(a) — se acondiciona según sexo
  CORREDOR        // Corredor(a) — se acondiciona según sexo
  CAPTURE         // Captura
  CHICK           // Pichón
  UNDEFINED       // Sin Definir
}

enum PigeonStatus {
  ACTIVE    // Activo
  INACTIVE  // Inactivo (baja)
}

enum BajaType {
  DEATH   // Muerte
  LOSS    // Pérdida
  SALE    // Venta
}

// ============================================
// MODELO DE REPRODUCCIÓN
// ============================================
model Breeding {
  id              String         @id @default(cuid())
  userId          String
  maleId          String                              // Paloma macho
  femaleId        String                              // Paloma hembra
  firstEggDate    DateTime?                            // Fecha del primer huevo
  secondEggDate   DateTime?                            // Fecha del segundo huevo
  expectedHatchDate DateTime?                          // Fecha esperada de eclosión (auto-calculada)
  useFosters      Boolean      @default(false)         // ¿Usar corredores?
  fosterMaleId    String?                             // Macho corredor
  fosterFemaleId  String?                             // Hembra corredora
  state           BreedingState @default(CROSS_REGISTERED)
  notes           String?
  failedReason    String?                             // Motivo si fallida
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt

  // Relaciones
  user            User              @relation(fields: [userId], references: [id])
  male            Pigeon            @relation("MaleBreeding", fields: [maleId], references: [id])
  female          Pigeon            @relation("FemaleBreeding", fields: [femaleId], references: [id])
  fosterMale      Pigeon?           @relation("MaleFosterBreeding", fields: [fosterMaleId], references: [id])
  fosterFemale    Pigeon?           @relation("FemaleFosterBreeding", fields: [fosterFemaleId], references: [id])
  chicks          Pigeon[]          @relation("BirthBreeding")

  @@index([userId])
  @@index([state])
  @@index([maleId])
  @@index([femaleId])
  @@map("breedings")
}

enum BreedingState {
  CROSS_REGISTERED   // Cruce Registrado
  EGGS_LAID          // Huevos Puestos
  INCUBATING         // Incubando
  CHICKS_BORN        // Pichones Nacidos
  COMPLETED          // Completada
  FAILED             // Fallida
}

// ============================================
// MODELO DE TRATAMIENTO
// ============================================
model Treatment {
  id              String          @id @default(cuid())
  userId          String
  disease         String                             // Enfermedad/condición
  medication      String                             // Medicamento
  dosage          String                             // Dosis
  frequency       String                             // Frecuencia (diario, cada 12h, etc.)
  startDate       DateTime                           // Fecha de inicio
  endDate         DateTime                           // Fecha de fin
  duration        Int                               // Duración en días (auto-calculada)
  veterinarian    String?                            // Veterinario
  observations    String?
  isAllLoft       Boolean      @default(false)       // ¿Tratar todo el palomar?
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  // Relaciones
  user            User              @relation(fields: [userId], references: [id])
  treatmentPigeons TreatmentPigeon[]
  plans           TreatmentPlan[]

  @@index([userId])
  @@index([startDate])
  @@index([endDate])
  @@map("treatments")
}

// ============================================
// MODELO INTERMEDIOS: TRATAMIENTO-PALOMA (Muchos a Muchos)
// ============================================
model TreatmentPigeon {
  id           String    @id @default(cuid())
  treatmentId  String
  pigeonId     String
  createdAt    DateTime  @default(now())

  // Relaciones
  treatment    Treatment @relation(fields: [treatmentId], references: [id], onDelete: Cascade)
  pigeon       Pigeon    @relation(fields: [pigeonId], references: [id], onDelete: Cascade)

  @@unique([treatmentId, pigeonId])  // Prevenir duplicados
  @@index([treatmentId])
  @@index([pigeonId])
  @@map("treatment_pigeons")
}

// ============================================
// MODELO DE PLAN DE TRATAMIENTO (Notificaciones programadas)
// ============================================
model TreatmentPlan {
  id            String    @id @default(cuid())
  treatmentId   String
  plannedDate   DateTime                         // Fecha programada
  plannedTime   String?                          // Hora programada (HH:mm)
  type          PlanType                         // Tipo de notificación
  status        PlanStatus @default(PENDING)      // Estado del plan
  sentAt        DateTime?                        // Cuándo se envió
  createdAt     DateTime  @default(now())

  // Relaciones
  treatment     Treatment @relation(fields: [treatmentId], references: [id], onDelete: Cascade)

  @@index([treatmentId])
  @@index([plannedDate])
  @@index([status])
  @@map("treatment_plans")
}

enum PlanType {
  START_REMINDER       // Recordatorio de inicio
  DAILY_REMINDER       // Recordatorio diario de dosis
  END_NOTIFICATION     // Notificación de fin
  MISSED_ALERT         // Alerta de dosis omitida
}

enum PlanStatus {
  PENDING    // Pendiente
  SENT       // Enviada
  FAILED     // Fallida al enviar
  CANCELLED  // Cancelada
}

// ============================================
// MODELO DE CAPTURA
// ============================================
model Capture {
  id                  String    @id @default(cuid())
  userId              String
  capturerPigeonId    String                         // Paloma que realizó la captura
  capturedName        String                         // Nombre de la paloma capturada
  ringNumber          String?                        // Número de anilla
  capturedColor       String                         // Color
  capturedSex         Sex      @default(UNDEFINED)   // Sexo
  capturedBreed       String?                        // Raza
  captureDate         DateTime                       // Fecha de captura
  captureTime         String?                        // Hora de captura
  weatherConditions   String?                        // Condiciones climáticas
  observations        String?                        // Observaciones
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt

  // Relaciones
  user                User      @relation(fields: [userId], references: [id])
  capturerPigeon      Pigeon    @relation("Capturer", fields: [capturerPigeonId], references: [id])

  @@index([userId])
  @@index([capturerPigeonId])
  @@index([captureDate])
  @@map("captures")
}

// ============================================
// MODELO DE TRANSACCIÓN (Compra/Venta)
// ============================================
model Transaction {
  id              String          @id @default(cuid())
  userId          String
  type            TransactionType                   // Compra o Venta
  itemType        ItemType                           // Paloma o Artículo
  // Si es paloma
  pigeonId        String?                            // Referencia a la paloma (venta de paloma existente)
  pigeonName      String?                            // Nombre de la paloma (compra de nueva paloma)
  pigeonColor     String?                            // Color (compra)
  pigeonSex       Sex?                               // Sexo (compra)
  pigeonRole      PigeonRole?                        // Rol (compra)
  pigeonBirthDate DateTime?                          // Fecha nacimiento (compra)
  pigeonPhoto     String?                            // Foto (compra)
  pigeonObservations String?                         // Observaciones (compra)
  // Si es artículo
  articleName     String?                            // Nombre del artículo
  articleCategory String?                            // Categoría del artículo
  articleDescription String?                         // Descripción (compra)
  // Campos comunes
  value           Decimal     @db.Decimal(10, 2)    // Valor monetario
  contact         String?                            // Contacto (vendedor/comprador)
  observations    String?                            // Observaciones adicionales
  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt

  // Relaciones
  user            User        @relation(fields: [userId], references: [id])
  pigeon          Pigeon?     @relation(fields: [pigeonId], references: [id])

  @@index([userId])
  @@index([type])
  @@index([itemType])
  @@index([createdAt])
  @@map("transactions")
}

enum TransactionType {
  PURCHASE  // Compra
  SALE      // Venta
}

enum ItemType {
  PIGEON    // Paloma
  ARTICLE   // Artículo
}

// ============================================
// MODELO DE NOTIFICACIÓN
// ============================================
model Notification {
  id            String         @id @default(cuid())
  userId        String
  type          NotificationType
  title         String                            // Título de la notificación
  body          String                            // Cuerpo del mensaje
  actionUrl     String?                           // Deep link a módulo/paloma relevante
  relatedId     String?                           // ID del recurso relacionado (paloma, reproducción, etc.)
  scheduledAt   DateTime?                         // Fecha programada de envío
  sentAt        DateTime?                         // Fecha de envío efectivo
  status        NotificationStatus @default(PENDING)
  createdAt     DateTime       @default(now())

  // Relaciones
  user          User           @relation(fields: [userId], references: [id])

  @@index([userId])
  @@index([status])
  @@index([scheduledAt])
  @@map("notifications")
}

enum NotificationType {
  BREEDING_EGG           // Huevos puestos
  BREEDING_HATCH         // Posible eclosión
  BREEDING_BAND          // Recordatorio de anillado
  BREEDING_COLOR         // Color asignable
  BREEDING_SEX           // Sexo determinable
  BREEDING_COMPLETE      // Reproducción completada
  TREATMENT_START        // Inicio de tratamiento
  TREATMENT_DAILY        // Dosis diaria
  TREATMENT_END          // Fin de tratamiento
  TREATMENT_MISSED       // Dosis omitida
  GENERAL                // Notificación general
}

enum NotificationStatus {
  PENDING    // Pendiente de envío
  SENT       // Enviada
  FAILED     // Fallida
  CANCELLED  // Cancelada
}

// ============================================
// MODELO DE LICENCIA
// ============================================
model License {
  id              String      @id @default(cuid())
  userId          String?     // Puede ser nulo si no está vinculada a un usuario aún
  licenseKey      String      @unique             // Clave de licencia de 16 caracteres
  deviceFingerprint String?                        // Huella del dispositivo
  isActive        Boolean     @default(true)       // ¿Licencia activa?
  expiresAt       DateTime                        // Fecha de expiración
  activatedAt     DateTime    @default(now())      // Fecha de activación
  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt

  // Relaciones
  user            User?      @relation(fields: [userId], references: [id])

  @@index([licenseKey])
  @@index([isActive])
  @@map("licenses")
}

// ============================================
// MODELO DE LISTAS CONFIGURABLES
// ============================================
model ConfigurableList {
  id        String   @id @default(cuid())
  userId    String
  listType  ListType                        // Tipo de lista
  value     String                          // Valor del item
  sortOrder Int      @default(0)             // Orden de visualización
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  // Relaciones
  user      User     @relation(fields: [userId], references: [id])

  @@unique([userId, listType, value])       // Sin duplicados por usuario y tipo
  @@index([userId])
  @@index([listType])
  @@map("configurable_lists")
}

enum ListType {
  PIGEON_COLORS        // Colores de palomas
  PIGEON_BREEDS        // Razas de palomas
  CUSTOM_ROLES         // Roles personalizados
  WEATHER_CONDITIONS   // Condiciones climáticas
  ARTICLE_CATEGORIES   // Categorías de artículos
  DISEASES             // Enfermedades personalizadas
  MEDICATIONS          // Medicamentos personalizados
}

// ============================================
// MODELO DE HISTORIAL DEL PERFIL DE PALOMA
// CRÍTICO: LOS REGISTROS NUNCA SE ELIMINAN
// ============================================
model PigeonProfileHistory {
  id          String                @id @default(cuid())
  pigeonId    String
  module      ProfileHistoryModule   // Módulo de origen
  action      ProfileHistoryAction   // Tipo de acción
  summary     String                 // Resumen legible del evento
  metadata    Json?                  // Datos adicionales (JSON flexible)
  relatedId   String?                // ID del registro relacionado en el módulo de origen
  createdAt   DateTime              @default(now()) @immutable  // Fecha inmutable

  // Relaciones
  pigeon      Pigeon                @relation(fields: [pigeonId], references: [id], onDelete: Cascade)

  @@index([pigeonId])
  @@index([module])
  @@index([createdAt])
  @@map("pigeon_profile_history")
}

enum ProfileHistoryModule {
  GENERAL       // Datos generales editados
  BREEDING      // Reproducción
  TREATMENT     // Tratamiento médico
  CAPTURE       // Captura
  BAJA          // Registro de baja
  REACTIVATION  // Reactivación de paloma perdida
  PURCHASE      // Compra
  SALE          // Venta
}

enum ProfileHistoryAction {
  CREATED       // Registro creado
  UPDATED       // Registro modificado
  DELETED       // Registro eliminado (en módulo origen, NO aquí)
  BAJA_DEATH    // Baja por muerte
  BAJA_LOSS     // Baja por pérdida
  BAJA_SALE     // Baja por venta
  RECOVERED     // Paloma recuperada
  BORN          // Pichón nacido (vía reproducción)
}

// ============================================
// MODELO DE ESTADÍSTICAS MENSUALES (SNAPSHOT)
// Para datos históricos de estadísticas
// ============================================
model MonthlyStatistics {
  id                String    @id @default(cuid())
  userId            String
  year              Int
  month             Int       // 1-12
  totalPigeons      Int       @default(0)
  activePigeons     Int       @default(0)
  inactivePigeons   Int       @default(0)
  totalCaptures     Int       @default(0)
  totalBreeding     Int       @default(0)
  completedBreeding Int       @default(0)
  totalTreatments   Int       @default(0)
  totalIncome       Decimal   @default(0) @db.Decimal(12, 2)
  totalExpenses     Decimal   @default(0) @db.Decimal(12, 2)
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt

  // Relaciones
  user              User      @relation(fields: [userId], references: [id])

  @@unique([userId, year, month])  // Solo un registro por usuario/mes/año
  @@index([userId])
  @@index([year])
  @@index([month])
  @@map("monthly_statistics")
}
```

### Relaciones Principales

```
User (1) ──── (N) Pigeon
User (1) ──── (N) Breeding
User (1) ──── (N) Treatment
User (1) ──── (N) Capture
User (1) ──── (N) Transaction
User (1) ──── (N) Notification
User (1) ──── (N) License
User (1) ──── (N) ConfigurableList
User (1) ──── (N) MonthlyStatistics

Pigeon (1) ──── (N) Breeding (como macho)
Pigeon (1) ──── (N) Breeding (como hembra)
Pigeon (1) ──── (N) Breeding (como corredor macho)
Pigeon (1) ──── (N) Breeding (como corredora hembra)
Pigeon (1) ──── (N) Breeding (como pichón nacido)

Treatment (N) ── (M) Pigeon (vía TreatmentPigeon)
Treatment (1) ── (N) TreatmentPlan

Pigeon (1) ──── (N) Capture (como captor)
Pigeon (1) ──── (N) Transaction (como paloma vendida)

Pigeon (1) ──── (N) PigeonProfileHistory (CRÍTICO: nunca se elimina)
```

---

## 16. Rutas API

Todas las rutas están bajo `/api/` y usan Next.js App Router API Routes.

### 16.1 Autenticación (v4.6.0 — exclusiva por plataforma)

Métodos de autenticación por plataforma:

| Plataforma | Métodos |
|---|---|
| Web / PWA / APK | Telegram (código confirmado en el bot) o Google (Gmail) |
| Mini-app de Telegram | Solo Telegram (initData firmada) |
| Mini-app de QvaPay | Solo QvaPay (init_data firmado) |

| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/api/auth/telegram` | Login MiniApp Telegram: valida `initData`, crea/actualiza usuario (pública, valida firma internamente). v4.8.1: validación centralizada en `lib/telegram-initdata` (ventana 7 días + multi-token) y el 401 incluye `reason` (`expired`/`invalid-signature`/`no-user`) — el cliente muestra la guía correcta por causa |
| `POST` | `/api/auth/telegram-link/start` | Login web/APK con Telegram (v4.6.0): genera código de 6 chars (10 min) + deep link `t.me/<bot>?start=web-<code>`; el username del bot se resuelve con getMe cacheado (rate-limit 5/10 min por IP) |
| `GET` | `/api/auth/telegram-link/status?code=` | Polling del login web: `pending`/`expired`/`invalid`/`linked` — entrega el JWT de 30 días UNA sola vez (gate deleteMany) (rate-limit 240/10 min por IP) |
| `POST` | `/api/auth/google` | Inicia el flujo Google GIS (redirect) → callback entrega el JWT por hash |
| `GET` | `/api/auth/google/callback` | Callback OAuth de Google → JWT de 30 días |
| `POST` | `/api/auth/qvapay` | Login mini-app QvaPay: valida `init_data` firmado → JWT de 30 días |
| `POST` | `/api/auth/setup` | Actualiza perfil del usuario autenticado (auth requerida + rate-limit 5/h por IP) |
| `GET` | `/api/auth/user` | Datos del usuario autenticado (auth requerida) |
| `GET` | `/api/auth/admin-check` | Devuelve `{isAdmin}` (auth) |
| `GET` | `/api/auth/desktop/session` | Revalida JWT (Bearer) |
| `POST` | `/api/auth/revoke-tokens` | Bump de `tokenVersion`: revoca todas las sesiones JWT |

Retirados en v4.6.0: `/api/auth/qvapay-link/*` (login web con QvaPay),
`/api/auth/email/*` y los códigos de escritorio de 6 dígitos (v4.2.0).

El bot confirma el login web por el webhook
(`/start web-<code>` → botón «✅ Conceder acceso» → callback
`weblogin:<code>`; candado atómico en `telegram_link_codes`).

### 16.2 Palomas (Mi Palomar)

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/pigeons` | Lista todas las palomas (filtros: status, role, sex, search) |
| `POST` | `/api/pigeons` | Crea una nueva paloma (auth) |
| `GET` | `/api/pigeons/[id]` | Detalle de una paloma |
| `PUT` | `/api/pigeons/[id]` | Actualiza datos (respeta restricciones de edad) |
| `DELETE` | `/api/pigeons/[id]` | Elimina paloma (soft delete — marca como inactiva) |
| `GET` | `/api/pigeons/eligible?sex=` | Palomas elegibles para cruce según sexo |
| `POST` | `/api/pigeons/[id]/baja` | Registra baja (DEATH/LOSS/SALE) |
| `POST` | `/api/pigeons/[id]/recover` | Recupera paloma dada de baja (solo LOSS) |
| `GET` | `/api/pigeons/[id]/profile-history` | Historial completo del perfil (permanente) |
| `GET` | `/api/pigeons/[id]/breedings` | Reproducciones de la paloma |
| `GET` | `/api/pigeons/[id]/treatments` | Tratamientos de la paloma |
| `GET` | `/api/pigeons/[id]/captures` | Capturas de la paloma (como captora y como capturada) |

### 16.3 Reproducción

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/breedings` | Lista todas las reproducciones (con filtro por estado) |
| `POST` | `/api/breedings` | Crea reproducción (valida sexos, duplicados, corredores) |
| `GET` | `/api/breedings/[id]` | Detalle de una reproducción |
| `PUT` | `/api/breedings/[id]` | Actualiza datos de una reproducción |
| `DELETE` | `/api/breedings/[id]` | Marca reproducción como fallida |
| `PATCH` | `/api/breedings/[id]/state` | Máquina de estados de la reproducción |
| `POST` | `/api/breedings/[id]/register-chick` | Registra nacimiento de pichón(es) |

### 16.4 Tratamientos Médicos

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/treatments` | Lista todos los tratamientos (con filtros) |
| `POST` | `/api/treatments` | Crea tratamiento (+ planes y notificaciones) |
| `GET` | `/api/treatments/[id]` | Detalle de un tratamiento |
| `PUT` | `/api/treatments/[id]` | Actualiza datos de un tratamiento |
| `PATCH` | `/api/treatments/[id]` | Marca tratamiento como completado |
| `POST` | `/api/treatments/[id]/pigeons` | Añade paloma al tratamiento |
| `DELETE` | `/api/treatments/[id]/pigeons` | Quita paloma del tratamiento |
| `GET` | `/api/treatments/calendar?month=YYYY-MM` | Datos del calendario de tratamientos (por mes) |
| `GET` | `/api/treatments/medical-knowledge` | Base médica estática (enfermedades y medicamentos) |

### 16.5 Capturas

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/captures` | Lista todas las capturas (con filtros) |
| `POST` | `/api/captures` | Crea captura (auto-crea paloma con rol CAPTURA) |
| `GET` | `/api/captures/[id]` | Detalle de una captura |
| `PUT` | `/api/captures/[id]` | Actualiza datos de una captura |
| `DELETE` | `/api/captures/[id]` | Elimina una captura |
| `GET` | `/api/captures/by-pigeon?pigeonId=` | Capturas por paloma captora + estadísticas |

### 16.6 Transacciones (Compra Venta)

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/transactions` | Lista todas las transacciones (con filtros) |
| `POST` | `/api/transactions` | Crea transacción (compra → crea paloma; venta → registra baja) |
| `GET` | `/api/transactions/[id]` | Detalle de una transacción |
| `PUT` | `/api/transactions/[id]` | Actualiza datos de una transacción |
| `DELETE` | `/api/transactions/[id]` | Elimina una transacción |
| `GET` | `/api/transactions/summary?period=month|year|all` | Resumen financiero (ingresos, gastos, neto) |

### 16.7 Estadísticas y Dashboard

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/statistics` | TODOS los módulos en un endpoint (incluye `financialStats.monthlyTrend` de los últimos 6 meses) |
| `GET` | `/api/statistics/monthly-snapshot` | Cron: snapshot mensual (Bearer CRON_SECRET) |
| `GET` | `/api/dashboard/stats` | Contadores del dashboard |

### 16.8 Plataforma Social

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/competitions` | Lista todas las competiciones (global); `POST` solo ADMIN |
| `GET` | `/api/competitions/[id]` | Detalle de una competición |
| `PUT` | `/api/competitions/[id]` | Actualiza competición (solo ADMIN) |
| `DELETE` | `/api/competitions/[id]` | Elimina competición (solo ADMIN) |
| `POST` | `/api/competitions/[id]/results` | Sube resultados y asigna puntos (ADMIN) |
| `GET` | `/api/market` | Lista el mercado común |
| `POST` | `/api/market` | Publica anuncio en el mercado común |
| `GET` | `/api/market/[id]` | Detalle de un anuncio |
| `PUT` | `/api/market/[id]` | Actualiza anuncio |
| `PATCH` | `/api/market/[id]` | Marca como vendido/cancelado |
| `DELETE` | `/api/market/[id]` | Elimina anuncio |
| `GET` | `/api/points` | Puntos + historial + progreso de canje |
| `GET` | `/api/rankings?period=week|month|year|all` | Rankings de capturas |
| `POST` | `/api/rankings/award` | Premia al top 3 (ADMIN) |

### 16.9 Notificaciones

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/notifications?limit=&status=` | Lista notificaciones del usuario |
| `PATCH` | `/api/notifications` | Limpia el feed: body `{ action: 'clear-sent' }` elimina las SENT/FAILED/CANCELLED |
| `GET` | `/api/notifications/process-pending` | Cron diario 12:00 (Bearer CRON_SECRET) |

### 16.10 Configuración

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/configurable-lists?type=` | Items de una lista configurable (types: colors, breeds, roles, weather, categories, diseases, medications) |
| `POST` | `/api/configurable-lists?type=` | Agrega item a una lista configurable |
| `DELETE` | `/api/configurable-lists?type=&id=` | Elimina item de una lista configurable |
| `GET` | `/api/settings/profile` | Obtiene datos del perfil del usuario/palomar |
| `PUT` | `/api/settings/profile` | Actualiza datos del perfil |
| `POST` | `/api/settings/export` | Backup completo en JSON |
| `POST` | `/api/settings/import` | Importa backup desde JSON |
| `POST` | `/api/settings/reset` | Borra todos los datos (body `{ confirm: "RESET" }`) |

### 16.11 Licencia y Admin

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/license/status` | Estado de la licencia + trial |
| `POST` | `/api/license/validate` | Valida/activa clave de licencia (rate-limit 10/15min) |
| `POST` | `/api/license/request` | Solicitud manual (v4.5.0: código LQ-XXXXX + canal de contacto + tarjeta bancaria automática al usuario) |
| `POST` | `/api/license/approve` | Aprueba/rechaza solicitud (ADMIN, requiere clave de licencia) |
| `POST` | `/api/license/stars-payment` | Crea factura Telegram Stars (500 XTR) |
| `GET` | `/api/admin/stats` | Métricas globales (ADMIN) |
| `POST` | `/api/webhooks/telegram` | Webhook del bot: pagos Stars (valida importe 500 XTR + payload JSON), fotos de comprobante (v4.5.0: guarda proof + reenvía al admin), callbacks de botones ✅/❌ y comandos admin `/activar [LQ-XXXXX|telegramId|userId]`, `/rechazar [LQ-XXXXX]`, `/solicitudes` (requiere header `X-Telegram-Bot-Api-Secret-Token`) |

### 16.12 Subida de Archivos

| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/api/upload` | Sube imagen (data URL base64) a Cloudinary, carpeta `palomagest` (auth + rate-limit 30/10min) |
| `DELETE` | `/api/upload?url=` | Elimina imagen de Cloudinary (solo carpeta `palomagest`) |

### 16.13 Utilidades

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api` | Health check (hello world) |
| `GET` | `/api/version` | Versión compilada + changelog (para el UpdateDialog) |
| `POST` | `/api/seed` | Siembra listas configurables iniciales (auth) |

**Nota:** la autenticación se realiza vía `extractUserId()` (JWT Bearer para web/APK o `X-Telegram-Init-Data` para Telegram MiniApp) en cada ruta que la requiera. No existe middleware global. v4.8.1: la initData se valida con `lib/telegram-initdata` (ventana de 7 días — los webviews vivos de Telegram envejecen el auth_date — y multi-token `TELEGRAM_BOT_TOKEN`/`_ALT`); el usuario se extrae de los parámetros firmados, NUNCA del retorno de `validate()` de la lib (retorna `undefined` cuando la firma es válida).

---

## 17. Sistema de Notificaciones

### Arquitectura

El sistema de notificaciones funciona mediante **jobs en segundo plano** que se procesan periódicamente. En Vercel (serverless), esto se implementa mediante:

1. **Vercel Cron Jobs**: Tarea programada que ejecuta `/api/notifications/process-pending` cada cierto intervalo (ej. cada 15 minutos).
2. **Cola de notificaciones**: Las notificaciones se crean con estado `PENDING` y fecha programada (`scheduledAt`).
3. **Procesamiento**: El cron job consulta notificaciones pendientes cuya `scheduledAt` ≤ ahora, las envía vía Telegram Bot API, y marca como `SENT` o `FAILED`.

### Tipos de Notificaciones

| Tipo | Descripción | Datos adicionales |
|---|---|---|
| `BREEDING_EGG` | Huevos puestos | ID de reproducción, fecha |
| `BREEDING_HATCH` | Posible eclosión | ID de reproducción, fecha esperada |
| `BREEDING_BAND` | Recordatorio de anillado | ID de reproducción, fecha límite |
| `BREEDING_COLOR` | Color asignable | ID de reproducción, ID de pichón |
| `BREEDING_SEX` | Sexo determinable | ID de reproducción, ID de pichón |
| `BREEDING_COMPLETE` | Reproducción completada | ID de reproducción |
| `TREATMENT_START` | Inicio de tratamiento | ID de tratamiento, medicamento |
| `TREATMENT_DAILY` | Dosis diaria | ID de tratamiento, medicamento, dosis |
| `TREATMENT_END` | Fin de tratamiento | ID de tratamiento |
| `TREATMENT_MISSED` | Dosis omitida | ID de tratamiento |
| `GENERAL` | Notificación general | Título, cuerpo personalizado |

### Formato del Mensaje

Cada notificación enviada por Telegram Bot incluye:

- **Título**: Breve y descriptivo.
- **Cuerpo**: Detalle de la notificación.
- **Botón de acción**: Deep link al módulo o perfil relevante (usando `url` button en InlineKeyboard).

Ejemplo:

```json
{
  "chat_id": "TELEGRAM_USER_ID",
  "text": "🔔 *Posible Eclosión*\n\nLa reproducción de *Macho Z* × *Hembra Y* tiene posible eclosión hoy.\n\nFecha esperada: 15/02/2025",
  "parse_mode": "Markdown",
  "reply_markup": {
    "inline_keyboard": [
      [
        {
          "text": "Ver Reproducción",
          "url": "https://t.me/PalomaGestBot/app?startapp=breeding-REPRODUCTION_ID"
        }
      ]
    ]
  }
}
```

### Lógica de Creación Automática de Notificaciones

Cuando se crea o actualiza un registro, se generan notificaciones programadas automáticamente:

1. **Al registrar reproducción con segundo huevo**:
   - Crear notificación `BREEDING_HATCH` para `expectedHatchDate` (huevo + 18 días).

2. **Al registrar nacimiento de pichón(es)**:
   - Crear notificación `BREEDING_BAND` para nacimiento + 6 días.
   - Crear notificación `BREEDING_COLOR` para nacimiento + 15 días.
   - Crear notificación `BREEDING_SEX` para nacimiento + 90 días.

3. **Al crear tratamiento**:
   - Crear notificación `TREATMENT_START` para `startDate`.
   - Crear notificaciones `TREATMENT_DAILY` para cada día entre `startDate` y `endDate`.
   - Crear notificación `TREATMENT_END` para `endDate`.

4. **Verificación de dosis omitidas**:
   - El cron job compara dosis diarias pendientes con la fecha actual. Si hay una dosis del día anterior sin enviar, genera `TREATMENT_MISSED`.

---

## 18. Estructura de Archivos del Proyecto

```
/palomagest/
│
├── prisma/
│   ├── schema.prisma              # Esquema completo de la base de datos
│   ├── seed.ts                    # Datos iniciales (enfermedades, medicamentos, etc.)
│   └── migrations/                # Migraciones de Prisma
│
├── public/
│   ├── icons/                     # Iconos de la app (favicon, PWA icons)
│   └── images/                    # Imágenes estáticas
│
├── src/
│   ├── app/
│   │   ├── layout.tsx             # Layout raíz (proveedores, fuentes, tema)
│   │   ├── page.tsx               # Página de entrada (redirige a splash/dashboard)
│   │   ├── globals.css            # Estilos globales, variables CSS, temas
│   │   │
│   │   ├── (auth)/
│   │   │   ├── splash/
│   │   │   │   └── page.tsx       # Pantalla 1: Splash (bienvenida)
│   │   │   ├── tips/
│   │   │   │   └── page.tsx       # Pantalla 2: Tips interactivos
│   │   │   └── register/
│   │   │       └── page.tsx       # Pantalla 3: Registro de datos
│   │   │
│   │   ├── (app)/
│   │   │   ├── layout.tsx         # Layout de la app (drawer, header)
│   │   │   ├── dashboard/
│   │   │   │   └── page.tsx       # Pantalla 4: Dashboard principal
│   │   │   │
│   │   │   └── modules/
│   │   │       ├── mi-palomar/
│   │   │       │   ├── page.tsx               # Lista de palomas
│   │   │       │   ├── [pigeonId]/
│   │   │       │   │   └── page.tsx           # Perfil de paloma
│   │   │       │   └── components/
│   │   │       │       ├── pigeon-card.tsx
│   │   │       │       ├── pigeon-form.tsx
│   │   │       │       ├── pigeon-profile.tsx
│   │   │       │       ├── pigeon-tabs.tsx
│   │   │       │       ├── genealogy-tree.tsx
│   │   │       │       └── baja-form.tsx
│   │   │       │
│   │   │       ├── reproduccion/
│   │   │       │   ├── page.tsx               # Lista de reproducciones
│   │   │       │   ├── [breedingId]/
│   │   │       │   │   └── page.tsx           # Detalle de reproducción
│   │   │       │   └── components/
│   │   │       │       ├── breeding-card.tsx
│   │   │       │       ├── breeding-form.tsx
│   │   │       │       ├── breeding-timeline.tsx
│   │   │       │       └── foster-fields.tsx
│   │   │       │
│   │   │       ├── tratamientos/
│   │   │       │   ├── page.tsx               # Lista de tratamientos
│   │   │       │   ├── [treatmentId]/
│   │   │       │   │   └── page.tsx           # Detalle de tratamiento
│   │   │       │   └── components/
│   │   │       │       ├── treatment-card.tsx
│   │   │       │       ├── treatment-form.tsx
│   │   │       │       ├── treatment-calendar.tsx
│   │   │       │       └── disease-selector.tsx
│   │   │       │
│   │   │       ├── capturas/
│   │   │       │   ├── page.tsx               # Lista de capturas
│   │   │       │   ├── [captureId]/
│   │   │       │   │   └── page.tsx           # Detalle de captura
│   │   │       │   └── components/
│   │   │       │       ├── capture-card.tsx
│   │   │       │       ├── capture-form.tsx
│   │   │       │       └── capture-detail.tsx
│   │   │       │
│   │   │       ├── competiciones/
│   │   │       │   └── page.tsx               # Pantalla "En Desarrollo"
│   │   │       │
│   │   │       ├── compra-venta/
│   │   │       │   ├── page.tsx               # Lista de transacciones
│   │   │       │   ├── [transactionId]/
│   │   │       │   │   └── page.tsx           # Detalle de transacción
│   │   │       │   └── components/
│   │   │       │       ├── transaction-card.tsx
│   │   │       │       ├── transaction-form.tsx
│   │   │       │       ├── balance-card.tsx
│   │   │       │       └── pigeon-purchase-fields.tsx
│   │   │       │
│   │   │       ├── estadisticas/
│   │   │       │   └── page.tsx               # Estadísticas generales
│   │   │       │
│   │   │       ├── configuracion/
│   │   │       │   └── page.tsx               # Pantalla de configuración
│   │   │       │
│   │   │       └── licencia/
│   │   │           └── page.tsx               # Gestión de licencia
│   │   │
│   │   └── api/
│   │       ├── auth/
│   │       │   ├── validate/route.ts
│   │       │   └── me/route.ts
│   │       ├── pigeons/
│   │       │   ├── route.ts
│   │       │   ├── [id]/
│   │       │   │   ├── route.ts
│   │       │   │   ├── baja/route.ts
│   │       │   │   ├── recover/route.ts
│   │       │   │   ├── profile-history/route.ts
│   │       │   │   ├── genealogy/route.ts
│   │       │   │   └── export-pdf/route.ts
│   │       │   ├── eligible-males/route.ts
│   │       │   └── eligible-females/route.ts
│   │       ├── breeding/
│   │       │   ├── route.ts
│   │       │   ├── [id]/
│   │       │   │   ├── route.ts
│   │       │   │   ├── state/route.ts
│   │       │   │   └── register-chick/route.ts
│   │       │   └── ...
│   │       ├── treatments/
│   │       │   ├── route.ts
│   │       │   ├── [id]/
│   │       │   │   ├── route.ts
│   │       │   │   └── complete/route.ts
│   │       │   ├── calendar/route.ts
│   │       │   ├── diseases/route.ts
│   │       │   └── medications/route.ts
│   │       ├── captures/
│   │       │   ├── route.ts
│   │       │   ├── [id]/route.ts
│   │       │   ├── by-pigeon/[pigeonId]/route.ts
│   │       │   └── statistics/route.ts
│   │       ├── transactions/
│   │       │   ├── route.ts
│   │       │   ├── [id]/route.ts
│   │       │   ├── balance/route.ts
│   │       │   └── summary/route.ts
│   │       ├── statistics/
│   │       │   ├── dashboard/route.ts
│   │       │   ├── loft/route.ts
│   │       │   ├── breeding/route.ts
│   │       │   ├── treatments/route.ts
│   │       │   ├── captures/route.ts
│   │       │   ├── financial/route.ts
│   │       │   └── monthly/[year]/[month]/route.ts
│   │       ├── settings/
│   │       │   ├── profile/route.ts
│   │       │   ├── lists/[listType]/
│   │       │   │   ├── route.ts
│   │       │   │   └── [id]/route.ts
│   │       │   ├── appearance/route.ts
│   │       │   ├── notifications/route.ts
│   │       │   ├── changelog/route.ts
│   │       │   ├── export/json/route.ts
│   │       │   ├── import/json/route.ts
│   │       │   └── reset/route.ts
│   │       ├── license/
│   │       │   ├── validate/route.ts
│   │       │   ├── activate/route.ts
│   │       │   ├── status/route.ts
│   │       │   └── deactivate/route.ts
│   │       ├── notifications/
│   │       │   ├── route.ts
│   │       │   ├── [id]/read/route.ts
│   │       │   ├── read-all/route.ts
│   │       │   └── process-pending/route.ts
│   │       ├── upload/
│   │       │   └── route.ts
│   │       └── export/
│   │           ├── pdf/
│   │           │   ├── loft/route.ts
│   │           │   └── pigeon/[id]/route.ts
│   │           └── excel/
│   │               ├── statistics/route.ts
│   │               └── transactions/route.ts
│   │
│   ├── components/
│   │   ├── ui/                        # Componentes shadcn/ui adaptados
│   │   │   ├── button.tsx
│   │   │   ├── input.tsx
│   │   │   ├── select.tsx
│   │   │   ├── textarea.tsx
│   │   │   ├── card.tsx
│   │   │   ├── dialog.tsx
│   │   │   ├── sheet.tsx
│   │   │   ├── badge.tsx
│   │   │   ├── tabs.tsx
│   │   │   ├── calendar.tsx
│   │   │   ├── switch.tsx
│   │   │   ├── dropdown-menu.tsx
│   │   │   ├── skeleton.tsx
│   │   │   ├── toast.tsx
│   │   │   ├── tooltip.tsx
│   │   │   └── progress.tsx
│   │   │
│   │   ├── layout/
│   │   │   ├── header.tsx              # Barra superior con hamburguesa
│   │   │   ├── drawer.tsx              # Menú lateral (drawer)
│   │   │   ├── drawer-item.tsx         # Item del drawer
│   │   │   ├── bottom-nav.tsx          # Navegación inferior (si se usa)
│   │   │   ├── page-container.tsx      # Contenedor con max-width
│   │   │   └── page-transition.tsx     # Wrapper de transición de página
│   │   │
│   │   ├── forms/
│   │   │   ├── form-field.tsx          # Campo de formulario reutilizable
│   │   │   ├── date-picker.tsx         # Selector de fecha
│   │   │   ├── time-picker.tsx         # Selector de hora
│   │   │   ├── multi-select.tsx        # Selector múltiple
│   │   │   ├── combo-input.tsx         # Dropdown + input libre
│   │   │   ├── photo-upload.tsx        # Subida de fotos
│   │   │   └── search-bar.tsx          # Barra de búsqueda
│   │   │
│   │   ├── cards/
│   │   │   ├── stat-card.tsx           # Tarjeta de estadística
│   │   │   ├── summary-card.tsx        # Tarjeta resumen
│   │   │   ├── activity-card.tsx       # Tarjeta de actividad
│   │   │   └── empty-state.tsx         # Estado vacío
│   │   │
│   │   ├── charts/
│   │   │   ├── line-chart.tsx          # Gráfico de líneas
│   │   │   ├── bar-chart.tsx           # Gráfico de barras
│   │   │   ├── pie-chart.tsx           # Gráfico de dona/pastel
│   │   │   └── chart-container.tsx     # Contenedor de gráfico con título
│   │   │
│   │   └── common/
│   │       ├── loading-spinner.tsx     # Spinner de carga
│   │       ├── loading-screen.tsx      # Pantalla de carga completa
│   │       ├── confirm-dialog.tsx      # Diálogo de confirmación
│   │       ├── error-boundary.tsx      # Capturador de errores
│   │       ├── theme-toggle.tsx        # Toggle de tema claro/oscuro
│   │       ├── ripple-button.tsx       # Botón con efecto ripple
│   │       ├── pull-to-refresh.tsx     # Componente de pull-to-refresh
│   │       └── animated-list.tsx       # Lista con animaciones escalonadas
│   │
│   ├── hooks/
│   │   ├── use-auth.ts                # Hook de autenticación Telegram
│   │   ├── use-pigeons.ts             # Hook para CRUD de palomas
│   │   ├── use-breeding.ts            # Hook para reproducción
│   │   ├── use-treatments.ts          # Hook para tratamientos
│   │   ├── use-captures.ts            # Hook para capturas
│   │   ├── use-transactions.ts        # Hook para transacciones
│   │   ├── use-statistics.ts          # Hook para estadísticas
│   │   ├── use-settings.ts            # Hook para configuración
│   │   ├── use-notifications.ts       # Hook para notificaciones
│   │   ├── use-license.ts             # Hook para licencia
│   │   ├── use-media-query.ts         # Hook para media queries
│   │   ├── use-debounce.ts            # Hook para debounce
│   │   └── use-age-calculator.ts      # Hook para cálculo de edad
│   │
│   ├── lib/
│   │   ├── db.ts                      # Cliente de Prisma (singleton)
│   │   ├── blob.ts                    # Cliente de Vercel Blob
│   │   ├── telegram.ts                # SDK de Telegram
│   │   ├── notifications.ts           # Lógica de notificaciones
│   │   ├── license.ts                 # Lógica de licencias (HMAC)
│   │   ├── pdf-generator.ts           # Generación de PDFs
│   │   ├── excel-generator.ts         # Generación de Excel
│   │   ├── image-compressor.ts        # Compresión de imágenes
│   │   ├── age-calculator.ts          # Cálculo de edad
│   │   ├── breeding-rules.ts          # Reglas de reproducción
│   │   ├── treatment-validator.ts     # Validador de tratamientos (duplicados)
│   │   ├── genealogy.ts               # Lógica del árbol genealógico
│   │   └── utils.ts                   # Utilidades generales (cn, format, etc.)
│   │
│   ├── store/                         # Zustand stores
│   │   ├── auth-store.ts              # Estado de autenticación
│   │   ├── pigeon-store.ts            # Estado de palomas
│   │   ├── ui-store.ts                # Estado de UI (drawer, tema, etc.)
│   │   └── notification-store.ts      # Estado de notificaciones
│   │
│   ├── types/
│   │   ├── index.ts                   # Tipos generales
│   │   ├── pigeon.ts                  # Tipos de paloma
│   │   ├── breeding.ts                # Tipos de reproducción
│   │   ├── treatment.ts               # Tipos de tratamiento
│   │   ├── capture.ts                 # Tipos de captura
│   │   ├── transaction.ts             # Tipos de transacción
│   │   ├── notification.ts            # Tipos de notificación
│   │   ├── settings.ts                # Tipos de configuración
│   │   └── license.ts                 # Tipos de licencia
│   │
│   └── styles/
│       ├── theme.css                  # Variables de tema (claro/oscuro)
│       └── animations.css             # Animaciones globales
│
├── .env.example                       # Variables de entorno de ejemplo
├── .env.local                         # Variables de entorno (gitignored)
├── next.config.js                     # Configuración de Next.js
├── tailwind.config.ts                 # Configuración de Tailwind CSS 4
├── tsconfig.json                      # Configuración de TypeScript
├── package.json                       # Dependencias y scripts
├── vercel.json                        # Configuración de Vercel (cron jobs)
└── README.md                          # Documentación del proyecto
```

### Variables de Entorno (`.env.example`)

```env
# URL de conexión a Neon PostgreSQL
DATABASE_URL="postgresql://usuario:clave@host/database?sslmode=require"

# Token del Bot de Telegram para notificaciones
TELEGRAM_BOT_TOKEN="123456789:ABCDefGHIjklMNOpqrsTUVwxyz"

# Token de Telegram Bot para validar initData
TELEGRAM_BOT_TOKEN_INIT="123456789:ABCDefGHIjklMNOpqrsTUVwxyz"

# URL de la aplicación desplegada
NEXT_PUBLIC_APP_URL="https://palomagest.vercel.app"

# Semilla secreta para JWT de sesiones web
LICENSE_SECRET_SEED="tu-semilla-secreta-muy-segura"

# Cloudinary (subida de imágenes)
CLOUDINARY_CLOUD_NAME="tu-cloud-name"
CLOUDINARY_API_KEY="tu-api-key"
CLOUDINARY_API_SECRET="tu-api-secret"

# Vercel Blob Storage (legacy, opcional)
BLOB_READ_WRITE_TOKEN="vercel_blob_rw_xxxxxxxxxxxx"

# Telegram Bot (webhook + notificaciones)
TELEGRAM_BOT_TOKEN="123456789:ABCDef..."
TELEGRAM_WEBHOOK_SECRET="tu-webhook-secret"
ADMIN_TELEGRAM_ID="123456789"

# Cron job auth (procesa notificaciones pendientes)
CRON_SECRET="tu-cron-secret"

# Statsig (feature flags, opcional)
NEXT_PUBLIC_STATSIG_CLIENT_KEY="client-xxxxx"
```

### Configuración de Vercel (`vercel.json`)

```json
{
  "crons": [
    {
      "path": "/api/notifications/process-pending",
      "schedule": "*/15 * * * *"
    },
    {
      "path": "/api/statistics/monthly-snapshot",
      "schedule": "0 0 1 * *"
    }
  ]
}
```

- Primer cron: Procesa notificaciones pendientes cada 15 minutos.
- Segundo cron: Genera snapshot de estadísticas mensuales el día 1 de cada mes.

---

## 19. Reglas Importantes de Desarrollo

### 19.1 Idioma

| Aspecto | Regla |
|---|---|
| Comentarios de código | **SIEMPRE en español**, bien detallados |
| Comunicación con el usuario | **SIEMPRE en español** |
| Mensajes de error | En español, amigables |
| Nombres de variables/funciones | En inglés (convención estándar) |
| Nombres de archivos | En inglés o kebab-case |
| Strings/UI text | En español |

### 19.2 Consistencia de Diseño

- **TODAS las pantallas** deben sentirse parte de la misma aplicación.
- Usar los mismos componentes base (cards, botones, inputs) en toda la app.
- Mantener coherencia en espaciado, colores, tipografía y sombras.
- Las animaciones deben ser consistentes (misma duración, mismo tipo de easing).

### 19.3 Validación de Datos

- **Validación en el cliente**: Feedback inmediato al usuario.
- **Validación en el servidor**: Verificación final antes de guardar en BD.
- Usar Zod para validación de schemas tanto en cliente como servidor.
- Mensajes de error descriptivos en español.

### 19.4 Manejo de Errores

```tsx
// Ejemplo de manejo de errores amigable
try {
  await guardarPaloma(datos);
  mostrarExito("Paloma registrada correctamente");
} catch (error) {
  if (error instanceof ValidationError) {
    mostrarError(error.mensaje); // Mensaje en español
  } else {
    mostrarError("Ocurrió un error inesperado. Por favor, intenta de nuevo.");
  }
}
```

### 19.5 Estados de Carga

- **CADA operación asíncrona** debe mostrar un estado de carga.
- Usar skeletons para listas y tarjetas.
- Spinner o barra de progreso para formularios.
- No bloquear la interfaz innecesariamente.

### 19.6 Estados Vacíos

- **CADA lista** debe tener un estado vacío con:
  - Ilustración o icono.
  - Mensaje descriptivo en español.
  - Botón de acción (CTA) para agregar el primer item.

```tsx
// Ejemplo de estado vacío
<div className="flex flex-col items-center justify-center py-12">
  <Bird className="w-16 h-16 text-[var(--color-text-secondary)] mb-4" />
  <p className="text-lg font-semibold">No hay palomas registradas</p>
  <p className="text-sm text-[var(--color-text-secondary)] mb-4">
    Agrega tu primera paloma para comenzar
  </p>
  <Button onClick={() => abrirFormulario()}>
    <Plus className="w-4 h-4 mr-2" />
    Agregar Paloma
  </Button>
</div>
```

### 19.7 Diseño Responsivo

- Mobile-first: La app es una Telegram MiniApp.
- Max-width de ~480px para pantallas grandes.
- Touch targets mínimos de 44x44px.
- Scroll horizontal solo cuando sea absolutamente necesario.

### 19.8 Accesibilidad

- Labels en todos los inputs.
- Contraste adecuado (WCAG AA mínimo).
- Touch targets de tamaño adecuado.
- Roles ARIA donde sea necesario.

### 19.9 Optimización de Rendimiento

- **Lazy loading**: Componentes de gráficos, PDFs, etc.
- **Code splitting**: Cada módulo se carga bajo demanda.
- **Image compression**: Comprimir imágenes antes de subirlas a Vercel Blob.
- **Connection pooling**: Neon PostgreSQL usa PgBouncer para connection pooling.
- **Memoización**: React.memo, useMemo, useCallback donde sea apropiado.

### 19.10 Integración con Telegram WebApp API

```tsx
// Ejemplo de integración con Telegram
import { useWebApp } from '@telegram-apps/sdk-react';

function MiComponente() {
  const webApp = useWebApp();

  // Habilitar botón de volver de Telegram
  useEffect(() => {
    webApp.BackButton.show();
    webApp.BackButton.onClick(() => {
      router.back();
    });
    return () => {
      webApp.BackButton.hide();
    };
  }, [webApp, router]);

  // Haptic feedback en acciones importantes
  const handleGuardar = () => {
    webApp.HapticFeedback.impactOccurred('medium');
    // ... lógica de guardado
  };
}
```

### 19.11 Seguridad de Rutas API

```typescript
// Validación de Telegram initData (v4.8.1: lib central del proyecto)
// ⚠️ NO usar validate() de @telegram-apps/init-data-node directamente:
// en 1.2.2 retorna undefined cuando la firma es válida — leer user de
// su retorno provocó el bug «login rebotaba para TODAS las cuentas».
// Tampoco parse(): exige el campo `signature` que initData no siempre trae.
import { validateInitData } from '@/lib/telegram-initdata';

export async function validarAuth(request: Request): Promise<string> {
  const initData = request.headers.get('X-Telegram-Init-Data');
  if (!initData) {
    throw new Error('Datos de autenticación faltantes');
  }

  const validated = validateInitData(initData);
  if (!validated.ok) {
    throw new Error(`Autenticación inválida (${validated.reason})`);
  }
  // validateInitData ya validó la firma HMAC (ventana de 7 días, multi-
  // token TELEGRAM_BOT_TOKEN + TELEGRAM_BOT_TOKEN_ALT) y extrajo el
  // usuario de los parámetros firmados
  return validated.user.id.toString();
}
```

### 19.12 Connection Pooling para Neon

```typescript
// lib/db.ts
import { PrismaClient } from '@prisma/client';

// Neon usa PgBouncer para connection pooling en serverless
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query'] : [],
});

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
```

### 19.13 Compresión de Imágenes

```typescript
// lib/image-compressor.ts
// Antes de subir a Vercel Blob, comprimir la imagen
export async function comprimirImagen(file: File, maxWidth = 800): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();

    reader.onload = (e) => {
      img.src = e.target?.result as string;
    };

    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      // Redimensionar si es más ancho que maxWidth
      if (width > maxWidth) {
        height = (height * maxWidth) / width;
        width = maxWidth;
      }

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Error al comprimir imagen'));
        },
        'image/webp',
        0.7 // Calidad del 70%
      );
    };

    reader.readAsDataURL(file);
  });
}
```

### 19.14 Enfoque Offline-First

Donde sea posible, implementar estrategias para funcionar sin conexión:

- **Service Worker**: Cachear assets estáticos y respuestas de API.
- **Estado local**: Zustand con persistencia en localStorage.
- **Cola de sincronización**: Operaciones offline se encolan y sincronizan al recuperar conexión.
- **Indicador de conexión**: Mostrar cuando se está offline.

### 19.15 Integración entre Módulos

> **REGLA FUNDAMENTAL**: Los cambios en un módulo deben reflejarse en los demás.

Ejemplos:

| Acción en Módulo | Efecto en Otros Módulos |
|---|---|
| Registrar cruce en Reproducción | Padres quedan no disponibles en Mi Palomar para nuevo cruce |
| Registrar nacimiento de pichón | Se crea paloma en Mi Palomar con rol "Pichón" |
| Registrar venta en Compra Venta | Paloma queda inactiva con "Baja por Venta" en Mi Palomar |
| Registrar tratamiento | Se agrega al historial del perfil de cada paloma tratada |
| Registrar captura | Se agrega al historial del perfil del palomo captor y se crea nueva paloma |

### 19.16 Permanencia de Datos del Perfil

```typescript
// Siempre que se cree un registro relacionado con una paloma,
// escribir en PigeonProfileHistory
async function registrarEnHistorial(
  pigeonId: string,
  module: ProfileHistoryModule,
  action: ProfileHistoryAction,
  summary: string,
  metadata?: any,
  relatedId?: string
) {
  await prisma.pigeonProfileHistory.create({
    data: {
      pigeonId,
      module,
      action,
      summary,
      metadata: metadata ?? undefined,
      relatedId: relatedId ?? undefined,
    },
  });
  // NOTA: Los registros de PigeonProfileHistory NUNCA se eliminan.
  // Incluso si el registro original se borra, el historial permanece.
}
```

### 19.17 Reglas de Reproducción (Sin Excepciones)

```typescript
// Validación de elegibilidad para cruce
async function validarElegibilidadCruce(
  machoId: string,
  hembraId: string,
  userId: string
): Promise<{ elegible: boolean; razon?: string }> {
  // 1. Solo macho + hembra
  const macho = await prisma.pigeon.findUnique({ where: { id: machoId } });
  const hembra = await prisma.pigeon.findUnique({ where: { id: hembraId } });

  if (macho?.sex !== 'MALE' || hembra?.sex !== 'FEMALE') {
    return { elegible: false, razon: 'El cruce solo es válido entre macho y hembra' };
  }

  // 2. Verificar que no estén en reproducción activa
  const cruceActivoMacho = await prisma.breeding.findFirst({
    where: {
      maleId: machoId,
      state: { notIn: ['COMPLETED', 'FAILED'] },
    },
  });

  if (cruceActivoMacho) {
    return { elegible: false, razon: 'El macho ya tiene una reproducción activa' };
  }

  const cruceActivoHembra = await prisma.breeding.findFirst({
    where: {
      femaleId: hembraId,
      state: { notIn: ['COMPLETED', 'FAILED'] },
    },
  });

  if (cruceActivoHembra) {
    return { elegible: false, razon: 'La hembra ya tiene una reproducción activa' };
  }

  // 3. Verificar que no estén como corredores en otra reproducción activa
  const corredorActivoMacho = await prisma.breeding.findFirst({
    where: {
      fosterMaleId: machoId,
      state: { notIn: ['COMPLETED', 'FAILED'] },
    },
  });

  if (corredorActivoMacho) {
    return { elegible: false, razon: 'El macho está actuando como corredor en otra reproducción' };
  }

  const corredorActivoHembra = await prisma.breeding.findFirst({
    where: {
      fosterFemaleId: hembraId,
      state: { notIn: ['COMPLETED', 'FAILED'] },
    },
  });

  if (corredorActivoHembra) {
    return { elegible: false, razon: 'La hembra está actuando como corredora en otra reproducción' };
  }

  return { elegible: true };
}
```

### 19.18 Restricciones de Edición de Pichones

```typescript
// Validación de restricciones de edición de pichones
function validarEdicionPichon(
  pigeon: Pigeon,
  campo: 'color' | 'sex' | 'role'
): { permitido: boolean; razon?: string } {
  const ahora = new Date();

  if (campo === 'color' && pigeon.colorEditableAt) {
    if (ahora < pigeon.colorEditableAt) {
      const diasRestantes = Math.ceil(
        (pigeon.colorEditableAt.getTime() - ahora.getTime()) / (1000 * 60 * 60 * 24)
      );
      return {
        permitido: false,
        razon: `El color no se puede editar hasta dentro de ${diasRestantes} días`,
      };
    }
  }

  if (campo === 'sex' && pigeon.sexEditableAt) {
    if (ahora < pigeon.sexEditableAt) {
      const diasRestantes = Math.ceil(
        (pigeon.sexEditableAt.getTime() - ahora.getTime()) / (1000 * 60 * 60 * 24)
      );
      return {
        permitido: false,
        razon: `El sexo no se puede editar hasta dentro de ${diasRestantes} días`,
      };
    }
  }

  if (campo === 'role' && pigeon.roleEditableAt) {
    if (ahora < pigeon.roleEditableAt) {
      const diasRestantes = Math.ceil(
        (pigeon.roleEditableAt.getTime() - ahora.getTime()) / (1000 * 60 * 60 * 24)
      );
      return {
        permitido: false,
        razon: `El rol no se puede cambiar hasta dentro de ${diasRestantes} días`,
      };
    }
  }

  return { permitido: true };
}
```

### 19.19 Acondicionamiento de Género en Roles

```typescript
// Función para mostrar el rol con el género correcto
function obtenerRolConGenero(role: PigeonRole, sex: Sex): string {
  switch (role) {
    case 'SEDUCTOR':
      return sex === 'FEMALE' ? 'Seductora' : 'Seductor';
    case 'REPRODUCTOR':
      return sex === 'FEMALE' ? 'Reproductora' : 'Reproductor';
    case 'CORREDOR':
      return sex === 'FEMALE' ? 'Corredora' : 'Corredor';
    case 'CAPTURE':
      return 'Captura';
    case 'CHICK':
      return 'Pichón';
    case 'UNDEFINED':
      return 'Sin Definir';
    default:
      return role;
  }
}
```

### 19.20 Verificación de Duplicados de Tratamientos

```typescript
// Verificar que una paloma no tenga el mismo tratamiento activo
async function verificarDuplicadoTratamiento(
  pigeonIds: string[],
  disease: string,
  medication: string,
  userId: string
): Promise<{ duplicado: boolean; palomasDuplicadas: string[] }> {
  const tratamientosActivos = await prisma.treatmentPigeon.findMany({
    where: {
      pigeonId: { in: pigeonIds },
      treatment: {
        userId,
        disease,
        medication,
        endDate: { gte: new Date() }, // Tratamiento aún no ha terminado
      },
    },
    include: {
      pigeon: true,
    },
  });

  const palomasDuplicadas = tratamientosActivos.map((tp) => tp.pigeon.name);

  return {
    duplicado: palomasDuplicadas.length > 0,
    palomasDuplicadas,
  };
}
```

### 19.21 Identidad de Git (CRÍTICO — bloqueos de Vercel)

- **ANTES de cualquier commit o push**, verificar la identidad de git del repo:
  ```bash
  git config user.name   # debe ser: Reidel Alcantara
  git config user.email  # debe ser: reidelalcantarac@gmail.com
  ```
- Si muestra `Z User` / `z@container` (identidad por defecto del contenedor), corregir
  ANTES de commitear:
  ```bash
  git config user.name "Reidel Alcantara"
  git config user.email "reidelalcantarac@gmail.com"
  ```
- **Por qué**: Vercel (plan Hobby) bloquea la creación de deployments cuando los commits
  llegan con firma de git automatizada. El 2026-11-10 (sesión 15) los 4 pushes commiteados
  como `Z User <z@container>` produjeron `deployment-creation-blocked` y quedaron BLOCKED;
  los commits firmados con la identidad del dueño deployaron con normalidad antes y después
  (ver `docs/ESTADO-DESARROLLO.md` §9, sesiones 15 y 18).
- Convención de commits: Conventional Commits **en español**, autor
  `Reidel Alcantara <reidelalcantarac@gmail.com>` y trailer
  `Co-authored-by: GLM 5.3 <glm-5.3@z.ai>` cuando el código lo escriba un agente.

---

## 20. Requisitos de Pruebas

### 20.1 Pruebas Unitarias

Cobertura obligatoria para la lógica de negocio crítica:

| Módulo | Lógica a probar |
|---|---|
| **Mi Palomar** | Cálculo de edad, acondicionamiento de género de roles, lógica de baja y reactivación |
| **Reproducción** | Elegibilidad para cruce, restricciones de corredores, cálculo de fechas de hitos |
| **Tratamientos** | Verificación de duplicados, cálculo de duración, validación de fechas |
| **Licencia** | Generación de clave, validación de formato, detección de duplicados |

### 20.2 Pruebas de Integración

| API | Casos de prueba |
|---|---|
| `/api/auth/validate` | Validación exitosa, initData inválido, initData expirado |
| `/api/pigeons` | Crear, listar, actualizar, eliminar. Filtros funcionando. |
| `/api/breeding` | Crear cruce válido, rechazar cruce inválido, registrar pichón |
| `/api/treatments` | Crear tratamiento, rechazar duplicado, completar tratamiento |
| `/api/captures` | Crear captura, verificar creación de paloma capturada |
| `/api/transactions` | Crear compra de paloma, crear venta, verificar baja |

### 20.3 Pruebas End-to-End (E2E)

Flujos críticos a probar de extremo a extremo:

1. **Registro de usuario**: Splash → Tips → Registro → Dashboard.
2. **Agregar paloma**: Dashboard → Mi Palomar → Formulario → Perfil.
3. **Ciclo completo de reproducción**: Crear cruce → Registrar huevos → Registrar nacimiento → Ver pichón en Mi Palomar → Verificar restricciones de edición.
4. **Tratamiento médico**: Crear tratamiento → Verificar en perfil → Completar.
5. **Captura**: Registrar captura → Verificar paloma capturada en Mi Palomar → Ver estadísticas.
6. **Compra y venta**: Comprar paloma → Verificar en palomar → Vender → Verificar baja.
7. **Baja y reactivación**: Dar de baja por pérdida → Verificar inactividad → Recuperar → Verificar actividad.

### 20.4 Herramientas de Pruebas

| Herramienta | Uso |
|---|---|
| **Vitest** | Pruebas unitarias y de integración |
| **React Testing Library** | Pruebas de componentes React |
| **Playwright** | Pruebas E2E |
| **MSW (Mock Service Worker)** | Mock de APIs en pruebas |
| **Prisma Mock** | Mock de base de datos en pruebas unitarias |

### 20.5 Cobertura Objetivo

| Tipo | Cobertura mínima |
|---|---|
| Lógica de negocio (lib/) | 90% |
| Componentes (components/) | 70% |
| Rutas API (api/) | 80% |
| Flujos E2E | Todos los flujos críticos |

---

## Apéndice A: Glosario de Términos

| Término | Definición |
|---|---|
| **Palomar** | Instalación donde se crían y mantienen las palomas |
| **Palomo/Paloma** | Pigeon — ave de la familia Columbidae |
| **Pichón** | Paloma joven, cría reciente |
| **Seductor** | Paloma macho entrenada para atraer palomas de otros palomares |
| **Corredor** | Paloma que incuba huevos de otra pareja (foster/nodriza) |
| **Anilla** | Anillo de identificación que se coloca en la pata del pichón |
| **Baja** | Retiro definitivo o temporal de una paloma del palomar |
| **Cruce** | Reproducción planificada entre dos palomas |
| **Eclosión** | Momento en que el pichón rompe el cascarón |
| **InitData** | Datos de inicialización de Telegram WebApp para autenticación |

## Apéndice B: Datos de Seed (Pre-carga)

La base de datos se pre-carga con los siguientes datos mediante `prisma/seed.ts`:

### Enfermedades Pre-cargadas

```
1. Tricomoniasis (Moquillo) — Metronidazol (Flagyl)
2. Coccidiosis — Sulfonamidas, Toltrazuril
3. Infecciones Respiratorias — Enrofloxacino, Doxiciclina, Tilmicosina
4. Parasitosis Interna — Ivermectina, Albendazol, Levamisol
5. Salmonelosis (Paratifosis) — Enrofloxacino, Baytril
6. Adenovirosis — Cuidados de soporte, electrolitos, probióticos
7. Paramixovirosis (Newcastle) — Vacunación (prevención)
8. Viruela Aviar — Cuidados de soporte
9. Infecciones Fúngicas (Candidiasis) — Nistatina
```

### Roles Predeterminados

```
1. Seductor(a)
2. Reproductor(a)
3. Corredor(a)
4. Captura
5. Pichón
6. Sin Definir
```

### Categorías de Artículos Predeterminadas

```
1. Alimento
2. Medicamento
3. Accesorio
4. Otro
```

### Condiciones Climáticas Predeterminadas

```
1. Soleado
2. Parcialmente Nublado
3. Nublado
4. Lluvioso
5. Ventoso
6. Tormenta
7. Niebla
8. Frío
9. Caluroso
```

### Frecuencias de Tratamiento Predeterminadas

```
1. Una sola dosis
2. Diario
3. Cada 12 horas
4. Cada 8 horas
5. Cada 48 horas
6. Semanal
7. Quincenal
8. Mensual
```

---

> **Documento preparado por:** Reidell Alcantara Castellanos
> **Fecha:** Enero 2025
> **Versión del documento:** 1.0.0
> **Proyecto:** PalomaGest — Gestión Integral de Palomares
> **Plataforma:** Telegram MiniApp

---

*Este documento es la referencia técnica definitiva para el desarrollo de PalomaGest. Todos los agentes de IA deben seguir estas especificaciones al pie de la letra. Cualquier desviación debe ser justificada y documentada.*
