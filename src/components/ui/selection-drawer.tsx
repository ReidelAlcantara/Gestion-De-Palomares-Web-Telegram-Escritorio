'use client';

import * as React from 'react';
import { Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';

interface SelectionDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  options: { value: string; label: string }[];
  selectedValue?: string;
  onSelect: (value: string) => void;
  showSearch?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
}

export function SelectionDrawer({
  open,
  onOpenChange,
  title,
  description,
  options,
  selectedValue,
  onSelect,
  showSearch = false,
  searchPlaceholder = 'Buscar...',
  emptyMessage = 'No se encontraron resultados',
}: SelectionDrawerProps) {
  const [searchQuery, setSearchQuery] = React.useState('');

  const filteredOptions = React.useMemo(() => {
    if (!searchQuery) return options;
    return options.filter((opt) =>
      opt.label.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [options, searchQuery]);

  // Resetear búsqueda al cerrar: ajuste de estado durante el render
  // (patrón oficial de React para estado derivado de props, sin effect —
  // ver https://react.dev/learn/you-might-not-need-an-effect)
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setSearchQuery('');
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[85vh]">
        <DrawerHeader className="text-left border-b pb-4">
          <DrawerTitle className="text-xl">{title}</DrawerTitle>
          {description && <DrawerDescription>{description}</DrawerDescription>}
        </DrawerHeader>

        {showSearch && (
          <div className="px-4 py-3 border-b">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 rounded-xl bg-muted/50 border-none focus-visible:ring-1 focus-visible:ring-primary"
              />
            </div>
          </div>
        )}

        <ScrollArea className="flex-1 overflow-y-auto min-h-[300px] max-h-[60vh]">
          <div className="px-2 py-2">
            {filteredOptions.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                <p className="text-sm">{emptyMessage}</p>
              </div>
            ) : (
              <div className="space-y-1">
                {filteredOptions.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => {
                      onSelect(opt.value);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "w-full flex items-center justify-between px-4 py-4 rounded-xl text-left transition-all active:scale-[0.98]",
                      selectedValue === opt.value 
                        ? "bg-primary/10 text-primary font-semibold" 
                        : "hover:bg-muted font-medium text-foreground"
                    )}
                  >
                    <span>{opt.label}</span>
                    {selectedValue === opt.value && (
                      <Check className="h-5 w-5 animate-in zoom-in-50 duration-200" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </ScrollArea>

        <DrawerFooter className="border-t pt-2 pb-6 px-4">
          <DrawerClose asChild>
            <Button variant="outline" className="w-full h-12 rounded-xl text-base font-semibold">
              Cancelar
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
