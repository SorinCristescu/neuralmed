"use client"

import { useTheme } from "@/components/theme-provider"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      // NeuralMed: CRUD feedback surfaces bottom-center, auto-dismisses after
      // a few seconds (animated), and can be dismissed early via the close
      // button.
      position="bottom-center"
      duration={4000}
      closeButton
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        // Per-type backgrounds pulled from the DS status tokens. The trailing
        // `!` (Tailwind v4 important) beats Sonner's inline --normal-* vars.
        classNames: {
          toast: "cn-toast font-mono text-sm tracking-[0.01em]",
          success: "bg-success-soft! text-foreground! border-success!",
          warning: "bg-warning-soft! text-foreground! border-warning!",
          error: "bg-danger-soft! text-foreground! border-destructive!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
