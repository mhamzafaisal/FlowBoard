'use client'
// Floating theme toggle — fixed to the bottom-right of every page.
// Pulls colors from the Slate & Citron palette: a soft surface pill with a
// 1px line border, the primary color on the moon (dark mode) and the accent
// citron on the sun (light mode). Icon cross-fades with a 500ms rotate+scale.

import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { Moon, Sun } from 'lucide-react'

export default function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // Until next-themes hydrates we render a neutral placeholder so the
  // button position is reserved (prevents layout shift on first paint).
  if (!mounted) {
    return (
      <div
        aria-hidden
        className="fixed bottom-5 right-5 z-50 w-12 h-12 rounded-full bg-surface border border-line"
      />
    )
  }

  const isDark = resolvedTheme === 'dark'
  const next = isDark ? 'light' : 'dark'

  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className={[
        'group fixed bottom-5 right-5 z-50 inline-flex items-center justify-center',
        'w-12 h-12 rounded-full',
        'bg-surface border border-line text-ink',
        'transition-all duration-300 ease-out',
        'shadow-lg hover:shadow-xl hover:border-line-strong',
        'hover:-translate-y-0.5 active:scale-95',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        'focus-visible:ring-primary focus-visible:ring-offset-canvas',
      ].join(' ')}
    >
      {/* Glow halo behind the icon — visible on hover.
          Light → indigo primary halo; dark → citron accent halo. */}
      <span
        aria-hidden
        className={[
          'pointer-events-none absolute inset-0 rounded-full opacity-0 group-hover:opacity-100',
          'transition-opacity duration-300 blur-md',
          isDark ? 'bg-accent/30' : 'bg-primary/30',
        ].join(' ')}
      />
      {/* Sun (light mode → click to go dark) — ink with a citron stroke accent */}
      <Sun
        className={[
          'absolute w-5 h-5 transition-all duration-500 text-ink',
          isDark
            ? 'opacity-0 rotate-90 scale-50'
            : 'opacity-100 rotate-0 scale-100',
        ].join(' ')}
        strokeWidth={2.25}
      />
      {/* Moon (dark mode → click to go light) — primary indigo */}
      <Moon
        className={[
          'absolute w-5 h-5 transition-all duration-500 text-primary',
          isDark
            ? 'opacity-100 rotate-0 scale-100'
            : 'opacity-0 -rotate-90 scale-50',
        ].join(' ')}
        strokeWidth={2.25}
      />
    </button>
  )
}
