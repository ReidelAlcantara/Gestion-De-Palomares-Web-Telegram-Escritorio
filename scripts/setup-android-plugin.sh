#!/usr/bin/env bash
# ============================================
# SETUP ANDROID NATIVO - PalomaGest
# ============================================
# Integra el plugin ApkUpdater (auto-actualización) en el
# proyecto Android generado por `npx cap add android`:
#
#   1. Copia ApkUpdaterPlugin.java al paquete de la app
#   2. Registra el plugin en MainActivity
#   3. Añade permiso REQUEST_INSTALL_PACKAGES + FileProvider al Manifest
#   4. Crea res/xml/file_paths.xml (rutas del FileProvider)
#   5. Configura la firma release con android/palomagest.properties
#
# Uso:  bash scripts/setup-android-plugin.sh
# ============================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID="$ROOT/android"
PKG_DIR="$ANDROID/app/src/main/java/com/ada/palomagest/com"
MANIFEST="$ANDROID/app/src/main/AndroidManifest.xml"
MAIN_ACTIVITY="$PKG_DIR/MainActivity.java"
APP_GRADLE="$ANDROID/app/build.gradle"

echo "==> 1/5 Copiando ApkUpdaterPlugin.java"
cp "$ROOT/android-staging/ApkUpdaterPlugin.java" "$PKG_DIR/ApkUpdaterPlugin.java"

echo "==> 2/5 Registrando plugin en MainActivity"
cat > "$MAIN_ACTIVITY" << 'EOF'
package com.ada.palomagest.com;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // Plugin nativo de auto-actualización (GitHub Releases)
    registerPlugin(ApkUpdaterPlugin.class);
  }
}
EOF
grep -q "ApkUpdaterPlugin" "$MAIN_ACTIVITY" || { echo "ERROR: no se pudo registrar el plugin"; exit 1; }

echo "==> 3/5 Patcheando AndroidManifest.xml"
# 3a. Permiso de instalación
if ! grep -q "REQUEST_INSTALL_PACKAGES" "$MANIFEST"; then
  sed -i 's|<uses-permission android:name="android.permission.INTERNET" />|<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />|' "$MANIFEST"
fi
grep -q "REQUEST_INSTALL_PACKAGES" "$MANIFEST" || { echo "ERROR: permiso no añadido"; exit 1; }

# 3b. FileProvider dentro de <application>
if ! grep -q "androidx.core.content.FileProvider" "$MANIFEST"; then
  sed -i 's|<application|<application\n        \n        <!-- FileProvider: compartir el APK descargado con el instalador del sistema -->\n        <provider\n            android:name="androidx.core.content.FileProvider"\n            android:authorities="${applicationId}.fileprovider"\n            android:exported="false"\n            android:grantUriPermissions="true">\n            <meta-data\n                android:name="android.support.FILE_PROVIDER_PATHS"\n                android:resource="@xml/file_paths" />\n        </provider>\n        \n    |' "$MANIFEST"
fi
grep -q "FileProvider" "$MANIFEST" || { echo "ERROR: FileProvider no añadido"; exit 1; }

echo "==> 4/5 Creando res/xml/file_paths.xml"
mkdir -p "$ANDROID/app/src/main/res/xml"
cat > "$ANDROID/app/src/main/res/xml/file_paths.xml" << 'EOF'
<?xml version="1.0" encoding="utf-8"?>
<paths>
    <!-- APKs descargados por el auto-actualizador (DownloadManager) -->
    <external-files-path name="downloads" path="Download/" />
</paths>
EOF

echo "==> 5/5 Configurando firma release en app/build.gradle"
if ! grep -q "palomagest.properties" "$APP_GRADLE"; then
  # Insertar signingConfigs + asignarlo a release, justo antes de buildTypes
  python3 - "$APP_GRADLE" << 'PYEOF'
import sys, re

path = sys.argv[1]
with open(path) as f:
    content = f.read()

signing_block = '''
    // ============================================
    // FIRMA RELEASE - PalomaGest (auto-actualización)
    // Credenciales en android/palomagest.properties (repo privado)
    // ============================================
    def palomagestPropsFile = rootProject.file("palomagest.properties")
    def palomagestProps = new Properties()
    if (palomagestPropsFile.exists()) {
        palomagestProps.load(new FileInputStream(palomagestPropsFile))
    }

    signingConfigs {
        release {
            if (palomagestPropsFile.exists()) {
                storeFile file(palomagestProps['storeFile'])
                storePassword palomagestProps['storePassword']
                keyAlias palomagestProps['keyAlias']
                keyPassword palomagestProps['keyPassword']
            }
        }
    }

'''

if 'buildTypes {' in content:
    content = content.replace('buildTypes {', signing_block + 'buildTypes {', 1)
    # Añadir signingConfig al buildType release (el primero tras buildTypes)
    content = content.replace(
        '''release {
            minifyEnabled false''',
        '''release {
            signingConfig signingConfigs.release
            minifyEnabled false''', 1)
else:
    print("WARN: no se encontró buildTypes en build.gradle")
    sys.exit(0)

with open(path, 'w') as f:
    f.write(content)
print("OK: firma configurada")
PYEOF
fi

echo ""
echo "✔ Plugin ApkUpdater integrado."
echo "  Siguiente: crear keystore (si no existe) y compilar:"
echo "    keytool -genkeypair -keystore android/palomagest-release.jks ..."
echo "    ./gradlew -p android assembleRelease"
