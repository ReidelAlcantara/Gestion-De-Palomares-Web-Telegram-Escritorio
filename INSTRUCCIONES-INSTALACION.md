# 🕊️ PalomaGest — Gestión Integral de Palomares

## Instrucciones de Instalación y Configuración

### Requisitos Previos

- **Node.js** 18+ o **Bun** (recomendado)
- **Git** (opcional)

### 1. Descomprimir el Proyecto

```bash
unzip PalomaGest-Completo.zip -d PalomaGest
cd PalomaGest
```

### 2. Instalar Dependencias

```bash
npm install
# o si usas Bun:
bun install
```

### 3. Configurar Variables de Entorno

Crear el archivo `.env` en la raíz del proyecto con el siguiente contenido:

```env
# Base de datos (SQLite por defecto)
DATABASE_URL="file:./db/custom.db"

# Token del Bot de Telegram para notificaciones
TELEGRAM_BOT_TOKEN="TU_BOT_TOKEN_AQUI"

# URL de la aplicación desplegada
NEXT_PUBLIC_APP_URL="https://tu-app.vercel.app"

# Semilla secreta para generación de licencias
LICENSE_SECRET_SEED="tu-semilla-secreta-muy-segura"
```

### 4. Inicializar Base de Datos

```bash
# Crear carpeta de base de datos
mkdir -p db

# Sincronizar esquema de Prisma
npx prisma db push

# Generar cliente de Prisma
npx prisma generate
```

### 5. Cargar Datos Iniciales (Seed)

```bash
# Ejecutar seed para cargar enfermedades y medicamentos pre-cargados
curl -X POST http://localhost:3000/api/seed
```

### 6. Ejecutar en Modo Desarrollo

```bash
npm run dev
# o con Bun:
bun run dev
```

La aplicación estará disponible en `http://localhost:3000`

---

## 📁 Estructura del Proyecto

```
PalomaGest/
├── prisma/
│   └── schema.prisma          # 13 modelos de base de datos
├── src/
│   ├── app/
│   │   ├── layout.tsx         # Layout raíz con fuentes y tema
│   │   ├── page.tsx           # Punto de entrada
│   │   ├── globals.css        # Variables CSS, temas, glassmorphism
│   │   └── api/               # 40+ rutas API
│   │       ├── auth/          # Autenticación
│   │       ├── pigeons/       # CRUD palomas, baja, recuperación
│   │       ├── breedings/     # Reproducción, cruce, pichones
│   │       ├── treatments/    # Tratamientos médicos
│   │       ├── captures/      # Registro de capturas
│   │       ├── transactions/  # Compra y venta
│   │       ├── statistics/    # Estadísticas generales
│   │       └── settings/      # Configuración, export/import
│   ├── components/
│   │   ├── layout/            # AppShell, Header, Drawer
│   │   ├── screens/           # 22 pantallas SPA
│   │   ├── pigeon/            # Módulo Mi Palomar
│   │   ├── breeding/          # Módulo Reproducción
│   │   ├── treatment/         # Módulo Tratamientos
│   │   ├── capture/           # Módulo Capturas
│   │   ├── transaction/       # Módulo Compra Venta
│   │   └── ui/                # Componentes shadcn/ui
│   ├── lib/                   # Utilidades (db, age-calculator)
│   ├── store/                 # Zustand store (navegación SPA)
│   └── hooks/                 # Hooks personalizados
├── package.json
├── tailwind.config.ts
└── tsconfig.json
```

---

## 🛠️ Stack Tecnológico

| Tecnología | Versión |
|---|---|
| Next.js | 16 (App Router) |
| React | 19 |
| TypeScript | 5 (Estricto) |
| Tailwind CSS | 4 |
| Prisma ORM | SQLite (adaptable a PostgreSQL/Neon) |
| Framer Motion | Animaciones |
| shadcn/ui | Componentes UI |
| Zustand | Estado del cliente |
| Recharts | Gráficos estadísticos |
| Lucide React | Iconos |
| date-fns | Manejo de fechas |

---

## 📋 Módulos Implementados

| # | Módulo | Estado |
|---|---|---|
| 1 | **Mi Palomar** | ✅ Completo — CRUD de palomas, perfiles, baja, recuperación |
| 2 | **Reproducción** | ✅ Completo — Cruces, corredores, pichones, restricciones |
| 3 | **Tratamientos Médicos** | ✅ Completo — Calendario, validación duplicados, base médica |
| 4 | **Registro de Capturas** | ✅ Completo — Auto-creación de paloma capturada |
| 5 | **Competiciones** | ✅ Completo — Competiciones globales, resultados, rankings y sistema de puntos (v3.5.0+) |
| 6 | **Compra Venta** | ✅ Completo — Finanzas, balance, reportes |
| 7 | **Estadísticas Generales** | ✅ Completo — Gráficos por módulo |
| 8 | **Configuración** | ✅ Completo — Perfil, listas, apariencia, export/import |
| 9 | **Licencia** | ✅ Completo — Validación local HMAC-SHA256 |

---

## 🎨 Características de Diseño

- **Glassmorphism**: Efecto cristal con `backdrop-blur` en todas las tarjetas
- **Modo Claro/Oscuro**: Detección automática + toggle manual con transiciones suaves
- **Animaciones Framer Motion**: Transiciones de página, listas escalonadas, micro-interacciones
- **Mobile-First**: Diseñado para Telegram MiniApp (max-width 480px)
- **Paleta**: Azul #3B82F6 + Violeta #8B5CF6 + colores semánticos por rol

---

## 🔐 Reglas de Negocio Implementadas

- ✅ Solo cruces Macho + Hembra
- ✅ Palomas no disponibles durante reproducción activa
- ✅ Restricciones de edición de pichones (color: 15 días, sexo/rol: 90 días)
- ✅ Duplicados de tratamiento bloqueados
- ✅ Baja por muerte (irreversible), pérdida (recuperable), venta
- ✅ Compra de paloma → se agrega al palomar automáticamente
- ✅ Venta de paloma → se marca como inactiva
- ✅ Captura → se crea nueva paloma con rol "Captura"
- ✅ Historial de perfil permanente (PigeonProfileHistory)

---

## 🚀 Despliegue en Vercel

1. Crear cuenta en [Vercel](https://vercel.com)
2. Conectar repositorio de GitHub
3. Configurar variables de entorno en Vercel
4. Para PostgreSQL, cambiar `DATABASE_URL` a Neon PostgreSQL
5. Desplegar

---

## 📊 Estadísticas del Proyecto

- **120 archivos fuente** (TypeScript/TSX/CSS/Prisma)
- **~24,050 líneas de código propio**
- **13 modelos de base de datos**
- **40+ rutas API**
- **22 pantallas SPA**

---

> **Desarrollado por:** Reidell Alcantara Castellanos
> **Plataforma:** Telegram MiniApp
> **Licencia:** Privada
