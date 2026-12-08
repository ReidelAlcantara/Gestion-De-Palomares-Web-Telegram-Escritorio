// ============================================
// ÁRBOL GENEALÓGICO (5 GENERACIONES) - PalomaGest v4.28.0 (V5 Fase B)
// ============================================
// Dibuja el pedigrí del ejemplar: tatarabuelos (16) → bisabuelos (8)
// → abuelos (4) → padres (2) → la paloma. V4.4.0 dibujaba 3
// generaciones; la Fase B del plan V5 extiende a 5 (31 posiciones).
//
// Decisión de UI (móvil primero — el árbol completo de 16 columnas no
// cabe en 375 px): las generaciones 4-5 se muestran como SECCIÓN
// PLEGABLE «Profundidad de línea» con chips compactos, no como grid
// gigante: el criador ve la línea profunda SIN scroll horizontal y
// el árbol clásico (3 gen) sigue idéntico para no re-aprender el
// gesto. Los huecos son nodos fantasma "Desconocido/a".
//
// Cada nodo navega al perfil de esa paloma (mismo gesto que v4.4.0).
// Datos: GET /api/pigeons/[id]/pedigree (campos nuevos opcionales
// greatGrandparents/greatGreatGrandparents — servidor nuevo, cliente
// tolera su ausencia si el árbol vino de un espejo offline viejo).
// ============================================
'use client';

import { useState } from 'react';
import { Bird, ChevronDown, Dna } from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { getSexLabel } from '@/lib/age-calculator';

export interface PedigreeNodeDto {
  id: string;
  name: string;
  color: string;
  breed: string | null;
  sex: string;
  role: string;
  ringNumber: string | null;
}

/** Nodo compacto de generaciones 4-5 (contrato de la API V5 Fase B). */
export interface DeepPedigreeNodeDto {
  id: string;
  name: string;
  ringNumber: string | null;
  slot: number;
}

export interface PedigreeTreeDto {
  pigeon: PedigreeNodeDto;
  father: PedigreeNodeDto | null;
  mother: PedigreeNodeDto | null;
  paternalGrandfather: PedigreeNodeDto | null;
  paternalGrandmother: PedigreeNodeDto | null;
  maternalGrandfather: PedigreeNodeDto | null;
  maternalGrandmother: PedigreeNodeDto | null;
  /** V5 Fase B: 5 (servidor nuevo); undefined = espejo offline v4. */
  generations?: number;
  /** V5 Fase B: bisabuelos (8 posiciones; null = hueco). */
  greatGrandparents?: (DeepPedigreeNodeDto | null)[];
  /** V5 Fase B: tatarabuelos (16 posiciones; null = hueco). */
  greatGreatGrandparents?: (DeepPedigreeNodeDto | null)[];
}

interface PedigreeTreeProps {
  tree: PedigreeTreeDto;
}

function NodeCard({
  node,
  label,
  ghostText,
}: {
  node: PedigreeNodeDto | null;
  label: string;
  ghostText: string;
}) {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  if (!node) {
    return (
      <div className="p-2.5 rounded-xl border border-dashed border-border/40 bg-muted/10 text-center">
        <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground/50">{label}</p>
        <p className="text-[10px] font-bold text-muted-foreground/40 italic mt-0.5">{ghostText}</p>
      </div>
    );
  }
  return (
    <button
      onClick={() => {
        setSelectedPigeonId(node.id);
        navigate('mi-palomar-profile');
      }}
      className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-left hover:bg-white/10 transition-colors w-full"
    >
      <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground/60">
        {label}
      </p>
      <p className="text-[11px] font-black truncate leading-tight mt-0.5">{node.name}</p>
      <p className="text-[8px] font-bold uppercase text-muted-foreground truncate">
        {node.color}
        {node.ringNumber ? ` · ${node.ringNumber}` : ''}
      </p>
    </button>
  );
}

/** Chip de un ancestro profundo (gen 4-5): compacto, navegable. */
function DeepChip({ node, gen }: { node: DeepPedigreeNodeDto | null; gen: number }) {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  if (!node) {
    return (
      <span className="px-2 py-1 rounded-lg border border-dashed border-border/30 text-[9px] font-bold text-muted-foreground/40 italic">
        ?
      </span>
    );
  }
  return (
    <button
      onClick={() => {
        setSelectedPigeonId(node.id);
        navigate('mi-palomar-profile');
      }}
      title={`Gen ${gen} · ${node.ringNumber ? node.ringNumber + ' · ' : ''}${node.name}`}
      className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[9px] font-bold text-foreground/90 hover:bg-white/10 transition-colors truncate max-w-full"
    >
      {node.name}
    </button>
  );
}

export function PedigreeTree({ tree }: PedigreeTreeProps) {
  const [deepOpen, setDeepOpen] = useState(false);
  const hasAnyGrandparent = Boolean(
    tree.paternalGrandfather ||
    tree.paternalGrandmother ||
    tree.maternalGrandfather ||
    tree.maternalGrandmother
  );
  const hasParents = Boolean(tree.father || tree.mother);

  // V5 Fase B: ancestros profundos (pueden no existir en espejos viejos)
  const greats = tree.greatGrandparents ?? [];
  const greatGreats = tree.greatGreatGrandparents ?? [];
  const knownGreats = greats.filter(Boolean).length;
  const knownGreatGreats = greatGreats.filter(Boolean).length;
  const hasDeep = knownGreats > 0 || knownGreatGreats > 0;

  if (!hasParents && !hasAnyGrandparent && !hasDeep) return null;

  return (
    <div className="glass-card p-5 rounded-2xl space-y-3">
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
        <Bird className="size-3" /> Pedigree · {tree.generations ?? 3} Generaciones
      </p>

      {/* Gen 3 — abuelos (2×2: lado paterno arriba-izquierda) */}
      {hasAnyGrandparent && (
        <div className="grid grid-cols-2 gap-2">
          <NodeCard node={tree.paternalGrandfather} label="Abuelo paterno" ghostText="Desconocido" />
          <NodeCard node={tree.paternalGrandmother} label="Abuela paterna" ghostText="Desconocida" />
          <NodeCard node={tree.maternalGrandfather} label="Abuelo materno" ghostText="Desconocido" />
          <NodeCard node={tree.maternalGrandmother} label="Abuela materna" ghostText="Desconocida" />
        </div>
      )}

      {/* Conectores */}
      <div className="flex justify-around text-muted-foreground/30">
        <ChevronDown className="size-3.5" />
        <ChevronDown className="size-3.5" />
      </div>

      {/* Gen 2 — padres */}
      <div className="grid grid-cols-2 gap-2">
        <NodeCard node={tree.father} label="♂ Padre" ghostText="Desconocido" />
        <NodeCard node={tree.mother} label="♀ Madre" ghostText="Desconocida" />
      </div>

      {/* Conector central */}
      <div className="flex justify-center text-muted-foreground/30">
        <ChevronDown className="size-3.5" />
      </div>

      {/* Gen 1 — el ejemplar */}
      <button
        onClick={() => {
          useAppStore.getState().setSelectedPigeonId(tree.pigeon.id);
        }}
        className="w-full p-3 rounded-xl bg-primary/10 border border-primary/20 flex items-center gap-3 hover:bg-primary/20 transition-colors"
      >
        <div className="size-9 rounded-lg bg-primary/20 text-primary flex items-center justify-center shrink-0 font-black text-xs">
          {tree.pigeon.name.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0 text-left">
          <p className="text-xs font-black truncate">{tree.pigeon.name}</p>
          <p className="text-[8px] font-bold uppercase text-muted-foreground truncate">
            {tree.pigeon.color} · {getSexLabel(tree.pigeon.sex)}
          </p>
        </div>
      </button>

      {/* V5 Fase B: profundidad de línea (gen 4-5) plegable */}
      {hasDeep && (
        <div className="space-y-2 pt-1">
          <button
            onClick={() => setDeepOpen((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-muted/20 border border-border/20"
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              <Dna className="size-3 text-pink-500" />
              Profundidad de línea · {knownGreats}/8 bis · {knownGreatGreats}/16 tatar
            </span>
            <ChevronDown
              className={`size-3.5 text-muted-foreground transition-transform ${deepOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {deepOpen && (
            <div className="space-y-2.5">
              {knownGreats > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground/70">
                    Gen 4 · Bisabuelos
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {greats.map((n, i) => (
                      <DeepChip key={n ? n.id : `hueco-g4-${i}`} node={n} gen={4} />
                    ))}
                  </div>
                </div>
              )}
              {knownGreatGreats > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground/70">
                    Gen 5 · Tatarabuelos
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {greatGreats.map((n, i) => (
                      <DeepChip key={n ? n.id : `hueco-g5-${i}`} node={n} gen={5} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
