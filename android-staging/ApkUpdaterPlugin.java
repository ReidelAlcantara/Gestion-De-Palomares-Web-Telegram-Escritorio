package com.ada.palomagest.com;

// ============================================
// PLUGIN NATIVO: ApkUpdater - PalomaGest
// ============================================
// Auto-actualización de la APK desde GitHub Releases.
//
//   checkInstallPermission → ¿puede la app instalar paquetes?
//   requestInstallPermission → abre Ajustes "Instalar apps desconocidas"
//                              (Android 8+) y espera el retorno
//   download(url, fileName) → descarga con DownloadManager
//                             (emite eventos 'progress' 0-100)
//   install(fileUri?)        → lanza el instalador nativo de Android
//   cancel()                 → cancela la descarga en curso
//
// El APK se guarda en el almacenamiento privado de la app
// (getExternalFilesDir/DIRECTORY_DOWNLOADS) y se pasa al
// instalador vía FileProvider (content:// URI).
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

import java.io.File;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final int REQ_UNKNOWN_SOURCES = 8702;
    private static final long PROGRESS_POLL_MS = 400;

    private Long activeDownloadId = null;
    private File lastDownloadedFile = null;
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
    // Descarga con DownloadManager
    // ---------------------------------------------------------

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Falta la URL de descarga");
            return;
        }
        final String fileName = call.getString("fileName", "palomagest-update.apk");
        final Context ctx = getContext();

        try {
            DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                call.reject("DownloadManager no disponible en este dispositivo");
                return;
            }

            // Cancelar descarga previa si existiera
            cancelActiveDownload();

            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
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
        stopProgressLoop();
    }

    // ---------------------------------------------------------
    // Instalación del APK descargado
    // ---------------------------------------------------------

    @PluginMethod
    public void install(PluginCall call) {
        File file = lastDownloadedFile;

        // Permitir que el JS pase un fileUri (file://...) explícito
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

        try {
            Uri contentUri;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                contentUri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        file);
            } else {
                contentUri = Uri.fromFile(file);
            }

            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            getContext().startActivity(intent);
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
