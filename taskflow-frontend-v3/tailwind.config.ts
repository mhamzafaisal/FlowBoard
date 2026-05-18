import type { Config } from 'tailwindcss'

// Dark-mode selector matches the `data-theme="dark"` attribute set by
// next-themes (see context/ThemeProvider.tsx). Existing `dark:` utility
// classes continue to work — they now toggle on the attribute instead of
// a `.dark` class.
const config: Config = {
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
    './src/context/**/*.{ts,tsx}',
    './src/lib/**/*.{ts,tsx}',
    './src/types/**/*.{ts,tsx}',
  ],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        // Slate & Citron palette — all CSS-var backed so the same utility
        // class works in both themes (no `dark:` variant needed).
        canvas: 'var(--bg)',
        surface: {
          DEFAULT: 'var(--surface)',
          2: 'var(--surface-2)',
        },
        line: {
          DEFAULT: 'var(--border)',
          strong: 'var(--border-strong)',
        },
        ink: {
          DEFAULT: 'var(--text)',
          muted: 'var(--text-muted)',
          subtle: 'var(--text-subtle)',
        },
        primary: {
          DEFAULT: 'rgb(var(--primary-rgb) / <alpha-value>)',
          fg: 'var(--primary-fg)',
        },
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        label: {
          red:    { DEFAULT: 'var(--label-red)',    fg: 'var(--label-red-fg)' },
          amber:  { DEFAULT: 'var(--label-amber)',  fg: 'var(--label-amber-fg)' },
          green:  { DEFAULT: 'var(--label-green)',  fg: 'var(--label-green-fg)' },
          blue:   { DEFAULT: 'var(--label-blue)',   fg: 'var(--label-blue-fg)' },
          violet: { DEFAULT: 'var(--label-violet)', fg: 'var(--label-violet-fg)' },
        },
        // Legacy `brand-*` aliases so existing classes keep working. The
        // mid-tones map to --primary; the rest are computed shades that
        // still give a coherent indigo ramp in both modes.
        brand: {
          50:  '#EEF0FF',
          100: '#E0E4FF',
          200: '#C7CEFF',
          300: '#A5AFFF',
          400: '#8C95FF',
          500: 'rgb(var(--primary-rgb) / <alpha-value>)',
          600: 'rgb(var(--primary-rgb) / <alpha-value>)',
          700: '#3D4CD9',
          800: '#2E3AAD',
          900: '#1F2778',
        },
      },
      animation: {
        'fade-up':  'fadeUp 0.4s ease both',
        'fade-in':  'fadeIn 0.3s ease both',
        'spin-slow': 'spin 3s linear infinite',
      },
      keyframes: {
        fadeUp: {
          '0%':   { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        fadeIn: {
          '0%':   { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
    },
  },
  plugins: [],
}

export default config
