// ============================================
// HOJA "EXPORTAR / COMPARTIR PERFIL" - PalomaGest
// ============================================
// v4.3.18: un solo punto de entrada para llevar la ficha de la
// paloma fuera de la app:
//   - PDF profesional (descarga o compartir por el menú del sistema)
//   - Resumen de texto directo a WhatsApp / Telegram
//   - Copiar al portapapeles
// La generación del PDF es 100% en el cliente (jsPDF dinámico):
// funciona también sin red con los datos ya cargados en pantalla.
// ============================================
'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileDown,
  Share2,
  MessageCircle,
  Send,
  Copy,
  Loader2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  buildPigeonShareText,
  openWhatsAppShare,
  openTelegramShare,
  copyShareText,
  generatePigeonPdf,
  downloadPigeonPdfBlob,
  sharePdfFile,
  canShareFiles,
  type PigeonExportData,
  type ProfileExportLists,
} from '@/lib/pigeon-export';

interface ProfileShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pigeon: PigeonExportData;
  lists: ProfileExportLists;
}

type BusyAction = 'pdf' | 'share-pdf' | null;

export function ProfileShareSheet({ open, onOpenChange, pigeon, lists }: ProfileShareSheetProps) {
  const [busy, setBusy] = useState<BusyAction>(null);

  if (!open) return null;

  const shareText = buildPigeonShareText(pigeon, lists);
  const supportsFileShare = canShareFiles();

  const close = () => {
    if (busy) return; // no cerrar mientras genera el PDF
    onOpenChange(false);
  };

  const withPdf = async (action: 'pdf' | 'share-pdf') => {
    setBusy(action);
    try {
      const { blob, fileName } = await generatePigeonPdf(pigeon, lists);
      if (action === 'pdf') {
        downloadPigeonPdfBlob(blob, fileName);
        toast.success(`Ficha guardada: ${fileName}`);
      } else {
        const shared = await sharePdfFile(blob, fileName);
        if (!shared) {
          // El SO no aceptó el archivo: se guarda para que el usuario
          // lo adjunte manualmente desde la app de mensajería
          downloadPigeonPdfBlob(blob, fileName);
          toast.success('Tu navegador no compartió el archivo: se descargó para adjuntarlo');
        }
      }
      onOpenChange(false);
    } catch {
      toast.error('No se pudo generar el PDF');
    } finally {
      setBusy(null);
    }
  };

  const options: {
    key: string;
    icon: typeof FileDown;
    title: string;
    subtitle: string;
    iconClass: string;
    onClick: () => void;
    busyWith?: BusyAction;
    hidden?: boolean;
  }[] = [
    {
      key: 'pdf',
      icon: FileDown,
      title: 'Exportar PDF',
      subtitle: 'Ficha profesional completa, lista para imprimir o archivar',
      iconClass: 'bg-destructive/10 text-destructive',
      onClick: () => { void withPdf('pdf'); },
      busyWith: 'pdf',
    },
    {
      key: 'share-pdf',
      icon: Share2,
      title: 'Compartir PDF',
      subtitle: 'Enviar el archivo por WhatsApp, Telegram u otra app',
      iconClass: 'bg-primary/10 text-primary',
      onClick: () => { void withPdf('share-pdf'); },
      busyWith: 'share-pdf',
      hidden: !supportsFileShare,
    },
    {
      key: 'whatsapp',
      icon: MessageCircle,
      title: 'WhatsApp',
      subtitle: 'Resumen del perfil como mensaje de texto',
      iconClass: 'bg-success/10 text-success',
      onClick: () => { openWhatsAppShare(shareText); onOpenChange(false); },
    },
    {
      key: 'telegram',
      icon: Send,
      title: 'Telegram',
      subtitle: 'Resumen del perfil con enlace a PalomaGest',
      iconClass: 'bg-cyan-500/10 text-cyan-500',
      onClick: () => { openTelegramShare(shareText); onOpenChange(false); },
    },
    {
      key: 'copy',
      icon: Copy,
      title: 'Copiar ficha',
      subtitle: 'El resumen queda en el portapapeles',
      iconClass: 'bg-muted text-muted-foreground',
      onClick: async () => {
        const ok = await copyShareText(shareText);
        if (ok) { toast.success('Ficha copiada al portapapeles'); onOpenChange(false); }
        else { toast.error('No se pudo copiar'); }
      },
    },
  ];

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[60] bg-black/60 flex items-end justify-center"
        onClick={close}
      >
        <motion.div
          initial={{ y: 500 }}
          animate={{ y: 0 }}
          exit={{ y: 500 }}
          className="w-full max-w-md bg-background rounded-t-[40px] p-6 pb-8 space-y-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-black uppercase tracking-tight">Exportar / Compartir</h3>
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mt-1">
                Ficha de {pigeon.name}
              </p>
            </div>
            <button
              onClick={close}
              aria-label="Cerrar"
              className="size-9 rounded-xl glass-card flex items-center justify-center"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="space-y-2.5">
            {options.filter((o) => !o.hidden).map((opt) => {
              const isBusy = busy === opt.busyWith;
              return (
                <button
                  key={opt.key}
                  onClick={opt.onClick}
                  disabled={busy !== null}
                  className={`w-full glass-card rounded-2xl p-4 flex items-center gap-4 text-left transition-colors ${
                    busy !== null && !isBusy ? 'opacity-40' : 'hover:bg-white/10'
                  }`}
                >
                  <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${opt.iconClass}`}>
                    {isBusy ? <Loader2 className="size-5 animate-spin" /> : <opt.icon className="size-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black uppercase tracking-widest">{opt.title}</p>
                    <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">{opt.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[9px] text-muted-foreground/60 text-center leading-relaxed">
            El PDF se genera en tu dispositivo: no se sube a ningún servidor y
            funciona sin conexión. El resumen de texto incluye los datos
            públicos del ejemplar.
          </p>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
