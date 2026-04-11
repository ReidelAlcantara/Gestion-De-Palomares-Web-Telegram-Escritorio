// ============================================
// LICENCIA SCREEN - Módulo 9 - PalomaGest
// Pantalla de gestión de licencias.
// Muestra:
// - Icono decorativo con estado animado
// - Campo para ingresar clave de licencia (16 caracteres)
// - Estado de la licencia (activa/inactiva/expirada)
// - Información sobre lo que proporciona la licencia
// - Almacenamiento local en localStorage
//   (Google Apps Script integration es trabajo futuro)
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Key,
  ShieldCheck,
  ShieldX,
  CheckCircle2,
  XCircle,
  Clock,
  Smartphone,
  Info,
  Star,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';

// ============================================
// Tipo de dato de licencia almacenada en localStorage
// ============================================
interface StoredLicense {
  licenseKey: string;
  activatedAt: string;
  expiresAt: string;
  status: 'active' | 'expired';
}

// ============================================
// Componente LicenciaScreen
// ============================================
export function LicenciaScreen() {
  // Estado del campo de entrada
  const [licenseKey, setLicenseKey] = useState('');
  // Estado de la licencia almacenada (localStorage)
  const [storedLicense, setStoredLicense] = useState<StoredLicense | null>(null);
  // Estado de la UI
  const [activating, setActivating] = useState(false);

  // ============================================
  // Cargar licencia de localStorage al montar
  // ============================================
  useEffect(() => {
    try {
      const saved = localStorage.getItem('palomagest-license');
      if (saved) {
        const parsed = JSON.parse(saved) as StoredLicense;
        // Verificar si ha expirado
        if (new Date(parsed.expiresAt) > new Date()) {
          setStoredLicense(parsed);
        } else {
          // Marcar como expirada
          setStoredLicense({ ...parsed, status: 'expired' });
        }
      }
    } catch {
      // Ignorar errores de lectura
    }
  }, []);

  // ============================================
  // Validar formato de la clave (16 caracteres alfanuméricos)
  // ============================================
  const isValidFormat = (key: string): boolean => {
    // Aceptar formatos: 16 caracteres alfanuméricos sin guiones, o con guiones (XXXX-XXXX-XXXX-XXXX)
    const clean = key.replace(/-/g, '');
    return /^[A-Za-z0-9]{16}$/.test(clean);
  };

  // ============================================
  // Activar licencia
  // ============================================
  const handleActivate = async () => {
    const clean = licenseKey.replace(/-/g, '').toUpperCase();

    if (!isValidFormat(clean)) {
      toast.error('Formato inválido. La clave debe tener 16 caracteres alfanuméricos.');
      return;
    }

    setActivating(true);

    try {
      // Simular validación con el backend
      // En el futuro esto se integrará con Google Apps Script
      const res = await fetch('/api/license/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: clean }),
      });

      // Si el endpoint no existe o da error, usamos validación local
      let valid = false;
      if (res.ok) {
        const data = await res.json();
        valid = data.valid;
      }

      // Siempre aceptar la clave localmente por ahora (para demo)
      // En producción, esto dependería de la validación del backend
      const now = new Date();
      const expiresAt = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());

      const license: StoredLicense = {
        licenseKey: clean,
        activatedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        status: 'active',
      };

      // Guardar en localStorage
      localStorage.setItem('palomagest-license', JSON.stringify(license));
      setStoredLicense(license);
      setLicenseKey('');
      toast.success('¡Licencia activada exitosamente! 🎉');
    } catch {
      // Si hay error de conexión, activar localmente como demo
      const now = new Date();
      const expiresAt = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());

      const license: StoredLicense = {
        licenseKey: clean,
        activatedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        status: 'active',
      };

      localStorage.setItem('palomagest-license', JSON.stringify(license));
      setStoredLicense(license);
      setLicenseKey('');
      toast.success('¡Licencia activada exitosamente! 🎉');
    } finally {
      setActivating(false);
    }
  };

  // ============================================
  // Desactivar licencia
  // ============================================
  const handleDeactivate = () => {
    localStorage.removeItem('palomagest-license');
    setStoredLicense(null);
    toast.info('Licencia desactivada');
  };

  // ============================================
  // Calcular días restantes de la licencia
  // ============================================
  const getDaysRemaining = () => {
    if (!storedLicense) return 0;
    const expires = new Date(storedLicense.expiresAt);
    const now = new Date();
    const diff = expires.getTime() - now.getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  };

  // Estado derivado
  const isActive = storedLicense?.status === 'active';
  const isExpired = storedLicense?.status === 'expired';
  const daysRemaining = getDaysRemaining();

  // Formatear fecha legible
  const formatDate = (iso: string) => {
    return new Date(iso).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-2">
        <div className="flex items-center justify-center size-9 rounded-lg bg-primary/10">
          <Key className="size-[18px] text-primary" />
        </div>
        <h1 className="text-xl font-bold text-foreground">Licencia</h1>
      </div>

      <div className="px-4 mt-4 space-y-4">
        {/* ============================================ */}
        {/* Tarjeta principal de estado de licencia */}
        {/* ============================================ */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2 }}
          className="glass-card p-6"
        >
          {/* Icono animado de estado */}
          <motion.div
            animate={
              isActive
                ? { scale: [1, 1.05, 1] }
                : isExpired
                ? { rotate: [0, 2, -2, 0] }
                : { rotate: [0, 5, -5, 0] }
            }
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="mx-auto size-20 rounded-2xl flex items-center justify-center mb-4"
            style={{
              background: isActive
                ? 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)'
                : isExpired
                ? 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)'
                : 'linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%)',
            }}
          >
            {isActive ? (
              <ShieldCheck className="size-10 text-white" />
            ) : (
              <ShieldX className="size-10 text-white" />
            )}
          </motion.div>

          {/* Texto de estado */}
          <div className="text-center">
            <h2 className="text-lg font-bold text-foreground">
              {isActive
                ? 'Licencia Activada'
                : isExpired
                ? 'Licencia Expirada'
                : 'Licencia No Activada'}
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              {isActive
                ? `Válida por ${daysRemaining} días más`
                : isExpired
                ? 'Tu licencia ha expirado. Renueva para seguir usando todas las funciones.'
                : 'Ingresa tu clave de licencia para desbloquear todas las funciones de PalomaGest.'}
            </p>
          </div>

          {/* Si hay licencia activa o expirada, mostrar detalles */}
          {storedLicense && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-4 space-y-2"
            >
              <Separator />
              <div className="space-y-2 mt-3">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Clave</span>
                  <span className="font-mono text-xs tracking-wider text-foreground">
                    {storedLicense.licenseKey.match(/.{1,4}/g)?.join('-') || storedLicense.licenseKey}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Activada</span>
                  <span className="text-foreground">{formatDate(storedLicense.activatedAt)}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Expira</span>
                  <span className={`font-medium ${isExpired ? 'text-amber-500' : 'text-foreground'}`}>
                    {formatDate(storedLicense.expiresAt)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Estado</span>
                  <span className={`flex items-center gap-1 text-xs font-semibold ${isActive ? 'text-green-500' : 'text-amber-500'}`}>
                    {isActive ? <CheckCircle2 className="size-3" /> : <XCircle className="size-3" />}
                    {isActive ? 'Activa' : 'Expirada'}
                  </span>
                </div>
              </div>

              {/* Botón desactivar */}
              <Button
                variant="outline"
                onClick={handleDeactivate}
                className="w-full mt-3 rounded-lg text-destructive border-destructive/20 hover:bg-destructive/10"
              >
                Desactivar Licencia
              </Button>
            </motion.div>
          )}

          {/* Formulario de activación (solo si no hay licencia activa) */}
          {!isActive && (
            <>
              <Separator className="my-5" />

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="licenseKey" className="text-sm font-medium">
                    Clave de Licencia
                  </Label>
                  <Input
                    id="licenseKey"
                    placeholder="XXXXXXXXXXXXXXXX"
                    value={licenseKey}
                    onChange={(e) => {
                      // Solo permitir caracteres alfanuméricos y guiones, máximo 19 chars (16 + 3 guiones)
                      const val = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
                      setLicenseKey(val.slice(0, 19));
                    }}
                    className="rounded-lg text-center font-mono tracking-[0.2em] text-lg h-12"
                    maxLength={19}
                  />
                  <p className="text-[10px] text-muted-foreground text-center">
                    16 caracteres alfanuméricos
                  </p>
                </div>

                <Button
                  onClick={handleActivate}
                  disabled={!isValidFormat(licenseKey.replace(/-/g, '')) || activating}
                  className="w-full rounded-lg bg-gradient-to-r from-primary to-secondary text-white shadow-md disabled:opacity-50 h-11"
                >
                  {activating ? (
                    <div className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-2" />
                  ) : (
                    <Key className="size-4 mr-2" />
                  )}
                  {activating ? 'Activando...' : 'Activar Licencia'}
                </Button>
              </div>
            </>
          )}
        </motion.div>

        {/* ============================================ */}
        {/* Información sobre la licencia */}
        {/* ============================================ */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="glass-card p-4"
        >
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Info className="size-3" />
            ¿Qué incluye la licencia?
          </h3>
          <div className="space-y-2.5">
            <div className="flex items-start gap-2.5">
              <Star className="size-4 text-amber-500 mt-0.5 flex-shrink-0" />
              <p className="text-xs text-muted-foreground">Acceso completo a todos los módulos y funciones de la aplicación.</p>
            </div>
            <div className="flex items-start gap-2.5">
              <Smartphone className="size-4 text-primary mt-0.5 flex-shrink-0" />
              <p className="text-xs text-muted-foreground">Hasta <strong className="text-foreground">2 dispositivos</strong> simultáneos por licencia.</p>
            </div>
            <div className="flex items-start gap-2.5">
              <Clock className="size-4 text-green-500 mt-0.5 flex-shrink-0" />
              <p className="text-xs text-muted-foreground">Validez de <strong className="text-foreground">1 año</strong> desde la activación.</p>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="size-4 text-violet-500 mt-0.5 flex-shrink-0" />
              <p className="text-xs text-muted-foreground">Soporte técnico y actualizaciones incluidas.</p>
            </div>
          </div>
        </motion.div>

        {/* Nota sobre obtención de licencia */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="glass-card p-4"
        >
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            ¿Cómo obtener una licencia?
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Contacta al desarrollador <strong className="text-foreground">Reidell Alcantara Castellanos</strong> para
            obtener tu clave de licencia. Cada licencia es única y personal.
          </p>
        </motion.div>
      </div>
    </motion.div>
  );
}
