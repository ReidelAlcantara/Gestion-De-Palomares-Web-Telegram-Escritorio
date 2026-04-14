// ============================================
// REGISTER SCREEN - Pantalla de Registro - PalomaGest
// Formulario de registro que se muestra SOLO UNA VEZ
// después de completar u omitir los tips.
//
// Registro automático con datos de Telegram:
// - Nombre de usuario se autofill desde Telegram
// - Foto de perfil se toma desde Telegram si está disponible
// - El usuario SOLO ingresa el nombre del palomar (opcional)
// - Ubicación (opcional)
//
// Al completar → va al Dashboard
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Bird, MapPin, Camera, User, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { useAppStore } from '@/store/app-store';
import { useTelegram } from '@/components/providers/TelegramProvider';
import { apiFetch } from '@/lib/api';

export function RegisterScreen() {
  // Estado local del formulario
  const [loftName, setLoftName] = useState('');
  const [username, setUsername] = useState('');
  const [location, setLocation] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  // Datos de Telegram
  const { user: telegramUser, initData, isReady } = useTelegram();

  // Estado global
  const setUserData = useAppStore((s) => s.setUserData);
  const setRegistered = useAppStore((s) => s.setRegistered);
  const navigate = useAppStore((s) => s.navigate);

  // Estado de envío
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ============================================
  // Efecto: Autofill con datos de Telegram cuando estén disponibles
  // ============================================
  useEffect(() => {
    if (telegramUser && isReady) {
      // Autofill nombre de usuario desde Telegram
      const defaultName = telegramUser.firstName || 
        telegramUser.username || 
        `Usuario_${telegramUser.id.toString().slice(-4)}`;
      setUsername(defaultName);
      
      // Autofill foto de perfil si está disponible
      if (telegramUser.photoUrl) {
        setPhotoUrl(telegramUser.photoUrl);
      }
    }
  }, [telegramUser, isReady]);

  // Manejar envío del formulario
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Validar que el nombre de usuario sea obligatorio
    if (!username.trim()) return;

    setSubmitting(true);
    setError(null);

    try {
      // 1. Validar que tenemos initData de Telegram
      if (!initData) {
        setError('No se detectaron datos de Telegram. Abre la app desde Telegram.');
        return;
      }

      // 2. Autenticar con Telegram y crear/actualizar usuario
      const res = await fetch('/api/auth/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initData,
          username: username.trim(),
          loftName: loftName.trim() || null,
          location: location.trim() || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        const errorMessage = data.error || 'Error al crear el usuario';
        const debugInfo = data.debug ? `\n\nDetalles: ${JSON.stringify(data.debug, null, 2)}` : '';
        setError(errorMessage + debugInfo);
        console.error('[RegisterScreen] Error del servidor:', data);
        return;
      }

      const authData = await res.json();

      // 3. Sembrar datos iniciales (enfermedades, medicamentos, colores, etc.)
      // Usamos apiFetch para que incluya automáticamente initData (Telegram) y el backend sepa de quién es el seed
      await apiFetch('/api/seed', { method: 'POST' });

      // 4. Guardar datos del usuario en el store (persistido en localStorage)
      setUserData({
        loftName: loftName.trim() || null,
        username: username.trim(),
        loftPhoto: photoUrl,
        location: location.trim() || null,
      });
      setRegistered(true);
      navigate('dashboard');
    } catch (err) {
      console.error('Error al registrar:', err);
      setError('Error de conexión. Intenta de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  // Verificar si el formulario es válido para habilitar el botón
  const isValid = username.trim().length > 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -30 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="min-h-screen flex flex-col p-4"
    >
      <div className="flex-1 flex flex-col items-center justify-center">
        {/* Título de registro */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="text-center mb-6"
        >
          {/* Icono decorativo */}
          <div className="inline-flex items-center justify-center size-14 rounded-2xl bg-gradient-to-br from-primary to-secondary mb-3 shadow-md">
            <Bird className="size-7 text-white" strokeWidth={1.5} />
          </div>
          <h1 className="text-2xl font-bold text-foreground">
            Registra tu Palomar
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Cuéntanos sobre ti y tu palomar
          </p>
        </motion.div>

        {/* Tarjeta de formulario con glassmorphism */}
        <motion.form
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2, duration: 0.3 }}
          onSubmit={handleSubmit}
          className="w-full max-w-sm glass-card p-6 space-y-5"
        >
          {/* Foto del palomar (avatar con overlay de cámara) */}
          <div className="flex flex-col items-center gap-2">
            <div className="relative group cursor-pointer">
              <Avatar className="size-20 border-2 border-dashed border-muted-foreground/30">
                <AvatarImage src={photoUrl || undefined} alt={username} />
                <AvatarFallback className="bg-muted text-muted-foreground">
                  {photoUrl ? <User className="size-6" /> : <Camera className="size-6" />}
                </AvatarFallback>
              </Avatar>
              {/* Overlay al pasar el cursor */}
              <div className="absolute inset-0 rounded-full bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera className="size-5 text-white" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Toca para agregar foto del palomar
            </p>
          </div>

          <Separator />

          {/* Campo: Nombre del Palomar */}
          <div className="space-y-1.5">
            <Label htmlFor="loftName" className="text-sm">
              <Building2 className="size-3.5 inline mr-1.5" />
              Nombre del Palomar
            </Label>
            <Input
              id="loftName"
              placeholder="Ej: Team Pelirrata"
              value={loftName}
              onChange={(e) => setLoftName(e.target.value)}
              className="rounded-lg"
            />
          </div>

          {/* Campo: Nombre de Usuario (OBLIGATORIO) - Autofill desde Telegram */}
          <div className="space-y-1.5">
            <Label htmlFor="username" className="text-sm">
              <User className="size-3.5 inline mr-1.5" />
              Nombre de Usuario
              <span className="text-destructive ml-0.5">*</span>
              {telegramUser && (
                <span className="text-[10px] text-muted-foreground ml-1">
                  (desde Telegram)
                </span>
              )}
            </Label>
            <Input
              id="username"
              placeholder="Tu nombre real"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="rounded-lg"
            />
          </div>

          {/* Campo: Ubicación */}
          <div className="space-y-1.5">
            <Label htmlFor="location" className="text-sm">
              <MapPin className="size-3.5 inline mr-1.5" />
              Ubicación
            </Label>
            <Input
              id="location"
              placeholder="Dirección del palomar"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="rounded-lg"
            />
          </div>

          {/* Botón principal: Comenzar */}
          {error && (
            <p className="text-xs text-destructive text-center">{error}</p>
          )}
          <Button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full rounded-lg bg-gradient-to-r from-primary to-secondary text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50"
          >
            {submitting ? (
              <div className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1" />
            ) : null}
            {submitting ? 'Registrando...' : 'Comenzar'}
          </Button>
        </motion.form>
      </div>
    </motion.div>
  );
}
