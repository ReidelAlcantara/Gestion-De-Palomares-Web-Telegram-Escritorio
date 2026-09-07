# Release v4.1.0 — Publicación de la APK

> ✅ **COMPLETADO — 2026-09-07**: la APK 4.1.0 se compiló, firmó y publicó desde el
> entorno del asistente, siguiendo el procedimiento de `docs/release-v3.7.0-apk.md`.
> Certificado idéntico al de releases anteriores (SHA-256 `4827cbda…72`): actualiza
> sobre cualquier instalación v3.6.x–v4.0.x sin desinstalar.
> Release: https://github.com/ReidelAlcantara/PalomaGest-APK/releases/tag/v4.1.0

Fecha: 2026-09-07 · Commit web `ef36970` (bump `APP_VERSION`/`versionCode`) ·
Producción: https://gestiondepalomares.cu

## Qué se hizo (todo automático, sin pasos manuales)

| Pieza | Estado |
|---|---|
| `APP_VERSION` 4.1.0 en `src/lib/version.ts` + entrada de changelog (la 4.1.0 web lo había dejado en 4.0.0) | ✅ commit `ef36970` |
| `versionCode 40100` / `versionName "4.1.0"` en `android/app/build.gradle` | ✅ commit `ef36970` |
| tsc 0 errores tras el bump · deploy Vercel · `/api/version` → 4.1.0 | ✅ verificado |
| Build estático `mobile:build` con `NEXT_PUBLIC_APP_URL=https://gestiondepalomares.cu` | ✅ webpack OK, TypeScript 11.6 s, sin OOM |
| `npx cap sync android` (2 plugins: app + haptics) | ✅ |
| `./gradlew assembleRelease` (JDK 21, AGP 8.13.0, compileSdk 36) | ✅ BUILD SUCCESSFUL, 204 tareas |
| Firma con keystore recuperada del historial (commit `3ea04cc`) | ✅ SHA-256 `4827cbda…72` (continuidad) |
| `apksigner verify` + `zipalign -c` + `aapt2 dump badging` (40100/4.1.0) | ✅ |
| `CHANGELOG-APK.md` en `PalomaGest-APK` con la sección 4.1.0 | ✅ |
| Release `v4.1.0` publicado con asset `PalomaGest-v4.1.0.apk` (5.7 MB) | ✅ |
| `/api/release` → 4.1.0 + `apkUrl` correcto · descarga del asset 200 OK | ✅ verificado |

## Notas del entorno (para futuras compilaciones aquí)

- La JVM del sistema (`java-21-openjdk-amd64`) es **JRE**: no trae `javac`. Se instaló
  un JDK Temurin 21 portátil en `/home/z/jdk/` y se apuntó `JAVA_HOME` antes de
  `./gradlew`. Sin esto, Gradle falla con *"does not provide the required
  capabilities: [JAVA_COMPILER]"*.
- Android SDK instalado con cmdline-tools 12.0 en `/home/z/android-sdk`
  (`platforms;android-36`, `build-tools;36.0.0`, `platform-tools`) +
  `android/local.properties` con `sdk.dir` (gitignored).
- Keystore y `android/palomagest.properties` **no** están en el working tree: se
  restauran con `git show 3ea04cc:android/<fichero> > android/<fichero>`. Están
  cubiertos por `.gitignore` (`*.jks`, `android/palomagest.properties`).
- El build móvil excluye `src/app/api` y `src/lib/__tests__` (script
  `scripts/build-mobile.mjs`); por eso su fase TypeScript no sufre el OOM que sí
  sufre `next build` completo en el sandbox de 4 GB.

## Verificación para el usuario final

```bash
curl -s https://gestiondepalomares.cu/api/release
# esperado: "version": "4.1.0", "tag": "v4.1.0",
#           "apkUrl": ".../releases/download/v4.1.0/PalomaGest-v4.1.0.apk"
```

En un teléfono con la APK 4.0.0 instalada: reiniciar la app → dialog de
actualización con el changelog C1–C4 → "Actualizar ahora" → descarga →
instalación nativa (misma firma, sin desinstalar).
