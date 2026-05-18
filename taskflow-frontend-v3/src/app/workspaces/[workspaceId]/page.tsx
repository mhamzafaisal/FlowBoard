'use client'
import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import Sidebar from '@/components/layout/Sidebar'
import api from '@/lib/api'
import { invalidateWorkspaces } from '@/lib/workspacesCache'
import type { Workspace, Project } from '@/types'
import toast from 'react-hot-toast'
import { Plus, X, FolderKanban, ChevronRight, Trash2 } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import Link from 'next/link'

export default function WorkspacePage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user, loading } = useAuth()
  const router = useRouter()
  const [workspace, setWorkspace]   = useState<Workspace | null>(null)
  const [projects, setProjects]     = useState<Project[]>([])
  const [loadingData, setLoadingData] = useState(true)
  const [showNew, setShowNew]       = useState(false)
  const [newName, setNewName]       = useState('')
  const [newDesc, setNewDesc]       = useState('')
  const [creating, setCreating]     = useState(false)

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login')
  }, [user, loading, router])

  useEffect(() => {
    if (!user) return
    setLoadingData(true)
    api.get(`/workspaces/${workspaceId}`)
      .then(({ data }) => {
        setWorkspace(data.workspace)
        setProjects(data.workspace.projects || [])
      })
      .catch(() => toast.error('Failed to load workspace'))
      .finally(() => setLoadingData(false))
  }, [user, workspaceId])

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    try {
      const { data } = await api.post(`/workspaces/${workspaceId}/projects`, { name: newName, description: newDesc })
      setProjects((p) => [data.project, ...p])
      invalidateWorkspaces() // project counts changed
      setShowNew(false); setNewName(''); setNewDesc('')
      toast.success('Project created!')
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed') }
    finally { setCreating(false) }
  }

  const deleteProject = async (projectId: string) => {
    if (!confirm('Delete this project and all its tasks?')) return
    try {
      await api.delete(`/workspaces/${workspaceId}/projects/${projectId}`)
      setProjects((p) => p.filter((pr) => pr.id !== projectId))
      invalidateWorkspaces()
      toast.success('Project deleted')
    } catch { toast.error('Failed to delete project') }
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar currentWorkspaceId={workspaceId} />
      <main className="flex-1 overflow-y-auto bg-canvas">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-canvas/80 backdrop-blur border-b border-line px-6 h-14 flex items-center justify-between">
          <div>
            <h1 className="font-semibold text-ink">Projects</h1>
            {workspace && <p className="text-xs text-ink-muted">{workspace.name}</p>}
          </div>
          <button onClick={() => setShowNew(true)} className="btn-primary flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> New Project
          </button>
        </div>

        <div className="p-6 max-w-5xl mx-auto">
          {/* New project modal */}
          {showNew && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="card p-6 w-full max-w-md animate-fade-up">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-ink">New Project</h2>
                  <button onClick={() => setShowNew(false)} className="btn-ghost p-1"><X className="w-4 h-4" /></button>
                </div>
                <form onSubmit={createProject} className="space-y-3">
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">Project name *</label>
                    <input className="input" placeholder="e.g. Website Redesign" value={newName}
                      onChange={(e) => setNewName(e.target.value)} required autoFocus />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">Description</label>
                    <textarea className="input resize-none" rows={2} placeholder="Optional description"
                      value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
                  </div>
                  <div className="flex gap-2 justify-end pt-1">
                    <button type="button" onClick={() => setShowNew(false)} className="btn-secondary">Cancel</button>
                    <button type="submit" disabled={creating} className="btn-primary">{creating ? 'Creating...' : 'Create Project'}</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {loadingData ? (
            <div className="flex items-center justify-center py-20"><Spinner /></div>
          ) : projects.length === 0 ? (
            <div className="card p-12 text-center animate-fade-up">
              <FolderKanban className="w-12 h-12 text-ink-subtle mx-auto mb-3" />
              <h2 className="font-semibold text-ink mb-1">No projects yet</h2>
              <p className="text-sm text-ink-muted mb-4">Create your first project to start managing tasks</p>
              <button onClick={() => setShowNew(true)} className="btn-primary">Create project</button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-fade-up">
              {projects.map((project, i) => (
                <div key={project.id}
                  className="card p-5 hover:shadow-md hover:border-primary/40 transition-all group animate-fade-up"
                  style={{ animationDelay: `${i * 50}ms` }}>
                  <div className="flex items-start justify-between mb-3">
                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                      <FolderKanban className="w-5 h-5 text-primary" />
                    </div>
                    <button onClick={() => deleteProject(project.id)}
                      className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-ink-subtle hover:text-label-red-fg transition">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <h3 className="font-semibold text-ink mb-1 truncate">{project.name}</h3>
                  {project.description && (
                    <p className="text-xs text-ink-muted mb-3 line-clamp-2">{project.description}</p>
                  )}
                  <div className="flex items-center justify-between mt-3 pt-3 border-t border-line">
                    <span className="text-xs text-ink-muted">
                      {(project._count?.tasks ?? 0)} tasks
                    </span>
                    <Link href={`/workspaces/${workspaceId}/projects/${project.id}`}
                      className="flex items-center gap-1 text-xs text-primary hover:opacity-80 font-medium">
                      Open <ChevronRight className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
