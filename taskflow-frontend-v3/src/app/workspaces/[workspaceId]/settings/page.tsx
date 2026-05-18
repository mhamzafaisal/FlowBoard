'use client'
import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import Sidebar from '@/components/layout/Sidebar'
import api from '@/lib/api'
import { invalidateWorkspaces } from '@/lib/workspacesCache'
import type { Workspace } from '@/types'
import toast from 'react-hot-toast'
import { AlertTriangle, LogOut } from 'lucide-react'

export default function SettingsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user, loading } = useAuth()
  const router = useRouter()
  const [workspace, setWorkspace]     = useState<Workspace | null>(null)
  const [name, setName]               = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving]           = useState(false)

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login')
  }, [user, loading, router])

  useEffect(() => {
    if (!user) return
    api.get(`/workspaces/${workspaceId}`)
      .then(({ data }) => {
        setWorkspace(data.workspace)
        setName(data.workspace.name)
        setDescription(data.workspace.description || '')
      })
      .catch(() => {})
  }, [user, workspaceId])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api.patch(`/workspaces/${workspaceId}`, { name, description })
      invalidateWorkspaces()
      toast.success('Settings saved')
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed') }
    finally { setSaving(false) }
  }

  const deleteWorkspace = async () => {
    if (!confirm('Delete this workspace? All projects and tasks will be permanently deleted.')) return
    try {
      await api.delete(`/workspaces/${workspaceId}`)
      invalidateWorkspaces()
      toast.success('Workspace deleted')
      router.push('/dashboard')
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed') }
  }

  const leaveWorkspace = async () => {
    if (!user) return
    if (!confirm(`Leave ${workspace?.name || 'this workspace'}? You'll lose access to its projects and tasks.`)) return
    try {
      await api.delete(`/workspaces/${workspaceId}/members/${user.id}`)
      invalidateWorkspaces()
      toast.success('Left workspace')
      router.push('/dashboard')
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed to leave') }
  }

  const isOwner = workspace?.ownerId === user?.id

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar currentWorkspaceId={workspaceId} />
      <main className="flex-1 overflow-y-auto bg-canvas">
        <div className="sticky top-0 z-10 bg-canvas/80 backdrop-blur border-b border-line px-6 h-14 flex items-center">
          <h1 className="font-semibold text-ink">Settings</h1>
        </div>
        <div className="p-6 max-w-2xl mx-auto space-y-6">
          {/* General */}
          <div className="card p-6 animate-fade-up">
            <h2 className="font-medium text-ink mb-4">General</h2>
            <form onSubmit={save} className="space-y-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">Workspace name</label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">Description</label>
                <textarea className="input resize-none" rows={3} value={description}
                  onChange={(e) => setDescription(e.target.value)} placeholder="Optional description" />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>

          {/* Owner-only: delete. Non-owners: leave. */}
          {workspace && isOwner && (
            <div className="card p-6 border-label-red animate-fade-up animate-delay-100">
              <h2 className="font-medium text-label-red-fg mb-1 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" /> Danger zone
              </h2>
              <p className="text-sm text-ink-muted mb-4">
                Permanently delete this workspace and all its data. This cannot be undone.
              </p>
              <button onClick={deleteWorkspace}
                className="px-4 py-2 rounded-lg border border-label-red bg-label-red/20 text-label-red-fg text-sm font-medium hover:bg-label-red/40 transition">
                Delete workspace
              </button>
            </div>
          )}

          {workspace && !isOwner && (
            <div className="card p-6 border-label-amber animate-fade-up animate-delay-100">
              <h2 className="font-medium text-label-amber-fg mb-1 flex items-center gap-2">
                <LogOut className="w-4 h-4" /> Leave workspace
              </h2>
              <p className="text-sm text-ink-muted mb-4">
                You'll lose access to all projects and tasks in this workspace. An admin can invite you back.
              </p>
              <button onClick={leaveWorkspace}
                className="px-4 py-2 rounded-lg border border-label-amber bg-label-amber/20 text-label-amber-fg text-sm font-medium hover:bg-label-amber/40 transition">
                Leave workspace
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
