'use client'
import { useEffect, useState, Suspense } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useRouter, useSearchParams } from 'next/navigation'
import Sidebar from '@/components/layout/Sidebar'
import api from '@/lib/api'
import { fetchWorkspaces, readWorkspacesSync, setWorkspaces as cacheWorkspaces } from '@/lib/workspacesCache'
import { formatFullDate, priorityConfig, statusConfig, cn } from '@/lib/utils'
import type { DashboardData, Workspace } from '@/types'
import toast from 'react-hot-toast'
import { Plus, X, TrendingUp, CheckSquare, Users, FolderKanban, AlertCircle, Clock } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import PendingInvitesPanel from '@/components/PendingInvitesPanel'

const LAST_WS_KEY = 'tf_last_workspace_id'

function DashboardContent() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [selectedWs, setSelectedWs]   = useState<Workspace | null>(null)
  const [dashboard, setDashboard]     = useState<DashboardData | null>(null)
  const [loadingData, setLoadingData] = useState(true)
  const [showNewWs, setShowNewWs]     = useState(searchParams.get('new') === '1')
  const [newWsName, setNewWsName]     = useState('')
  const [creating, setCreating]       = useState(false)

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login')
  }, [user, loading, router])

  useEffect(() => {
    if (!user) return
    // Fire workspaces + (optimistically) the dashboard for the last-viewed
    // workspace in parallel — saves a round-trip on cold load.
    const lastWsId = typeof window !== 'undefined' ? localStorage.getItem(LAST_WS_KEY) : null
    setLoadingData(true)
    Promise.all([
      fetchWorkspaces(),
      lastWsId
        ? api.get(`/workspaces/${lastWsId}/dashboard`).then((r) => r.data.dashboard).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([ws, maybeDash]) => {
        if (ws.length === 0) {
          setSelectedWs(null)
          setLoadingData(false)
          return
        }
        const matched = lastWsId ? ws.find((w) => w.id === lastWsId) : null
        const picked = matched || ws[0]
        setSelectedWs(picked)
        if (matched && maybeDash) {
          setDashboard(maybeDash)
          setLoadingData(false)
        } else {
          fetchDashboard(picked.id)
        }
      })
      .catch(() => setLoadingData(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  const fetchDashboard = async (wsId: string) => {
    setLoadingData(true)
    try {
      const { data } = await api.get(`/workspaces/${wsId}/dashboard`)
      setDashboard(data.dashboard)
      if (typeof window !== 'undefined') localStorage.setItem(LAST_WS_KEY, wsId)
    } catch (e) { console.error(e) }
    finally { setLoadingData(false) }
  }

  const createWorkspace = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newWsName.trim()) return
    setCreating(true)
    try {
      const { data } = await api.post('/workspaces', { name: newWsName })
      // Seed the cache so the Sidebar reflects the new workspace immediately.
      cacheWorkspaces([...(readWorkspacesSync() ?? []), data.workspace])
      setSelectedWs(data.workspace)
      fetchDashboard(data.workspace.id)
      setShowNewWs(false)
      setNewWsName('')
      toast.success('Workspace created!')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to create workspace')
    } finally { setCreating(false) }
  }

  const stats = dashboard?.stats

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar currentWorkspaceId={selectedWs?.id} />

      <main className="flex-1 overflow-y-auto bg-canvas">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-canvas/80 backdrop-blur border-b border-line px-6 h-14 flex items-center justify-between">
          <div>
            <h1 className="font-semibold text-ink">Dashboard</h1>
            {selectedWs && <p className="text-xs text-ink-muted">{selectedWs.name}</p>}
          </div>
          <button onClick={() => setShowNewWs(true)} className="btn-primary flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> New Workspace
          </button>
        </div>

        <div className="p-6 max-w-6xl mx-auto space-y-6">
          {(loading || (loadingData && !dashboard)) && (
            <div className="flex items-center justify-center py-20"><Spinner /></div>
          )}

          {/* Pending invites — shown only when the user has any */}
          {!loading && <PendingInvitesPanel onChange={() => fetchWorkspaces(true)} />}

          {/* New workspace modal */}
          {showNewWs && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="card p-6 w-full max-w-md animate-fade-up">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-ink">New Workspace</h2>
                  <button onClick={() => setShowNewWs(false)} className="btn-ghost p-1"><X className="w-4 h-4" /></button>
                </div>
                <form onSubmit={createWorkspace} className="space-y-4">
                  <input className="input" placeholder="e.g. My Company" value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)} required autoFocus />
                  <div className="flex gap-2 justify-end">
                    <button type="button" onClick={() => setShowNewWs(false)} className="btn-secondary">Cancel</button>
                    <button type="submit" disabled={creating} className="btn-primary">{creating ? 'Creating...' : 'Create'}</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* No workspace state */}
          {!selectedWs && !loadingData && (
            <div className="card p-12 text-center">
              <FolderKanban className="w-12 h-12 text-ink-subtle mx-auto mb-3" />
              <h2 className="font-semibold text-ink mb-1">No workspaces yet</h2>
              <p className="text-sm text-ink-muted mb-4">Create your first workspace to get started</p>
              <button onClick={() => setShowNewWs(true)} className="btn-primary">Create workspace</button>
            </div>
          )}

          {/* Stats cards */}
          {stats && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-fade-up">
              {[
                { label: 'Total Projects',   value: stats.totalProjects,   icon: FolderKanban, color: 'text-primary' },
                { label: 'Team Members',     value: stats.totalMembers,    icon: Users,        color: 'text-label-green-fg' },
                { label: 'Total Tasks',      value: stats.totalTasks,      icon: CheckSquare,  color: 'text-label-amber-fg' },
                { label: 'Completion Rate',  value: `${stats.completionRate}%`, icon: TrendingUp, color: 'text-label-violet-fg' },
              ].map((stat) => (
                <div key={stat.label} className="card p-5">
                  <div className="flex items-start justify-between mb-3">
                    <p className="text-xs font-medium text-ink-muted uppercase tracking-wide">{stat.label}</p>
                    <stat.icon className={cn('w-4 h-4', stat.color)} />
                  </div>
                  <p className="text-2xl font-bold text-ink">{stat.value}</p>
                </div>
              ))}
            </div>
          )}

          {/* Task status breakdown */}
          {stats && (
            <div className="card p-5 animate-fade-up animate-delay-100">
              <h2 className="font-medium text-ink mb-4">Task breakdown</h2>
              <div className="grid grid-cols-4 gap-3">
                {Object.entries(stats.taskCounts).map(([status, count]) => (
                  <div key={status} className="text-center">
                    <div className={cn('inline-flex px-2.5 py-1 rounded-full text-xs font-medium mb-1',
                      statusConfig[status as keyof typeof statusConfig]?.class)}>
                      {statusConfig[status as keyof typeof statusConfig]?.label}
                    </div>
                    <p className="text-xl font-bold text-ink">{count}</p>
                  </div>
                ))}
              </div>
              {/* Progress bar */}
              {stats.totalTasks > 0 && (
                <div className="mt-4 h-2 bg-surface-2 rounded-full overflow-hidden flex">
                  {Object.entries(stats.taskCounts).map(([status, count], i) => {
                    const pct = (count / stats.totalTasks) * 100
                    const colors = ['bg-label-red','bg-label-blue','bg-label-violet','bg-label-green']
                    return <div key={status} style={{ width: `${pct}%` }} className={cn('h-full transition-all', colors[i])} />
                  })}
                </div>
              )}
            </div>
          )}

          {/* Two column: my tasks + overdue */}
          {dashboard && (
            <div className="grid lg:grid-cols-2 gap-4 animate-fade-up animate-delay-200">
              {/* My tasks */}
              <div className="card p-5">
                <h2 className="font-medium text-ink mb-3 flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-primary" /> My tasks
                </h2>
                {dashboard.myTasks.length === 0
                  ? <p className="text-sm text-ink-subtle py-4 text-center">No tasks assigned to you</p>
                  : <div className="space-y-2">
                    {dashboard.myTasks.slice(0, 6).map((task) => (
                      <div key={task.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-surface-2 transition">
                        <span className={cn('px-1.5 py-0.5 rounded text-xs font-medium',
                          priorityConfig[task.priority].class)}>
                          {priorityConfig[task.priority].label}
                        </span>
                        <p className="text-sm text-ink flex-1 truncate">{task.title}</p>
                        {task.project && <span className="text-xs text-ink-subtle shrink-0">{task.project.name}</span>}
                      </div>
                    ))}
                  </div>
                }
              </div>

              {/* Overdue */}
              <div className="card p-5">
                <h2 className="font-medium text-ink mb-3 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-label-red-fg" /> Overdue
                </h2>
                {dashboard.overdueTasks.length === 0
                  ? <p className="text-sm text-ink-subtle py-4 text-center">No overdue tasks 🎉</p>
                  : <div className="space-y-2">
                    {dashboard.overdueTasks.map((task) => (
                      <div key={task.id} className="flex items-center gap-3 p-2.5 rounded-lg bg-label-red/30 border border-label-red/40">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-ink truncate">{task.title}</p>
                          <p className="text-xs text-label-red-fg">{task.dueDate && formatFullDate(task.dueDate)}</p>
                        </div>
                        {task.assignee && (
                          <div className="w-6 h-6 rounded-full bg-surface-2 text-ink-muted flex items-center justify-center text-xs font-medium shrink-0">
                            {task.assignee.name[0]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                }
              </div>
            </div>
          )}

          {/* Upcoming tasks */}
          {dashboard && dashboard.upcomingTasks.length > 0 && (
            <div className="card p-5 animate-fade-up animate-delay-300">
              <h2 className="font-medium text-ink mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4 text-label-amber-fg" /> Due this week
              </h2>
              <div className="space-y-2">
                {dashboard.upcomingTasks.map((task) => (
                  <div key={task.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-surface-2 transition">
                    <span className={cn('px-1.5 py-0.5 rounded text-xs font-medium', priorityConfig[task.priority].class)}>
                      {priorityConfig[task.priority].label}
                    </span>
                    <p className="text-sm text-ink flex-1 truncate">{task.title}</p>
                    {task.project && <span className="text-xs text-ink-subtle shrink-0">{task.project.name}</span>}
                    {task.dueDate && <span className="text-xs text-label-amber-fg shrink-0">{formatFullDate(task.dueDate)}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <DashboardContent />
    </Suspense>
  )
}
