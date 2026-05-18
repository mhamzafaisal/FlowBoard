import type { Metadata } from 'next'
import { Toaster } from 'react-hot-toast'
import { AuthProvider } from '@/context/AuthContext'
import ThemeProvider from '@/context/ThemeProvider'
import ThemeToggle from '@/components/ui/ThemeToggle'
import './globals.css'

export const metadata: Metadata = {
  title: 'TaskFlow — Team Task Management',
  description: 'Manage projects and tasks with your team.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;1,9..40,400&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet" />
      </head>
      <body className="bg-canvas text-ink antialiased transition-colors duration-300">
        <ThemeProvider>
          <AuthProvider>
            {children}
            <ThemeToggle />
            <Toaster
              position="top-right"
              toastOptions={{
                className: 'tf-toast',
                style: {
                  background: 'var(--surface)',
                  color: 'var(--text)',
                  borderRadius: '10px',
                  border: '1px solid var(--border)',
                  fontSize: '14px',
                },
                success: { iconTheme: { primary: 'var(--primary)', secondary: 'var(--primary-fg)' } },
              }}
            />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
