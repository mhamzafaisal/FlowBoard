'use client'
// Theme provider — wraps `next-themes` with our defaults.
// `attribute="data-theme"` sets `data-theme="light" | "dark"` on <html>,
// which matches the `:root[data-theme="dark"]` selector in globals.css and
// Tailwind's custom dark-mode selector. Persisted as `tf_theme`.

import { ThemeProvider as NextThemesProvider } from 'next-themes'
import type { ReactNode } from 'react'

export default function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="data-theme"
      defaultTheme="light"
      enableSystem={false}
      storageKey="tf_theme"
      disableTransitionOnChange={false}
    >
      {children}
    </NextThemesProvider>
  )
}
