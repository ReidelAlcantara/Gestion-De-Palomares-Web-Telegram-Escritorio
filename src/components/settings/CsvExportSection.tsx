// ============================================
// EXPORTAR CSV — SECCIÓN DE CONFIGURACIÓN (V5 Fase H, P7-3)
// ============================================
// Tarjeta de «Exportar a hoja de cálculo» en Configuración → Sistema:
// descarga el CSV de palomas o capturas (BOM UTF-8 + «;» — listo
// para el Excel del nicho). Función Pro (misma compuerta del respaldo
// completo de datos); la descarga corre en el navegador con la sesión
// del usuario (blob + enlace temporal — sin exponer el archivo en
// una URL pública).
// ============================================
'use client';

import { useState } from 'react';
import { FileSpreadsheet, Loader2, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { haptic } from '@/lib/haptics';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/store/app-store';
import { useI18n } from '@/lib/i18n-store';

export function CsvExportSection() {
  const { t } = useI18n();
  const isPremium = useAppStore((s) => s.isPremium);
  const navigate = useAppStore((s) => s.navigate);
  const [busy, setBusy] = useState<'pigeons' | 'captures' | null>(null);

  const download = async (type: 'pigeons' | 'captures') => {
    setBusy(type);
    haptic.light();
    try {
      const res = await apiFetch(`/api/export/csv?type=${type}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // 402 Free: la puerta de la licencia toma el relieve (la
        // exportación de datos es la misma función Pro del respaldo)
        toast.error(data.error ?? t('tokens.proGate'));
        return;
      }
      const blob = await res.blob();
      // Nombre de archivo del Content-Disposition del servidor
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match ? match[1] : `palomagest-${type}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      // El blob vive en el documento hasta que se descarga: soltarlo
      // en el siguiente tick evita el corte en descargas lentas.
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      toast.error('Sin conexión: exportar necesita red');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
          <FileSpreadsheet className="size-5" />
        </div>
        <div className="flex-1">
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">{t('csv.title')}</h3>
          <p className="text-[9px] font-bold text-muted-foreground opacity-70">{t('csv.hint')}</p>
        </div>
      </div>

      {isPremium ? (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-10 rounded-xl text-[10px] font-black uppercase tracking-widest"
            disabled={busy !== null}
            onClick={() => download('pigeons')}
          >
            {busy === 'pigeons' ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('csv.pigeons')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-10 rounded-xl text-[10px] font-black uppercase tracking-widest"
            disabled={busy !== null}
            onClick={() => download('captures')}
          >
            {busy === 'captures' ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('csv.captures')}
          </Button>
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
          <p className="text-xs font-black text-amber-400 flex items-center gap-2">
            <ShieldAlert className="size-4" /> Exportar tus datos es función del plan Pro
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-xl text-[10px] font-black uppercase tracking-widest w-full"
            onClick={() => navigate('licencia')}
          >
            Ver plan Pro
          </Button>
        </div>
      )}
    </div>
  );
}
