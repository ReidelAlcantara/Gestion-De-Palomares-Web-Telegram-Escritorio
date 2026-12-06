// ============================================
// TESTS OnboardingWizard (v4.26.0)
// ============================================
// Cubre el contrato del tour de bienvenida con el encargo del dueño:
//   · first-run (overlay tras la presentación): terminar u OMITIR
//     marca el flag del tour (una sola vez por usuario, también para
//     los registrados antes de la versión) y lleva al dashboard.
//   · replay (Configuración): mismas láminas explicativas, SIN los
//     pasos de setup/seed y SIN tocar flags.
//   · orden de pasos: bienvenida → láminas de módulos → setup (solo
//     first-run) → cierre.
//
// Las transiciones entre láminas van por AnimatePresence (exit +
// enter): en jsdom el montaje de la lámina siguiente llega un tick
// después del click — por eso las verificaciones post-click usan
// findBy* (espera asíncrona), no getBy* síncrono.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// El wizard navega por el store y lee la identidad de AuthProvider:
// se mockean ambos (patrón de tratamientos-calendar-error.test.tsx)
const navigateMock = vi.fn();
const useAppStoreMock = vi.fn();
vi.mock('@/store/app-store', () => ({
  useAppStore: (sel: (s: Record<string, unknown>) => unknown) => useAppStoreMock(sel),
}));

const useAuthMock = vi.fn();
vi.mock('@/components/providers/AuthProvider', () => ({
  useAuth: () => useAuthMock(),
}));

// framer-motion: en jsdom NO hay rAF → las animaciones de exit de
// AnimatePresence jamás terminan y la lámina siguiente nunca monta
// (verificado empíricamente: el DOM quedaba clavado en la salida).
// Se reemplaza por componentes planos: AnimatePresence pasa los
// hijos tal cual (el wizard ya renderiza UNA lámina condicional por
// paso, así que el swap es inmediato) y motion.div/etc devuelven el
// tag plano sin las props de animación (evita warnings de React por
// atributos desconocidos). El timing visual no es objeto de estos
// tests — sí el CONTRATO de pasos, flags y navegación.
vi.mock('framer-motion', async () => {
  const React = await import('react');
  // Props exclusivas de framer-motion (no deben llegar al DOM)
  const MOTION_PROPS = new Set([
    'initial', 'animate', 'exit', 'variants', 'transition',
    'whileTap', 'whileHover', 'whileInView', 'viewport', 'custom',
    'drag', 'dragConstraints', 'dragElastic', 'dragSnapToOrigin',
    'onAnimationStart', 'onAnimationComplete', 'onDragEnd',
    'onViewportEnter', 'onViewportLeave', 'layout', 'layoutId',
  ]);
  const motion = new Proxy({}, {
    get: (_target: Record<string, unknown>, tag: string) => {
      const MotionTag = (props: Record<string, unknown>) => {
        const clean = Object.fromEntries(
          Object.entries(props).filter(([k]) => !MOTION_PROPS.has(k))
        );
        return React.createElement(tag, clean);
      };
      MotionTag.displayName = `motion.${tag}`;
      return MotionTag;
    },
  });
  return {
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});

// Sonner/haptics/Bot API aislados; el seed solo corre si se pulsa
// «Guardar y Cargar» (estos tests nunca lo pulsan)
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/haptics', () => ({
  haptic: { tick: vi.fn(), light: vi.fn(), medium: vi.fn(), success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/platform', () => ({ isOnline: () => false }));
vi.mock('@/lib/sync/catalog', () => ({ catalogCreate: vi.fn() }));
vi.mock('@/lib/seed-data', () => ({ SEED_BASE_LISTS: {} }));

import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';
import { TOUR_KEY, ONBOARDING_KEY } from '@/lib/flow';
import { TOUR_SLIDES } from '@/lib/tour-content';

const USER_ID = 'wizard-test-user';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useAppStoreMock.mockImplementation((sel: (s: Record<string, unknown>) => unknown) =>
    sel({ navigate: navigateMock })
  );
  useAuthMock.mockReturnValue({ user: { id: USER_ID }, isAuthenticated: true });
});

/** Avanza un paso y espera a que la lámina siguiente monte. */
async function advance() {
  fireEvent.click(screen.getByRole('button', { name: /Siguiente|Comenzar/i }));
  // Espera genérica: cualquiera de las láminas que pueden seguir
  await screen.findByRole('button', { name: /Siguiente|Guardar y Cargar|Ir al Dashboard/i });
}

describe('OnboardingWizard — modo first-run (primera vez)', () => {
  it('la lámina inicial es la bienvenida; «Comenzar» muestra el primer módulo', async () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard mode="first-run" onComplete={onComplete} />);

    expect(screen.getByText(/Bienvenido a PalomaGest/i)).toBeInTheDocument();
    await advance();

    // La primera lámina del tour: cómo registrar palomas (encargo)
    expect(await screen.findByText(TOUR_SLIDES[0].title)).toBeInTheDocument();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('OMITIR marca los flags del tour (no vuelve a salir) y lleva al dashboard', () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard mode="first-run" onComplete={onComplete} />);

    fireEvent.click(screen.getByRole('button', { name: /Omitir/i }));

    // Encargo: «no se presenta más a no ser que el usuario lo
    // reproduzca desde Configuración» — omitir también cuenta como
    // visto (si no, reaparecería en cada arranque)
    expect(localStorage.getItem(`${TOUR_KEY}:${USER_ID}`)).toBe('true');
    expect(localStorage.getItem(`${ONBOARDING_KEY}:${USER_ID}`)).toBe('true');
    expect(navigateMock).toHaveBeenCalledWith('dashboard');
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('tras las láminas de módulos viene el setup de listas (primera vez)', async () => {
    render(<OnboardingWizard mode="first-run" onComplete={vi.fn()} />);

    // Bienvenida + 8 láminas de tour → «Colores de Palomas»
    for (let i = 0; i <= TOUR_SLIDES.length; i++) {
      await advance();
    }
    expect(await screen.findByText('Colores de Palomas')).toBeInTheDocument();

    // …y después de las listas está el paso de datos semilla
    await advance(); // → razas
    await advance(); // → seed
    expect(await screen.findByText('Datos Iniciales')).toBeInTheDocument();
  });
});

describe('OnboardingWizard — modo replay (Configuración)', () => {
  it('mismas láminas, SIN setup ni seed, y NO toca flags', async () => {
    render(<OnboardingWizard mode="replay" onComplete={vi.fn()} />);

    expect(screen.getByText(/Tutorial de PalomaGest/i)).toBeInTheDocument();
    await advance();
    expect(await screen.findByText(TOUR_SLIDES[0].title)).toBeInTheDocument();

    // Recorre todas las láminas → llega al cierre SIN pasar por el
    // setup (ni colores ni seed existen en el modo replay)
    for (let i = 0; i < TOUR_SLIDES.length; i++) {
      await advance();
    }
    expect(await screen.findByText(/Recorrido completo/i)).toBeInTheDocument();
    expect(screen.queryByText('Colores de Palomas')).not.toBeInTheDocument();
    expect(screen.queryByText('Datos Iniciales')).not.toBeInTheDocument();

    // El replay no re-marca nada: los flags del tour siguen como
    // estaban (aquí: ausentes, porque el usuario de test es nuevo)
    expect(localStorage.getItem(`${TOUR_KEY}:${USER_ID}`)).toBeNull();
  });

  it('terminar el replay lleva al dashboard y avisa al contenedor', () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard mode="replay" onComplete={onComplete} />);

    fireEvent.click(screen.getByRole('button', { name: /Omitir/i }));

    expect(localStorage.getItem(`${TOUR_KEY}:${USER_ID}`)).toBeNull();
    expect(navigateMock).toHaveBeenCalledWith('dashboard');
    expect(onComplete).toHaveBeenCalledOnce();
  });
});
