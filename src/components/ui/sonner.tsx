"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="top-center"
      toastOptions={{
        style: {
          background: 'oklch(0.18 0.03 280 / 0.95)',
          backdropFilter: 'blur(20px) saturate(180%)',
          border: '1px solid oklch(0.65 0.29 350 / 0.3)',
          borderRadius: '1rem',
          color: 'oklch(0.97 0.01 280)',
          boxShadow: '0 0 30px -5px oklch(0.65 0.29 350 / 0.3), 0 4px 12px -2px rgb(0 0 0 / 0.3)',
        },
        classNames: {
          toast: '!rounded-2xl !border !border-primary/30 !bg-card/95 !backdrop-blur-xl',
          title: '!text-foreground !font-black !uppercase !tracking-wider',
          description: '!text-muted-foreground',
          success: '!border-success/40',
          error: '!border-destructive/40',
          warning: '!border-warning/40',
        },
      }}
      style={
        {
          "--normal-bg": "oklch(0.18 0.03 280 / 0.95)",
          "--normal-text": "oklch(0.97 0.01 280)",
          "--normal-border": "oklch(0.65 0.29 350 / 0.3)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
