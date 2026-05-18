'use client'
// Pending-invites panel shown on the dashboard. Surfaces any invites
// addressed to the current user's email so they don't depend on email
// delivery to find their way into a workspace.

import { useEffect, useState } from 'react'
import api from '@/lib/api'
import { invalidateWorkspaces } from '@/lib/workspacesCache'
import toast from 'react-hot-toast'
import { Mail, Check, X, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MyInvite } from '@/types'

export default function PendingInvitesPanel({
  onChange,
}: {
  /** Called after an invite is accepted, with the joined workspaceId. */
  onChange?: (acceptedWorkspaceId?: string) => void
}) {
  const [invites, setInvites] = useState<MyInvite[]>([])
  const [loading, setLoading] = useState(true)
  const [acting, setActing]   = useState<string | null>(null)

  const fetchInvites = async () => {
    try {
      const { data } = await api.get('/invites/mine')
      setInvites(data.invites || [])
    } catch (e) {
      // Silent fail — panel just stays empty.
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchInvites() }, [])

  const accept = async (inv: MyInvite) => {
    setActing(inv.id)
    try {
      const { data } = await api.post(`/invites/${inv.token}/accept`)
      setInvites((prev) => prev.filter((i) => i.id !== inv.id))
      invalidateWorkspaces()
      toast.success(`Joined ${inv.workspace.name}`)
      onChange?.(data.workspaceId)
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to accept')
    } finally {
      setActing(null)
    }
  }

  const decline = async (inv: MyInvite) => {
    setActing(inv.id)
    try {
      await api.post(`/invites/${inv.token}/decline`)
      setInvites((prev) => prev.filter((i) => i.id !== inv.id))
      toast.success('Invitation declined')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to decline')
    } finally {
      setActing(null)
    }
  }

  if (loading) return null
  if (invites.length === 0) return null

  return (
    <div className="card border-primary/30 bg-primary/5 p-5 animate-fade-up">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
          <Mail className="w-4 h-4 text-primary" />
        </div>
        <h2 className="font-medium text-ink">
          {invites.length === 1 ? 'You have 1 pending invite' : `You have ${invites.length} pending invites`}
        </h2>
      </div>
      <div className="space-y-2">
        {invites.map((inv) => {
          const busy = acting === inv.id
          return (
            <div
              key={inv.id}
              className="flex items-center gap-3 p-3 rounded-lg bg-surface border border-line"
            >
              <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-medium shrink-0">
                {inv.workspace.name[0]?.toUpperCase() || '?'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-ink truncate">
                  {inv.workspace.name}
                </p>
                <p className="text-xs text-ink-muted truncate">
                  Invited by <span className="font-medium text-ink">{inv.sentBy.name}</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => accept(inv)}
                  disabled={busy}
                  className={cn(
                    'flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition',
                    'bg-primary text-primary-fg hover:opacity-90 disabled:opacity-60',
                  )}
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Accept
                </button>
                <button
                  onClick={() => decline(inv)}
                  disabled={busy}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:bg-surface-2 transition disabled:opacity-60"
                >
                  <X className="w-3.5 h-3.5" /> Decline
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
