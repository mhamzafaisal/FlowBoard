'use client'
import { useEffect, useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import Sidebar from '@/components/layout/Sidebar'
import api from '@/lib/api'
import { getInitials, formatDate } from '@/lib/utils'
import type { WorkspaceMember, BulkInviteResult } from '@/types'
import toast from 'react-hot-toast'
import {
  UserPlus, X, Shield, User, Mail, Trash2, Clock,
  CheckCircle2, AlertCircle, Loader2,
} from 'lucide-react'
import Spinner from '@/components/ui/Spinner'

interface PendingInviteRow {
  id: string
  email: string
  createdAt: string
  expiresAt: string
  sentBy: { id: string; name: string; email: string }
}

export default function MembersPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user, loading } = useAuth()
  const router = useRouter()

  const [members, setMembers]       = useState<WorkspaceMember[]>([])
  const [pending, setPending]       = useState<PendingInviteRow[]>([])
  const [myRole, setMyRole]         = useState<'ADMIN' | 'MEMBER'>('MEMBER')
  const [loadingData, setLoadingData] = useState(true)

  const [showInvite, setShowInvite] = useState(false)
  const [inviteText, setInviteText] = useState('')
  const [inviting, setInviting]     = useState(false)
  const [lastResults, setLastResults] = useState<BulkInviteResult[] | null>(null)

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login')
  }, [user, loading, router])

  useEffect(() => {
    if (user) fetchAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId])

  const fetchAll = async () => {
    setLoadingData(true)
    try {
      // /members returns the pending-invites list alongside for admins, so
      // we get both in a single round-trip.
      const { data } = await api.get(`/workspaces/${workspaceId}/members`)
      setMembers(data.members)
      const me = data.members.find((m: WorkspaceMember) => m.userId === user?.id)
      if (me) setMyRole(me.role)
      if (Array.isArray(data.pendingInvites)) setPending(data.pendingInvites)
    } catch { toast.error('Failed to load members') }
    finally { setLoadingData(false) }
  }

  const refreshPending = async () => {
    try {
      const { data } = await api.get(`/workspaces/${workspaceId}/members`)
      if (Array.isArray(data.pendingInvites)) setPending(data.pendingInvites)
    } catch { /* silent */ }
  }

  // Parse arbitrary user input (commas, newlines, semicolons, spaces) into emails.
  const parsedEmails = useMemo(() => {
    return inviteText
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  }, [inviteText])

  const sendInvites = async (e: React.FormEvent) => {
    e.preventDefault()
    if (parsedEmails.length === 0) return toast.error('Add at least one email')
    setInviting(true)
    setLastResults(null)
    try {
      const { data } = await api.post(`/workspaces/${workspaceId}/invites`, {
        emails: parsedEmails,
      })
      const results: BulkInviteResult[] = data.results || []
      setLastResults(results)

      const sent     = results.filter((r) => r.status === 'sent').length
      const dups     = results.filter((r) => r.status === 'already-pending' || r.status === 'already-member').length
      const invalid  = results.filter((r) => r.status === 'invalid').length

      if (sent > 0) toast.success(sent === 1 ? 'Invite sent' : `${sent} invites sent`)
      if (dups > 0 && sent === 0) toast(`${dups} already invited or member`)
      if (invalid > 0) toast.error(`${invalid} invalid email${invalid > 1 ? 's' : ''}`)

      // Refresh pending list and clear the textarea iff every input was processed.
      if (sent > 0) {
        setInviteText('')
        refreshPending()
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to send invites')
    } finally {
      setInviting(false)
    }
  }

  const cancelPending = async (inviteId: string) => {
    try {
      await api.delete(`/workspaces/${workspaceId}/invites/${inviteId}`)
      setPending((p) => p.filter((i) => i.id !== inviteId))
      toast.success('Invite cancelled')
    } catch { toast.error('Failed to cancel') }
  }

  const updateRole = async (userId: string, role: 'ADMIN' | 'MEMBER') => {
    try {
      await api.patch(`/workspaces/${workspaceId}/members/${userId}`, { role })
      setMembers((prev) => prev.map((m) => m.userId === userId ? { ...m, role } : m))
      toast.success('Role updated')
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed') }
  }

  const removeMember = async (userId: string, name: string) => {
    if (!confirm(`Remove ${name} from this workspace?`)) return
    try {
      await api.delete(`/workspaces/${workspaceId}/members/${userId}`)
      setMembers((prev) => prev.filter((m) => m.userId !== userId))
      toast.success('Member removed')
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed') }
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar currentWorkspaceId={workspaceId} />
      <main className="flex-1 overflow-y-auto bg-canvas">
        <div className="sticky top-0 z-10 bg-canvas/80 backdrop-blur border-b border-line px-6 h-14 flex items-center justify-between">
          <h1 className="font-semibold text-ink">Members</h1>
          {myRole === 'ADMIN' && (
            <button onClick={() => setShowInvite(true)} className="btn-primary flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" /> Invite members
            </button>
          )}
        </div>

        <div className="p-6 max-w-3xl mx-auto space-y-6">
          {/* Invite modal — supports bulk paste */}
          {showInvite && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => { setShowInvite(false); setLastResults(null) }}
            >
              <div className="card p-6 w-full max-w-lg animate-fade-up" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-ink">Invite members</h2>
                  <button onClick={() => { setShowInvite(false); setLastResults(null) }} className="btn-ghost p-1">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={sendInvites} className="space-y-3">
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">
                      Email addresses{' '}
                      <span className="text-ink-subtle">— paste multiple, separated by commas, spaces, or new lines</span>
                    </label>
                    <textarea
                      className="input resize-none font-mono text-sm"
                      rows={5}
                      placeholder={`alice@company.com\nbob@company.com, carol@company.com`}
                      value={inviteText}
                      onChange={(e) => setInviteText(e.target.value)}
                      autoFocus
                    />
                    <p className="text-xs text-ink-subtle mt-1">
                      {parsedEmails.length === 0
                        ? 'Add at least one email'
                        : `${parsedEmails.length} address${parsedEmails.length === 1 ? '' : 'es'} ready`}
                    </p>
                  </div>

                  {/* Per-email results from the last batch */}
                  {lastResults && lastResults.length > 0 && (
                    <div className="rounded-lg border border-line divide-y divide-line max-h-40 overflow-y-auto">
                      {lastResults.map((r) => (
                        <div key={r.email} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                          <ResultIcon status={r.status} />
                          <span className="font-mono text-ink truncate">{r.email}</span>
                          <span className="ml-auto text-ink-muted">
                            {resultLabel(r.status)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-ink-subtle">
                    Tip: if the invitee already has a TaskFlow account, the invitation is accepted automatically when they next sign in — no email click required.
                  </p>

                  <div className="flex gap-2 justify-end">
                    <button type="button" onClick={() => { setShowInvite(false); setLastResults(null) }} className="btn-secondary">
                      Close
                    </button>
                    <button type="submit" disabled={inviting || parsedEmails.length === 0} className="btn-primary flex items-center gap-1.5">
                      {inviting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {inviting ? 'Sending…' : `Send ${parsedEmails.length || ''} invite${parsedEmails.length === 1 ? '' : 's'}`.trim()}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {loadingData && (
            <div className="flex items-center justify-center py-20"><Spinner /></div>
          )}

          {/* Members list */}
          {!loadingData && (
          <div className="card divide-y divide-line animate-fade-up">
            <div className="px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-medium text-ink">
                Members <span className="text-ink-subtle">· {members.length}</span>
              </h2>
            </div>
            {members.map((member) => (
              <div key={member.id} className="flex items-center gap-4 p-4">
                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-medium text-sm shrink-0">
                  {getInitials(member.user.name)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-ink">{member.user.name}</p>
                    {member.userId === user?.id && (
                      <span className="text-xs text-ink-subtle">(you)</span>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted">{member.user.email}</p>
                </div>

                {myRole === 'ADMIN' && member.userId !== user?.id ? (
                  <select
                    value={member.role}
                    onChange={(e) => updateRole(member.userId, e.target.value as any)}
                    className="text-xs border border-line rounded-lg px-2 py-1 bg-surface text-ink-muted">
                    <option value="MEMBER">Member</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                ) : (
                  <span className={`flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium ${
                    member.role === 'ADMIN'
                      ? 'bg-primary/15 text-primary'
                      : 'bg-surface-2 text-ink-muted'
                  }`}>
                    {member.role === 'ADMIN' ? <Shield className="w-3 h-3" /> : <User className="w-3 h-3" />}
                    {member.role}
                  </span>
                )}

                {myRole === 'ADMIN' && member.userId !== user?.id && (
                  <button onClick={() => removeMember(member.userId, member.user.name)}
                    className="btn-ghost p-1 text-ink-subtle hover:text-label-red-fg">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          )}

          {/* Pending invites (admin only) */}
          {!loadingData && myRole === 'ADMIN' && pending.length > 0 && (
            <div className="card divide-y divide-line animate-fade-up">
              <div className="px-4 py-3 flex items-center justify-between">
                <h2 className="text-sm font-medium text-ink flex items-center gap-2">
                  <Clock className="w-4 h-4 text-ink-subtle" />
                  Pending invites <span className="text-ink-subtle">· {pending.length}</span>
                </h2>
              </div>
              {pending.map((inv) => (
                <div key={inv.id} className="flex items-center gap-4 p-4">
                  <div className="w-9 h-9 rounded-full bg-surface-2 text-ink-muted flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{inv.email}</p>
                    <p className="text-xs text-ink-muted">
                      Invited {formatDate(inv.createdAt)} by {inv.sentBy.name}
                    </p>
                  </div>
                  <button
                    onClick={() => cancelPending(inv.id)}
                    className="btn-ghost text-xs text-ink-subtle hover:text-label-red-fg"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

function ResultIcon({ status }: { status: BulkInviteResult['status'] }) {
  if (status === 'sent') return <CheckCircle2 className="w-3.5 h-3.5 text-label-green-fg shrink-0" />
  if (status === 'invalid' || status === 'error') return <AlertCircle className="w-3.5 h-3.5 text-label-red-fg shrink-0" />
  return <Clock className="w-3.5 h-3.5 text-ink-subtle shrink-0" />
}

function resultLabel(status: BulkInviteResult['status']) {
  switch (status) {
    case 'sent':            return 'Invite sent'
    case 'already-member':  return 'Already a member'
    case 'already-pending': return 'Already invited'
    case 'invalid':         return 'Invalid email'
    case 'error':           return 'Failed'
  }
}
