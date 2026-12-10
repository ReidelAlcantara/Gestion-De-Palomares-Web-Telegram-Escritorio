// ============================================
// COMMAND PALETTE - PalomaGest
// ============================================
// Búsqueda global con atajo Ctrl+K / Cmd+K
// Permite navegar rápidamente a cualquier pantalla,
// registrar entidades o ejecutar acciones.
//
// Inspirado en VS Code Command Palette y Linear.
// ============================================
'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Home,
  Heart,
  Pill,
  Target,
  DollarSign,
  BarChart3,
  Settings,
  Key,
  Bird,
  Plus,
  CornerDownLeft,
  X,
  Bot,
} from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';

// ============================================
// Definición de comandos disponibles
// ============================================
interface Command {
  id: string;
  label: string;
  description?: string;
  icon: React.ElementType;
  category: 'Navegación' | 'Acciones' | 'Configuración';
  action: () => void;
  keywords?: string[];
}

export function CommandPalette() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [pigeonResults, setPigeonResults] = useState<any[]>([]);
  const [searchingPigeons, setSearchingPigeons] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // v4.3.1 (auditoría): guard de secuencia — una respuesta asíncrona obsoleta
  // no puede sobrescribir los resultados de una búsqueda más reciente
  const searchSeqRef = useRef(0);
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  // ============================================
  // Búsqueda de palomas cuando el query tiene 2+ caracteres
  // (los resultados se filtran al render por longitud del query;
  //  no hace falta limpiar el estado sincrónicamente en el effect)
  // ============================================
  const trimmedQuery = query.trim();
  const visiblePigeonResults = trimmedQuery.length >= 2 ? pigeonResults : [];

  useEffect(() => {
    if (!query.trim() || query.trim().length < 2) {
      return;
    }

    const timeout = setTimeout(async () => {
      // v4.3.1 (auditoría): secuencia del fetch — si el usuario vuelve a
      // escribir antes de que responda, la respuesta vieja se descarta
      const seq = ++searchSeqRef.current;
      setSearchingPigeons(true);
      try {
        const res = await apiFetch(`/api/pigeons?search=${encodeURIComponent(query.trim())}&limit=5`);
        if (seq !== searchSeqRef.current) return;
        if (res.ok) {
          const data = await res.json();
          setPigeonResults(data);
        }
      } catch {
        if (seq === searchSeqRef.current) setPigeonResults([]);
      } finally {
        if (seq === searchSeqRef.current) setSearchingPigeons(false);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [query]);

  // ============================================
  // Atajo de teclado Ctrl+K / Cmd+K
  // ============================================
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsOpen(prev => !prev);
      }
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // F2 (mini-app QvaPay): la acción "search" de la barra superior
    // nativa de QvaPay llega como evento (el header propio está oculto)
    const handleOpenSearch = () => setIsOpen(true);
    window.addEventListener('palomagest:open-search', handleOpenSearch);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('palomagest:open-search', handleOpenSearch);
    };
  }, [isOpen]);

  // ============================================
  // Focus al input cuando se abre
  // ============================================
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
        setQuery('');
        setSelectedIndex(0);
      }, 50);
    }
  }, [isOpen]);

  // ============================================
  // Lista de comandos
  // ============================================
  const commands: Command[] = useMemo(() => [
    // Navegación
    { id: 'nav-dashboard', label: 'Dashboard', description: 'Ir al inicio', icon: Home, category: 'Navegación', action: () => navigate('dashboard'), keywords: ['inicio', 'home', 'panel'] },
    { id: 'nav-palomar', label: 'Mi Palomar', description: 'Ver mis palomas', icon: Bird, category: 'Navegación', action: () => navigate('mi-palomar'), keywords: ['palomas', 'aves', 'ejemplares'] },
    { id: 'nav-reproduccion', label: 'Reproducción', description: 'Gestión de crías', icon: Heart, category: 'Navegación', action: () => navigate('reproduccion'), keywords: ['cria', 'cruce', 'huevos', 'pichones'] },
    { id: 'nav-tratamientos', label: 'Tratamientos', description: 'Control médico', icon: Pill, category: 'Navegación', action: () => navigate('tratamientos'), keywords: ['medico', 'medicamento', 'enfermedad', 'salud'] },
    { id: 'nav-capturas', label: 'Capturas', description: 'Registro de capturas', icon: Target, category: 'Navegación', action: () => navigate('capturas'), keywords: ['caceria', 'captura'] },
    { id: 'nav-compra-venta', label: 'Compra y Venta', description: 'Finanzas del palomar', icon: DollarSign, category: 'Navegación', action: () => navigate('compra-venta'), keywords: ['finanzas', 'transaccion', 'dinero', 'compra', 'venta'] },
    { id: 'nav-estadisticas', label: 'Estadísticas', description: 'Análisis y gráficos', icon: BarChart3, category: 'Navegación', action: () => navigate('estadisticas'), keywords: ['graficos', 'analisis', 'datos', 'reportes'] },
    // V5 Fase G (P5): el copiloto IA en la paleta de comandos
    { id: 'nav-copiloto', label: 'Copiloto IA', description: 'Pregunta a tu palomar', icon: Bot, category: 'Navegación', action: () => navigate('copiloto'), keywords: ['copiloto', 'ia', 'asistente', 'chat', 'inteligencia'] },
    // Acciones
    { id: 'add-pigeon', label: 'Registrar Paloma', description: 'Agregar nueva ave', icon: Plus, category: 'Acciones', action: () => { setSelectedPigeonId(null); navigate('mi-palomar-add'); }, keywords: ['nueva', 'agregar', 'crear', 'paloma'] },
    { id: 'add-breeding', label: 'Nueva Cría', description: 'Registrar reproducción', icon: Plus, category: 'Acciones', action: () => navigate('reproduccion-add'), keywords: ['cruce', 'reproduccion', 'crear'] },
    { id: 'add-treatment', label: 'Nuevo Tratamiento', description: 'Registrar tratamiento médico', icon: Plus, category: 'Acciones', action: () => navigate('tratamientos-add'), keywords: ['medicamento', 'medico', 'crear'] },
    { id: 'add-transaction', label: 'Nueva Transacción', description: 'Registrar compra o venta', icon: Plus, category: 'Acciones', action: () => navigate('compra-venta-add'), keywords: ['compra', 'venta', 'dinero', 'finanzas'] },
    // Configuración
    { id: 'nav-configuracion', label: 'Configuración', description: 'Ajustes de la app', icon: Settings, category: 'Configuración', action: () => navigate('configuracion'), keywords: ['ajustes', 'preferencias', 'perfil'] },
    { id: 'nav-licencia', label: 'Licencia', description: 'Gestión de suscripción', icon: Key, category: 'Configuración', action: () => navigate('licencia'), keywords: ['suscripcion', 'premium', 'pago'] },
  ], [navigate, setSelectedPigeonId]);

  // ============================================
  // Filtrar comandos por query
  // ============================================
  const filteredCommands = useMemo(() => {
    if (!query.trim()) return commands;
    const q = query.toLowerCase();
    return commands.filter(cmd =>
      cmd.label.toLowerCase().includes(q) ||
      cmd.description?.toLowerCase().includes(q) ||
      cmd.category.toLowerCase().includes(q) ||
      cmd.keywords?.some(k => k.includes(q))
    );
  }, [query, commands]);

  // Nota: la selección se resetea en el onChange del input (manejador
  // de evento) — no se necesita un effect que observe el query.

  // ============================================
  // Navegación con teclado
  // (v4.3.1 auditoría: el índice cubre TAMBIÉN los resultados de palomas,
  //  en el mismo orden en que se renderizan — palomas primero, luego los
  //  comandos agrupados, igual que calcula globalIndex en el render)
  // ============================================
  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Lista plana combinada en orden de render (palomas + comandos filtrados)
    const combined: Array<{ kind: 'pigeon'; id: string } | { kind: 'command'; cmd: Command }> = [
      ...visiblePigeonResults.map((p) => ({ kind: 'pigeon' as const, id: p.id as string })),
      ...filteredCommands.map((cmd) => ({ kind: 'command' as const, cmd })),
    ];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, combined.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = combined[selectedIndex];
      if (item) {
        if (item.kind === 'pigeon') {
          // Enter sobre una paloma: misma acción que su onClick (perfil)
          setSelectedPigeonId(item.id);
          navigate('mi-palomar-profile');
        } else {
          item.cmd.action();
        }
        setIsOpen(false);
      }
    }
  };

  // Agrupar por categoría
  const grouped = useMemo(() => {
    const groups: Record<string, Command[]> = {};
    filteredCommands.forEach(cmd => {
      if (!groups[cmd.category]) groups[cmd.category] = [];
      groups[cmd.category].push(cmd);
    });
    return groups;
  }, [filteredCommands]);

  // Índice global para resaltar selección
  let globalIndex = -1;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-start justify-center pt-[15vh] px-4"
          onClick={() => setIsOpen(false)}
        >
          {/* Backdrop con tinte violeta */}
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" style={{ background: 'radial-gradient(circle at center, oklch(0.13 0.025 280 / 0.8), oklch(0.10 0.03 280 / 0.95))' }} />

          {/* Palette */}
          <motion.div
            initial={{ scale: 0.95, y: -20, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.95, y: -20, opacity: 0 }}
            transition={{ type: 'spring' as const, stiffness: 300, damping: 25 }}
            onClick={e => e.stopPropagation()}
            className="relative w-full max-w-xl glass-card-premium rounded-3xl overflow-hidden shadow-2xl holo-border"
            style={{ boxShadow: '0 0 60px -10px oklch(0.65 0.29 350 / 0.4), 0 0 100px -20px oklch(0.78 0.18 200 / 0.3)' }}
          >
            {/* Input */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-primary/20">
              <Search className="size-5 text-neon-cyan shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => { setQuery(e.target.value); setSelectedIndex(0); }}
                onKeyDown={handleKeyDown}
                placeholder="Buscar palomas, pantallas, acciones... (Ctrl+K)"
                className="flex-1 bg-transparent outline-none text-sm font-medium placeholder:text-muted-foreground/60 text-foreground"
              />
              <kbd className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/50 text-[10px] font-bold text-muted-foreground uppercase tracking-wider border border-border/30">
                <X className="size-2.5" /> Cerrar
              </kbd>
            </div>

            {/* Resultados */}
            <div className="max-h-[50vh] overflow-y-auto premium-scrollbar p-2">
              {/* Resultados de búsqueda de palomas */}
              {(visiblePigeonResults.length > 0 || searchingPigeons) && query.trim().length >= 2 && (
                <div className="mb-2">
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/50 px-3 py-2 flex items-center gap-2">
                    <Bird className="size-3" /> Palomas
                    {searchingPigeons && <span className="animate-pulse text-neon-cyan">buscando...</span>}
                  </p>
                  {visiblePigeonResults.map((pigeon) => {
                    globalIndex++;
                    const isSelected = globalIndex === selectedIndex;
                    return (
                      <button
                        key={`pigeon-${pigeon.id}`}
                        onClick={() => {
                          setSelectedPigeonId(pigeon.id);
                          navigate('mi-palomar-profile');
                          setIsOpen(false);
                        }}
                        onMouseEnter={() => setSelectedIndex(globalIndex)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors text-left ${
                          isSelected ? 'bg-primary/10 text-primary' : 'hover:bg-muted/50'
                        }`}
                      >
                        <div className={`size-8 rounded-lg flex items-center justify-center shrink-0 overflow-hidden ${isSelected ? 'bg-primary/20' : 'bg-muted/50'}`}>
                          {pigeon.photo ? (
                            <img src={pigeon.photo} alt="" className="size-full object-cover" />
                          ) : (
                            <Bird className={`size-4 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-foreground truncate">{pigeon.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {pigeon.color} · {pigeon.sex === 'MALE' ? '♂ Macho' : pigeon.sex === 'FEMALE' ? '♀ Hembra' : '? Sin definir'}
                          </p>
                        </div>
                        {isSelected && <CornerDownLeft className="size-3.5 text-primary shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Comandos de navegación/acciones */}
              {filteredCommands.length === 0 && visiblePigeonResults.length === 0 && !searchingPigeons ? (
                <div className="p-8 text-center">
                  <Search className="size-8 text-muted-foreground/20 mx-auto mb-2" />
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                    Sin resultados para "{query}"
                  </p>
                </div>
              ) : (
                Object.entries(grouped).map(([category, cmds]) => (
                  <div key={category} className="mb-2">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/50 px-3 py-2">
                      {category}
                    </p>
                    {cmds.map(cmd => {
                      globalIndex++;
                      const isSelected = globalIndex === selectedIndex;
                      return (
                        <button
                          key={cmd.id}
                          onClick={() => {
                            cmd.action();
                            setIsOpen(false);
                          }}
                          onMouseEnter={() => setSelectedIndex(globalIndex)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors text-left ${
                            isSelected
                              ? 'bg-primary/10 text-primary'
                              : 'hover:bg-muted/50'
                          }`}
                        >
                          <div className={`size-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-primary/20' : 'bg-muted/50'
                          }`}>
                            <cmd.icon className={`size-4 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-foreground truncate">{cmd.label}</p>
                            {cmd.description && (
                              <p className="text-[10px] text-muted-foreground truncate">{cmd.description}</p>
                            )}
                          </div>
                          {isSelected && (
                            <CornerDownLeft className="size-3.5 text-primary shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-2.5 border-t border-border/50 flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-muted-foreground/60">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 rounded bg-muted">↑↓</kbd> Navegar
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 rounded bg-muted">↵</kbd> Seleccionar
                </span>
              </div>
              <span>PalomaGest Command</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
