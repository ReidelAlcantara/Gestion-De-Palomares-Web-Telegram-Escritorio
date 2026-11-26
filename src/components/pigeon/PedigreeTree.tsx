// ============================================
// ÁRBOL GENEALÓGICO (3 GENERACIONES) - PalomaGest v4.4.0
// ============================================
// Dibuja el pedigree del ejemplar: abuelos (2×2) → padres (1×2) →
// la paloma. Cada nodo navega al perfil de esa paloma (mismo gesto
// que la lista de descendencia). Los huecos se muestran como nodos
// fantasma "Desconocido/a" — un criador ve de un vistazo qué rama
// le falta por registrar.
// Datos: GET /api/pigeons/[id]/pedigree (la pantalla lo carga).
// ============================================
'use client';

import { Bird, ChevronDown } from 'lucide-react';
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

export interface PedigreeTreeDto {
  pigeon: PedigreeNodeDto;
  father: PedigreeNodeDto | null;
  mother: PedigreeNodeDto | null;
  paternalGrandfather: PedigreeNodeDto | null;
  paternalGrandmother: PedigreeNodeDto | null;
  maternalGrandfather: PedigreeNodeDto | null;
  maternalGrandmother: PedigreeNodeDto | null;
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

export function PedigreeTree({ tree }: PedigreeTreeProps) {
  const hasAnyGrandparent = Boolean(
    tree.paternalGrandfather ||
    tree.paternalGrandmother ||
    tree.maternalGrandfather ||
    tree.maternalGrandmother
  );
  const hasParents = Boolean(tree.father || tree.mother);
  if (!hasParents && !hasAnyGrandparent) return null;

  return (
    <div className="glass-card p-5 rounded-2xl space-y-3">
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
        <Bird className="size-3" /> Pedigree · 3 Generaciones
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
    </div>
  );
}
