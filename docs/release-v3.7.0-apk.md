# Release v3.7.0 — Publicación de la APK

> ✅ **COMPLETADO — 2026-09-05**: la APK se compiló, firmó y publicó desde el
> entorno del asistente. El keystore se recuperó del historial de git
> (commit `3ea04cc`, archivos eliminados del tree pero gitignored al
> restaurarse) y el certificado coincide byte a byte con el de la v3.6.2
> (SHA-256 `4827cbda…`), por lo que actualiza sobre instalación.
> Release: https://github.com/ReidelAlcantara/PalomaGest-APK/releases/tag/v3.7.0 ·
> `/api/release` → `source: github`. Este documento queda como guía para
> FUTUROS releases.

Fecha: 2026-09-05 · Commit web `bced393` · Deploy `dpl_74L1KWsXJ7DkYjMW1bCt1aDEmvEJ` (READY) · CI success.

## Qué ya está hecho (automático)

| Pieza | Estado |
|---|---|
| `APP_VERSION` 3.7.0 en producción (`/api/version`) | ✅ desplegado |
| Dialog de actualización web/PWA/Telegram ("3.6.2 → 3.7.0" + changelog) | ✅ activo: aparece al recargar; "Actualizar Ahora" recarga el bundle nuevo |
| `versionCode 30700` / `versionName "3.7.0"` en `android/app/build.gradle` | ✅ commit `bced393` |
| `package.json` + `package-lock.json` sincronizados | ✅ commit `bced393` |
| Changelog en Configuración (ConfiguracionScreen) | ✅ commit `bced393` |
| Repo `PalomaGest-APK`: `CHANGELOG-APK.md` (3.7.0 + 3.6.x faltantes) y `README.md` | ✅ commits `6c2b236` / `9e0899e` |
| Release v3.7.0 en **borrador** con notas redactadas | ✅ https://github.com/ReidelAlcantara/PalomaGest-APK/releases |

Los borradores no aparecen en `releases/latest`, así que mientras no se publique
no afectan a las APKs ya instaladas.

## Paso manual (tu máquina, ~5 min): firmar y publicar la APK

Requisitos (igual que en releases anteriores): repo clonado, JDK, Android SDK,
keystore del proyecto y `android/palomagest.properties` con sus credenciales.

```bash
cd Gestion-De-Palomares-Web-Telegram-Escritorio
git pull

# 1. Build estático (/out) + sincronizar el proyecto Android
#    NEXT_PUBLIC_APP_URL se hornea en la APK para resolver la API en producción
NEXT_PUBLIC_APP_URL="https://gestiondepalomares.cu" npm run mobile:sync

# 2. Compilar la APK release firmada (usa palomagest.properties + keystore)
cd android && ./gradlew assembleRelease
#    (Windows: gradlew.bat assembleRelease)

# 3. Renombrar el resultado
#    android/app/build/outputs/apk/release/app-release.apk
#    → PalomaGest-v3.7.0.apk
```

Después, en GitHub → https://github.com/ReidelAlcantara/PalomaGest-APK/releases :

1. Abre el borrador **"PalomaGest v3.7.0 — Auditoría de seguridad completa +
   estabilidad y rendimiento"** (botón *Edit*).
2. Arrastra `PalomaGest-v3.7.0.apk` como asset del release y borra del cuerpo
   la nota "⚠️ Pendiente".
3. Pulsa **Publish release**. No cambies el tag (`v3.7.0`) ni el nombre del
   asset: `/api/release` y el updater los esperan con ese formato exacto.

## Por qué conviene publicar la APK pronto

Las APKs 3.6.2 instaladas ya detectan la 3.7.0 vía `/api/release` y muestran el
dialog de actualización apuntando a
`releases/download/v3.7.0/PalomaGest-v3.7.0.apk`. Hasta que el release esté
publicado con el asset, esa descarga da error (el dialog permite posponer y se
reintenta al reiniciar la app). Los clientes web no se ven afectados: su
actualización es la recarga del bundle, ya operativa.

## Verificación tras publicar

```bash
curl -s https://gestiondepalomares.cu/api/release
# esperado: "source": "github", "version": "3.7.0",
#           "apkUrl": ".../releases/download/v3.7.0/PalomaGest-v3.7.0.apk"
#           (hasta 5 min de caché ISR tras publicar)
```

Y en un teléfono con la APK 3.6.2: reiniciar la app → dialog →
"Actualizar ahora" → barra de progreso → instalador nativo de Android.

## Rollback (improbable)

- Web: `git revert bced393 && git push` devuelve la versión a 3.6.2 y Vercel
  redeploya (el dialog deja de ofrecerse a quien no lo haya visto).
- APK: convertir el release de nuevo en borrador desde GitHub (sin borrar el
  tag) — las APKs instaladas dejarían de detectar la 3.7.0 en ≤ 5 min.
