// ============================================
// COMPETICIONES "STATIFY ALPHA" - PalomaGest
// El futuro de la competición colombófila.
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Trophy, Bell, ChevronRight, Target, Activity, Zap, Medal, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function CompeticionesScreen() {
  const futureFeatures = [
    { text: 'Registro de competencias locales e inter', icon: Medal, color: 'text-yellow-500' },
    { text: 'Seguimiento de posiciones en tiempo real', icon: Target, color: 'text-primary' },
    { text: 'Estadísticas avanzadas de rendimiento', icon: Activity, color: 'text-cyan-500' },
    { text: 'Clasificaciones globales y rankings', icon: Zap, color: 'text-amber-500' },
  ];

  return (
    <div className="min-h-screen pb-32 overflow-hidden relative">
      {/* Background Aura */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 size-96 bg-yellow-500/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Header Statify */}
      <div className="px-5 pt-8 pb-4 flex items-center justify-between relative z-10">
         <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-yellow-500/10 flex items-center justify-center border border-yellow-500/20">
               <Trophy className="size-5 text-yellow-500 shadow-glow shadow-yellow-500/40" />
            </div>
            <div>
               <h1 className="text-xl font-black uppercase tracking-tighter">Competiciones</h1>
               <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Arena de Campeones</p>
            </div>
         </div>
         <Badge variant="outline" className="text-[8px] font-black uppercase tracking-widest border-yellow-500/20 text-yellow-600 bg-yellow-500/5">Próximamente</Badge>
      </div>

      {/* Main Content: Hero Area */}
      <div className="px-5 mt-12 flex flex-col items-center">
         <motion.div
           initial={{ scale: 0.8, opacity: 0 }}
           animate={{ scale: 1, opacity: 1 }}
           className="relative"
         >
            {/* Gloss Rings */}
            {[1, 2].map((i) => (
              <motion.div
                 key={i}
                 initial={{ scale: 0.8, opacity: 0 }}
                 animate={{ scale: [1, 1.5], opacity: [0.3, 0] }}
                 transition={{ duration: 4, repeat: Infinity, delay: i * 2 }}
                 className="absolute inset-0 rounded-full border-2 border-yellow-500/20"
              />
            ))}
            
            <motion.div
              animate={{ y: [0, -10, 0] }}
              transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
              className="relative size-32 rounded-[2.5rem] bg-gradient-to-br from-yellow-400 via-yellow-500 to-amber-600 p-1 shadow-2xl shadow-yellow-500/20 flex items-center justify-center group"
            >
               <div className="size-full rounded-[2.3rem] bg-background/20 backdrop-blur-md flex items-center justify-center border border-white/20">
                  <Trophy className="size-16 text-white group-hover:scale-110 transition-transform duration-500" strokeWidth={1} />
               </div>
               <motion.div 
                 animate={{ opacity: [0.5, 1, 0.5] }}
                 transition={{ duration: 2, repeat: Infinity }}
                 className="absolute -top-2 -right-2 size-10 rounded-2xl bg-white shadow-xl flex items-center justify-center"
               >
                  <Star className="size-6 text-amber-500 fill-amber-500" />
               </motion.div>
            </motion.div>
         </motion.div>

         <div className="text-center mt-10 space-y-3">
            <h2 className="text-3xl font-black tracking-tight leading-none uppercase italic">
              Desbloquea el <span className="text-yellow-500">Potencial</span>
            </h2>
            <p className="text-[11px] font-bold text-muted-foreground max-w-[280px] leading-relaxed opacity-60">
              Estamos forjando el entorno más avanzado para el seguimiento de carreras en tiempo real. La gloria espera por tu palomar.
            </p>
         </div>

         {/* Features Grid Statify */}
         <div className="w-full mt-12 grid grid-cols-1 gap-3">
            {futureFeatures.map((item, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.2 + index * 0.1 }}
                className="glass-card p-4 rounded-[1.5rem] flex items-center gap-4 border border-white/5 hover:border-white/10 transition-colors"
              >
                 <div className={`size-10 rounded-xl bg-background/50 flex items-center justify-center ${item.color} shadow-sm`}>
                    <item.icon size={18} />
                 </div>
                 <span className="text-[10px] font-black uppercase tracking-widest text-foreground/80 leading-snug">
                   {item.text}
                 </span>
                 <div className="ml-auto opacity-20">
                    <ChevronRight size={14} />
                 </div>
              </motion.div>
            ))}
         </div>

         {/* Notification Bar */}
         <motion.div 
           initial={{ opacity: 0, y: 20 }}
           animate={{ opacity: 1, y: 0 }}
           transition={{ delay: 0.8 }}
           className="w-full mt-10 p-5 rounded-[2rem] bg-yellow-500/5 border border-yellow-500/10 flex flex-col items-center gap-4"
         >
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-yellow-600">¿Quieres ser el primero en saberlo?</p>
            <Button className="w-full h-14 rounded-2xl bg-yellow-500 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-yellow-500/20">
               <Bell className="size-4 mr-2" />
               Activar Alerta de Lanzamiento
            </Button>
         </motion.div>
      </div>
    </div>
  );
}

function Badge({ children, variant, className }: any) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest ${className}`}>
      {children}
    </span>
  );
}
