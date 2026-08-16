"use client"

import { useToast } from "@/hooks/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, variant, ...props }) {
        // Color del glow según el tipo de toast (aurora synthwave)
        const isDestructive = variant === 'destructive'
        const glowColor = isDestructive
          ? 'oklch(0.62 0.28 25)'   // rojo neón
          : 'oklch(0.65 0.22 160)'  // esmeralda (success)

        return (
          <Toast key={id} variant={variant} {...props}>
            {/* Barra superior neón del color del toast */}
            <div
              className="absolute top-0 left-0 right-0 h-[2px]"
              style={{
                background: `linear-gradient(90deg, ${glowColor}, oklch(0.78 0.18 200))`,
                boxShadow: `0 0 8px ${glowColor}`,
              }}
            />
            <div className="grid gap-1 relative z-10">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
