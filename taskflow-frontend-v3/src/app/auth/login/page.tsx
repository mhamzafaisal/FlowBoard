'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import toast from 'react-hot-toast'
import { Eye, EyeOff, Zap, Hexagon, Network, Workflow, GitMerge } from 'lucide-react'

function LoginInner() {
  const { login } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirectTo = searchParams.get('redirect')

  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow]         = useState(false)
  const [loading, setLoading]   = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const hint = await login(email, password)
      if (redirectTo) {
        router.push(redirectTo)
      } else if (hint.acceptedInvites && hint.firstWorkspaceId) {
        toast.success(
          hint.acceptedInvites === 1
            ? 'Joined your invited workspace'
            : `Joined ${hint.acceptedInvites} invited workspaces`
        )
        router.push(`/workspaces/${hint.firstWorkspaceId}`)
      } else {
        router.push('/dashboard')
      }
    } catch (err: any) {
      // Surface the actual underlying message when the backend's JSON body is
      // unavailable (network error, CORS rejection, 5xx with HTML) — the
      // generic 'Login failed' fallback hides what's really wrong.
      console.error('Login error:', err)
      const msg =
        err.response?.data?.message ||
        err.message ||
        'Login failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle accent wash + grid pattern */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(60% 50% at 50% 0%, rgb(var(--primary-rgb) / 0.08) 0%, transparent 70%), radial-gradient(40% 30% at 100% 100%, rgb(var(--accent-rgb) / 0.10) 0%, transparent 70%)',
      }} />
      <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(var(--border)_1px,transparent_1px),linear-gradient(90deg,var(--border)_1px,transparent_1px)] bg-[size:64px_64px] opacity-30" />

      <div className="relative w-full max-w-md animate-fade-up">
        <div className="flex items-center gap-2 mb-8 justify-center">
          <div className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center">
            <GitMerge className="w-5 h-5 text-primary-fg" fill="currentColor" />
          </div>
          <span className="text-xl font-semibold text-ink">Relay</span>
        </div>

        <div className="card backdrop-blur p-8">
          <h1 className="text-2xl font-semibold text-ink mb-1">Welcome back</h1>
          <p className="text-ink-muted text-sm mb-6">
            {redirectTo?.startsWith('/invite/')
              ? 'Sign in to accept your workspace invitation'
              : 'Sign in to your workspace'}
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5">Email</label>
              <input
                type="email" required value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5">Password</label>
              <div className="relative">
                <input
                  type={show ? 'text' : 'password'} required value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="input pr-10"
                />
                <button type="button" onClick={() => setShow(!show)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-subtle hover:text-ink">
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 mt-2">
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        </div>

        <p className="text-center text-sm text-ink-muted mt-4">
          Don&apos;t have an account?{' '}
          <Link
            href={redirectTo ? `/auth/register?redirect=${encodeURIComponent(redirectTo)}` : '/auth/register'}
            className="text-primary hover:opacity-80 font-medium"
          >
            Create one
          </Link>
        </p>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  )
}
