'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import toast from 'react-hot-toast'
import { Zap, Hexagon, Flame, Network, GitMerge, Workflow, Layers, Diamond } from 'lucide-react'

function RegisterInner() {
  const { register } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirectTo = searchParams.get('redirect')

  const [name, setName]         = useState('')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading]   = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return toast.error('Password must be at least 8 characters')
    setLoading(true)
    try {
      const hint = await register(name, email, password)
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
      // generic 'Registration failed' fallback hides what's really wrong.
      console.error('Register error:', err)
      const msg =
        err.response?.data?.message ||
        err.message ||
        'Registration failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4 relative overflow-hidden">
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
          <h1 className="text-2xl font-semibold text-ink mb-1">Create account</h1>
          <p className="text-ink-muted text-sm mb-6">
            {redirectTo?.startsWith('/invite/')
              ? 'Sign up to accept your workspace invitation'
              : 'Start managing tasks with your team'}
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5">Full name</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)}
                placeholder="John Doe"
                className="input" />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5">Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input" />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5">Password</label>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="Min. 8 characters"
                className="input" />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 mt-2">
              {loading ? 'Creating account...' : 'Create account'}
            </button>
          </form>
        </div>
        <p className="text-center text-sm text-ink-muted mt-4">
          Already have an account?{' '}
          <Link
            href={redirectTo ? `/auth/login?redirect=${encodeURIComponent(redirectTo)}` : '/auth/login'}
            className="text-primary hover:opacity-80 font-medium"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterInner />
    </Suspense>
  )
}
