package com.ada.palomagest.com;

// ============================================
// PLUGIN NATIVO: ApkUpdater - PalomaGest
// ============================================
// Auto-actualización de la APK desde GitHub Releases.
//
//   checkInstallPermission → ¿puede la app instalar paquetes?
//   requestInstallPermission → abre Ajustes "Instalar apps desconocidas"
//                              (Android 8+) y espera el retorno
//   download(url, fileName, sha256?) → descarga con DownloadManager
//                             (emite eventos 'progress' 0-100)
//   install(fileUri?)        → lanza el instalador nativo de Android
//   cancel()                 → cancela la descarga en curso
//
// El APK se guarda en el almacenamiento privado de la app
// (getExternalFilesDir/DIRECTORY_DOWNLOADS) y se pasa al
// instalador vía FileProvider (content:// URI).
//
// ENDURECIMIENTO (P0-A2, auditoría 2026-11-10):
//   1. Solo HTTPS: una URL http:// (MITM en la red del usuario)
//      ya no se acepta.
//   2. Allowlist de hosts: la descarga SOLO puede venir de GitHub
//      Releases (github.com + dominios de redirección de assets) o
//      del dominio oficial de la app. Cualquier otro host se
//      rechaza aunque el JS esté comprometido.
//   3. Verificación SHA-256 opcional: si /api/release provee el
//      digest del asset, la APK descargada se verifica ANTES de
//      exponerla al instalador; si no coincide, se borra y se
//      rechaza la descarga.
//   4. install() confinado al directorio privado de descargas de
//      la app (canonical path): un fileUri arbitrario del JS ya no
//      puede apuntar el instalador a otro archivo del dispositivo.
//   5. fileName saneado (sin separadores de ruta ni '..').
// ============================================

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final int REQ_UNKNOWN_SOURCES = 8702;
    private static final long PROGRESS_POLL_MS = 400;

    // P0-A2: allowlist de hosts de descarga. github.com responde con
    // 302 hacia objects.githubusercontent.com /
    // github-releases.githubusercontent.com (DownloadManager sigue la
    // redirección internamente). gestiondepalomares.cu queda admitido
    // por si los releases pasan a servirse desde el dominio propio.
    private static final Set<String> ALLOWED_DOWNLOAD_HOSTS = new HashSet<>(Arrays.asList(
            "github.com",
            "objects.githubusercontent.com",
            "github-releases.githubusercontent.com",
            "gestiondepalomares.cu",
            "www.gestiondepalomares.cu"
    ));

    private Long activeDownloadId = null;
    private File lastDownloadedFile = null;
    private String expectedSha256 = null; // P0-A2: digest esperado de la descarga activa
    private BroadcastReceiver completionReceiver = null;
    private Handler progressHandler = null;
    private Runnable progressRunnable = null;

    // ---------------------------------------------------------
    // Permisos de instalación (Android 8+)
    // ---------------------------------------------------------

    @PluginMethod
    public void checkInstallPermission(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            ret.put("canInstall", true);
        } else {
            ret.put("canInstall", getContext().getPackageManager().canRequestPackageInstalls());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestInstallPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        // Abrir Ajustes → "Instalar apps desconocidas" para esta app.
        // La llamada se resuelve cuando el usuario vuelve (handleOnActivityResult)
        try {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, intent, REQ_UNKNOWN_SOURCES);
        } catch (Exception e) {
            // Algunas ROMs no aceptan el intent con URI de paquete → fallback genérico
            try {
                Intent fallback = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                startActivityForResult(call, fallback, REQ_UNKNOWN_SOURCES);
            } catch (Exception e2) {
                call.reject("No se pudo abrir Ajustes: " + e2.getMessage());
            }
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        super.handleOnActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_UNKNOWN_SOURCES) {
            PluginCall saved = getSavedCall();
            if (saved != null) {
                JSObject ret = new JSObject();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ret.put("granted", getContext().getPackageManager().canRequestPackageInstalls());
                } else {
                    ret.put("granted", true);
                }
                saved.resolve(ret);
                freeSavedCall();
            }
        }
    }

    // ---------------------------------------------------------
    // Descarga con DownloadManager (endurecida P0-A2)
    // ---------------------------------------------------------

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Falta la URL de descarga");
            return;
        }

        // ── P0-A2 (1) Solo HTTPS ──
        Uri downloadUri = Uri.parse(url);
        String scheme = downloadUri.getScheme();
        if (scheme == null || !"https".equalsIgnoreCase(scheme)) {
            call.reject("Solo se permiten descargas HTTPS (recibido: " + scheme + ")");
            return;
        }

        // ── P0-A2 (2) Allowlist de hosts ──
        String host = downloadUri.getHost();
        if (host == null || !ALLOWED_DOWNLOAD_HOSTS.contains(host.toLowerCase(Locale.ROOT))) {
            call.reject("Host de descarga no permitido: " + host);
            return;
        }

        // ── P0-A2 (3) + v4.9.0 (PG-15, auditoría 2026-11-28): digest
        // OBLIGATORIO — sin un SHA-256 válido no se descarga nada.
        // ANTES la ausencia se toleraba ("el plugin nativo lo tolera")
        // y la APK se instalaba sin verificar su integridad. Las tres
        // capas exigen el digest: /api/release no ofrece releases sin
        // digest, el cliente JS rechaza llamar sin digest y aquí se
        // corta la descarga si igual llega sin él. ──
        String sha256Param = call.getString("sha256");
        expectedSha256 = normalizeSha256(sha256Param);
        if (expectedSha256 == null) {
            call.reject("Falta el SHA-256 de integridad de la APK: por seguridad no se "
                    + "puede descargar ni instalar sin verificar el archivo.");
            return;
        }

        // ── P0-A2 (5) fileName saneado ──
        final String fileName = sanitizeFileName(call.getString("fileName", "palomagest-update.apk"));
        final Context ctx = getContext();

        try {
            DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                call.reject("DownloadManager no disponible en este dispositivo");
                return;
            }

            // Cancelar descarga previa si existiera
            cancelActiveDownload();

            DownloadManager.Request request = new DownloadManager.Request(downloadUri);
            request.setTitle("PalomaGest — Actualización");
            request.setDescription("Descargando nueva versión...");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setMimeType("application/vnd.android.package-archive");
            request.setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, fileName);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);

            final long id = dm.enqueue(request);
            activeDownloadId = id;
            saveCall(call);

            // Receiver: la descarga terminó (bien o mal)
            completionReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    long receivedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                    if (receivedId != id) return;

                    stopProgressLoop();

                    DownloadManager.Query query = new DownloadManager.Query();
                    query.setFilterById(receivedId);
                    Cursor cursor = dm.query(query);
                    try {
                        if (cursor != null && cursor.moveToFirst()) {
                            int status = cursor.getInt(cursor.getColumnIndex(DownloadManager.COLUMN_STATUS));
                            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                                String uriStr = cursor.getString(cursor.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI));
                                File file = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), fileName);

                                // ── P0-A2 (3) Verificación SHA-256 antes de exponer el archivo ──
                                // v4.9.0 (PG-15): el digest es obligatorio desde el enqueue
                                // (arriba), así que aquí SIEMPRE hay un valor esperado; la APK
                                // debe coincidir exactamente o se descarta.
                                {
                                    String actual = sha256OfFile(file);
                                    if (actual == null || !actual.equalsIgnoreCase(expectedSha256)) {
                                        if (file.exists() && !file.delete()) {
                                            // Archivo corrupto que no se pudo borrar: NO instalar
                                        }
                                        lastDownloadedFile = null;
                                        PluginCall saved = getSavedCall();
                                        if (saved != null) {
                                            saved.reject("La APK descargada no coincide con el SHA-256 esperado. "
                                                    + "Descarta el archivo " + fileName + " y vuelve a intentar.");
                                            freeSavedCall();
                                        }
                                        return;
                                    }
                                }

                                lastDownloadedFile = file;

                                notifyListeners("downloadComplete", new JSObject());

                                JSObject ret = new JSObject();
                                ret.put("fileUri", uriStr != null ? uriStr : Uri.fromFile(file).toString());
                                PluginCall saved = getSavedCall();
                                if (saved != null) {
                                    saved.resolve(ret);
                                    freeSavedCall();
                                }
                            } else if (status == DownloadManager.STATUS_FAILED) {
                                int reason = cursor.getInt(cursor.getColumnIndex(DownloadManager.COLUMN_REASON));
                                PluginCall saved = getSavedCall();
                                if (saved != null) {
                                    saved.reject("La descarga falló (código " + reason + "). Comprueba tu conexión.");
                                    freeSavedCall();
                                }
                            }
                        }
                    } finally {
                        if (cursor != null) cursor.close();
                    }
                }
            };

            IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.registerReceiver(completionReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                ctx.registerReceiver(completionReceiver, filter);
            }

            // Loop de progreso (eventos 'progress' hacia el JS)
            startProgressLoop(dm, id);

        } catch (SecurityException se) {
            call.reject("Permiso denegado para descargar: " + se.getMessage());
        } catch (Exception e) {
            call.reject("Error iniciando la descarga: " + e.getMessage());
        }
    }

    // ---------------------------------------------------------
    // Utilidades de seguridad (P0-A2)
    // ---------------------------------------------------------

    /** Normaliza un digest "sha256:abc..." o "ABC..." a hex minúsculas; null si inválido. */
    private static String normalizeSha256(String value) {
        if (value == null) return null;
        String hex = value.toLowerCase(Locale.ROOT);
        if (hex.startsWith("sha256:")) hex = hex.substring("sha256:".length());
        hex = hex.trim();
        // SHA-256 = 64 caracteres hex; cualquier otra cosa se ignora (sin verificación)
        if (hex.length() != 64 || !hex.matches("[0-9a-f]+")) return null;
        return hex;
    }

    /** Sanea el nombre de archivo: sin rutas, sin '..', solo [A-Za-z0-9._-]. */
    private static String sanitizeFileName(String name) {
        if (name == null || name.isEmpty()) return "palomagest-update.apk";
        String cleaned = name.replaceAll("[^A-Za-z0-9._-]", "_");
        while (cleaned.contains("..")) cleaned = cleaned.replace("..", "_");
        if (cleaned.isEmpty() || cleaned.equals(".")) return "palomagest-update.apk";
        return cleaned;
    }

    /** SHA-256 del archivo (streaming); null si no se puede leer. */
    private static String sha256OfFile(File file) {
        if (file == null || !file.exists()) return null;
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) {
                digest.update(buffer, 0, read);
            }
            StringBuilder sb = new StringBuilder(64);
            for (byte b : digest.digest()) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private void startProgressLoop(final DownloadManager dm, final long id) {
        progressHandler = new Handler(Looper.getMainLooper());
        progressRunnable = new Runnable() {
            @Override
            public void run() {
                if (activeDownloadId == null || activeDownloadId != id) return;

                DownloadManager.Query query = new DownloadManager.Query();
                query.setFilterById(id);
                Cursor cursor = dm.query(query);
                try {
                    if (cursor != null && cursor.moveToFirst()) {
                        int status = cursor.getInt(cursor.getColumnIndex(DownloadManager.COLUMN_STATUS));
                        if (status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PAUSED) {
                            long total = cursor.getLong(cursor.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                            long downloaded = cursor.getLong(cursor.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                            if (total > 0) {
                                JSObject data = new JSObject();
                                data.put("progress", (int) ((downloaded * 100) / total));
                                data.put("bytesDownloaded", downloaded);
                                data.put("bytesTotal", total);
                                notifyListeners("progress", data);
                            }
                        }
                    }
                } finally {
                    if (cursor != null) cursor.close();
                }
                if (progressHandler != null && progressRunnable != null) {
                    progressHandler.postDelayed(progressRunnable, PROGRESS_POLL_MS);
                }
            }
        };
        progressHandler.postDelayed(progressRunnable, PROGRESS_POLL_MS);
    }

    private void stopProgressLoop() {
        if (progressHandler != null && progressRunnable != null) {
            progressHandler.removeCallbacks(progressRunnable);
        }
        progressHandler = null;
        progressRunnable = null;
    }

    private void cancelActiveDownload() {
        if (activeDownloadId != null) {
            try {
                DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) dm.remove(activeDownloadId);
            } catch (Exception ignored) {
            }
            activeDownloadId = null;
        }
        expectedSha256 = null;
        stopProgressLoop();
    }

    // ---------------------------------------------------------
    // Instalación del APK descargado (confinada P0-A2)
    // ---------------------------------------------------------

    @PluginMethod
    public void install(PluginCall call) {
        File file = lastDownloadedFile;

        // Permitir que el JS pase un fileUri (file://...) explícito
        // P0-A2 (4): el archivo DEBE vivir dentro del directorio
        // privado de descargas de la app (canonical path) — un JS
        // comprometido no puede apuntar el instalador a otro archivo.
        String fileUriStr = call.getString("fileUri");
        if ((file == null || !file.exists()) && fileUriStr != null) {
            try {
                file = new File(Uri.parse(fileUriStr).getPath());
            } catch (Exception ignored) {
            }
        }

        if (file == null || !file.exists()) {
            call.reject("No hay ninguna APK descargada todavía");
            return;
        }

        final Context ctx = getContext();
        File downloadsDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (downloadsDir == null) {
            call.reject("Almacenamiento privado no disponible");
            return;
        }

        try {
            File canonical = file.getCanonicalFile();
            File canonicalDir = downloadsDir.getCanonicalFile();
            if (!canonical.getPath().startsWith(canonicalDir.getPath() + File.separator)) {
                call.reject("Ruta de instalación fuera del almacenamiento privado de la app");
                return;
            }
            file = canonical;
        } catch (Exception e) {
            call.reject("No se pudo resolver la ruta del archivo: " + e.getMessage());
            return;
        }

        try {
            Uri contentUri;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                contentUri = FileProvider.getUriForFile(
                        ctx,
                        ctx.getPackageName() + ".fileprovider",
                        file);
            } else {
                contentUri = Uri.fromFile(file);
            }

            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            ctx.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo lanzar el instalador: " + e.getMessage());
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelActiveDownload();
        PluginCall saved = getSavedCall();
        if (saved != null) {
            saved.reject("Descarga cancelada");
            freeSavedCall();
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        stopProgressLoop();
        if (completionReceiver != null) {
            try {
                getContext().unregisterReceiver(completionReceiver);
            } catch (Exception ignored) {
            }
        }
    }
}
