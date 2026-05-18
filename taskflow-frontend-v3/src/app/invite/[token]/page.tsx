'use client'
import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import api from '@/lib/api'
import toast from 'react-hot-toast'
import { Zap, CheckCircle, XCircle, Loader2 } from 'lucide-react'
import Link from 'next/link'

export default function InvitePage() {
  const { token } = useParams<{ token: string }>()
  const { user, loading } = useAuth()
  const router = useRouter()
  const [accepted, setAccepted] = useState(false)
  const [error, setError]       = useState('')

  // As soon as we know the user is logged in, try to accept the invite.
  // The backend is idempotent: if the user already joined (via auto-accept
  // on login), this just returns the workspaceId and we route them there.
  useEffect(() => {
    if (loading) return
    if (!user) {
      router.replace(`/auth/login?redirect=/invite/${token}`)
      return
    }

    let cancelled = false
    ;(async () => {
      try {
        const { data } = await api.post(`/invites/${token}/accept`)
        if (cancelled) return
        setAccepted(true)
        toast.success(data.message || (data.alreadyAccepted ? 'Already a member' : 'Joined workspace'))
        setTimeout(() => router.replace(`/workspaces/${data.workspaceId}`), 800)
      } catch (err: any) {
        if (cancelled) return
        setError(err.response?.data?.message || 'Invalid invite')
      }
    })()
    return () => { cancelled = true }
  }, [user, loading, token, router])

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(60% 50% at 50% 0%, rgb(var(--primary-rgb) / 0.08) 0%, transparent 70%)',
      }} />
      <div className="relative w-full max-w-md animate-fade-up">
        <div className="flex items-center gap-2 mb-8 justify-center">
          <div className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center">
            <Zap className="w-5 h-5 text-primary-fg" fill="currentColor" />
          </div>
          <span className="text-xl font-semibold text-ink">TaskFlow</span>
        </div>
        <div className="card backdrop-blur p-8 text-center">
          {accepted ? (
            <>
              <CheckCircle className="w-12 h-12 text-label-green-fg mx-auto mb-3" />
              <h1 className="text-xl font-semibold text-ink mb-2">You&apos;re in!</h1>
              <p className="text-ink-muted text-sm">Redirecting you to the workspace…</p>
            </>
          ) : error ? (
            <>
              <XCircle className="w-12 h-12 text-label-red-fg mx-auto mb-3" />
              <h1 className="text-xl font-semibold text-ink mb-2">Invite invalid</h1>
              <p className="text-ink-muted text-sm mb-4">{error}</p>
              <Link href="/dashboard" className="btn-primary">Go to dashboard</Link>
            </>
          ) : (
            <>
              <Loader2 className="w-10 h-10 text-primary mx-auto mb-3 animate-spin" />
              <h1 className="text-xl font-semibold text-ink mb-2">Joining workspace…</h1>
              <p className="text-ink-muted text-sm">One moment</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
