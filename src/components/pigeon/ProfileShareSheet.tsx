// ============================================
// HOJA "EXPORTAR / COMPARTIR PERFIL" - PalomaGest
// ============================================
// v4.3.18: PDF profesional + WhatsApp/Telegram/copiar.
// v4.4.0: ENLACE PÚBLICO de la ficha (/p/[token]) — se activa desde
// aquí; con el enlace activo, el PDF lleva un QR y los mensajes de
// WhatsApp/Telegram llevan la URL. Se puede desactivar cuando se
// quiera cortar el acceso (los QR impresos dejan de resolver).
// La generación del PDF sigue siendo 100% en el cliente (jsPDF y
// qrcode por import dinámico: los bundles solo bajan al usarlos).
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
  Link2,
  Link2Off,
  QrCode,
  Check,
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
  publicPigeonUrl,
  type PigeonExportData,
  type ProfileExportLists,
} from '@/lib/pigeon-export';
import { apiFetch } from '@/lib/api';

interface ProfileShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pigeon: PigeonExportData;
  lists: ProfileExportLists;
}

type BusyAction = 'pdf' | 'share-pdf' | 'enable-link' | 'disable-link' | null;

export function ProfileShareSheet({ open, onOpenChange, pigeon, lists }: ProfileShareSheetProps) {
  const [busy, setBusy] = useState<BusyAction>(null);
  // v4.4.0: token vivo del enlace (se inicializa del perfil y se
  // actualiza al activar/desactivar sin recargar la pantalla)
  const [shareToken, setShareToken] = useState<string | null>(pigeon.shareToken ?? null);
  const [copied, setCopied] = useState(false);
  // v4.9.0 (PG-24, auditoría 2026-11-28): las observaciones del
  // ejemplar NO se publican en el enlace público salvo opt-in del
  // dueño (default OFF — privacidad por defecto).
  const [includeObservations, setIncludeObservations] = useState<boolean>(
    Boolean((pigeon as { shareIncludeObservations?: boolean }).shareIncludeObservations)
  );

  if (!open) return null;

  const publicUrl = shareToken ? publicPigeonUrl(shareToken) : null;
  const shareText = buildPigeonShareText(pigeon, lists, { publicUrl });
  const supportsFileShare = canShareFiles();

  const close = () => {
    if (busy) return; // no cerrar mientras genera el PDF
    onOpenChange(false);
  };

  const withPdf = async (action: 'pdf' | 'share-pdf') => {
    setBusy(action);
    try {
      const { blob, fileName } = await generatePigeonPdf(pigeon, lists, { publicUrl });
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

  const enablePublicLink = async () => {
    setBusy('enable-link');
    try {
      const res = await apiFetch(`/api/pigeons/${pigeon.id}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeObservations }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const data = await res.json();
        setShareToken(data.token);
        toast.success('Enlace público activado');
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'No se pudo crear el enlace');
      }
    } catch {
      toast.error('Error de red al crear el enlace');
    } finally {
      setBusy(null);
    }
  };

  const disablePublicLink = async () => {
    setBusy('disable-link');
    try {
      const res = await apiFetch(`/api/pigeons/${pigeon.id}/share`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        setShareToken(null);
        toast.success('Enlace desactivado — el acceso público quedó cortado');
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || 'No se pudo desactivar el enlace');
      }
    } catch {
      toast.error('Error de red al desactivar el enlace');
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    if (!publicUrl) return;
    const ok = await copyShareText(publicUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } else {
      toast.error('No se pudo copiar');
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
      subtitle: publicUrl
        ? 'Incluye el QR del enlace público de la ficha'
        : 'Enviar el archivo por WhatsApp, Telegram u otra app',
      iconClass: 'bg-primary/10 text-primary',
      onClick: () => { void withPdf('share-pdf'); },
      busyWith: 'share-pdf',
      hidden: !supportsFileShare,
    },
    {
      key: 'whatsapp',
      icon: MessageCircle,
      title: 'WhatsApp',
      subtitle: publicUrl ? 'Resumen + enlace público de la ficha' : 'Resumen del perfil como mensaje de texto',
      iconClass: 'bg-success/10 text-success',
      onClick: () => { openWhatsAppShare(shareText); onOpenChange(false); },
    },
    {
      key: 'telegram',
      icon: Send,
      title: 'Telegram',
      subtitle: publicUrl ? 'Resumen + enlace público de la ficha' : 'Resumen del perfil con enlace a PalomaGest',
      iconClass: 'bg-cyan-500/10 text-cyan-500',
      onClick: () => { openTelegramShare(shareText); onOpenChange(false); },
    },
    {
      key: 'copy',
      icon: Copy,
      title: 'Copiar ficha',
      subtitle: publicUrl ? 'El resumen con el enlace, al portapapeles' : 'El resumen queda en el portapapeles',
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
          className="w-full max-w-md bg-background rounded-t-[40px] p-6 pb-8 space-y-5 max-h-[88vh] overflow-y-auto no-scrollbar"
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

          {/* v4.4.0 — enlace público de la ficha */}
          <div className="glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-xl bg-violet-500/10 text-violet-400 flex items-center justify-center shrink-0">
                <QrCode className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black uppercase tracking-widest">Enlace público</p>
                <p className="text-[10px] text-muted-foreground leading-snug">
                  {publicUrl
                    ? 'Activo: PDF con QR y mensajes con URL'
                    : 'Página web con la ficha — sin instalar nada'}
                </p>
              </div>
              {shareToken && (
                <span className="flex items-center gap-1 text-[9px] font-black uppercase text-success">
                  <span className="size-1.5 bg-success rounded-full breathe" /> Activo
                </span>
              )}
            </div>

            {publicUrl ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate text-[10px] font-bold bg-muted/50 rounded-lg px-3 py-2.5 text-primary">
                    {publicUrl}
                  </code>
                  <button
                    onClick={() => { void copyLink(); }}
                    aria-label="Copiar enlace"
                    className="size-10 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center"
                  >
                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  </button>
                </div>

                {/* v4.9.0 (PG-24): opt-in de observaciones en la ficha
                    pública — OFF por defecto (privacidad). El cambio se
                    persiste en el enlace vivo al instante. */}
                <label className="flex items-start gap-2.5 rounded-xl bg-muted/30 p-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeObservations}
                    disabled={busy !== null}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIncludeObservations(next);
                      // Persistir el flag en el enlace vivo (best-effort;
                      // si falla, se revierte el interruptor)
                      void (async () => {
                        try {
                          const res = await apiFetch(`/api/pigeons/${pigeon.id}/share`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ includeObservations: next }),
                            signal: AbortSignal.timeout(20_000),
                          });
                          if (!res.ok) {
                            setIncludeObservations(!next);
                            const d = await res.json().catch(() => ({}));
                            toast.error(d.error || 'No se pudo actualizar el enlace');
                          } else {
                            toast.success(next
                              ? 'Las observaciones se mostrarán en la ficha pública'
                              : 'Las observaciones quedaron excluidas de la ficha pública');
                          }
                        } catch {
                          setIncludeObservations(!next);
                          toast.error('Error de red al actualizar el enlace');
                        }
                      })();
                    }}
                    className="mt-0.5 size-4 accent-primary shrink-0"
                  />
                  <span className="text-[10px] leading-snug font-bold text-muted-foreground">
                    Incluir las observaciones del ejemplar en la ficha pública
                    <span className="block text-muted-foreground/60 font-medium mt-0.5">
                      Desactivado por defecto: las notas médicas y privadas no se publican salvo que lo actives.
                    </span>
                  </span>
                </label>

                <p className="text-[9px] leading-snug font-bold text-muted-foreground/60">
                  Cualquier persona con el enlace puede ver esta ficha (no se publica tu nombre, ubicación ni contacto). Puedes desactivarlo cuando quieras.
                </p>

                <button
                  onClick={() => { void disablePublicLink(); }}
                  disabled={busy !== null}
                  className="w-full h-10 rounded-xl bg-destructive/10 text-destructive text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  {busy === 'disable-link' ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Link2Off className="size-4" />
                  )}
                  Desactivar enlace
                </button>
              </div>
            ) : (
              <button
                onClick={() => { void enablePublicLink(); }}
                disabled={busy !== null}
                className="w-full h-11 rounded-xl bg-primary text-white text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-primary/20 disabled:opacity-40"
              >
                {busy === 'enable-link' ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Link2 className="size-4" />
                )}
                Activar enlace público
              </button>
            )}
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
            funciona sin conexión. La página pública solo muestra los datos
            básicos del ejemplar y el nombre del palomar — nunca tu contacto.
          </p>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
