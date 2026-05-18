'use client'
import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import type { Socket } from 'socket.io-client'
import { useAuth } from '@/context/AuthContext'
import Sidebar from '@/components/layout/Sidebar'
import api from '@/lib/api'
import { connectProject } from '@/lib/socket'
import { cn, priorityConfig, formatFullDate, isOverdue } from '@/lib/utils'
import type { Task, TaskStatus, KanbanBoard, WorkspaceMember } from '@/types'
import toast from 'react-hot-toast'
import { Plus, X, Calendar, ChevronLeft, PenLine } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import Link from 'next/link'
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DropResult,
} from '@hello-pangea/dnd'

const COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: 'TODO',        label: 'To Do'       },
  { id: 'IN_PROGRESS', label: 'In Progress' },
  { id: 'IN_REVIEW',   label: 'In Review'   },
  { id: 'DONE',        label: 'Done'        },
]

const COLUMN_COLORS: Record<TaskStatus, string> = {
  TODO:        'border-t-line-strong',
  IN_PROGRESS: 'border-t-label-blue',
  IN_REVIEW:   'border-t-label-violet',
  DONE:        'border-t-label-green',
}

export default function ProjectPage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>()
  const { user, loading } = useAuth()
  const router = useRouter()

  const [projectName, setProjectName] = useState('')
  const [board, setBoard]             = useState<KanbanBoard>({ TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] })
  const [members, setMembers]         = useState<WorkspaceMember[]>([])
  const [loadingData, setLoadingData] = useState(true)

  // Realtime socket ref + its id (sent on every mutation so the server can
  // skip echoing the event back to us and clobbering our optimistic UI).
  const projectSocketRef = useRef<Socket | null>(null)
  const projectSocketIdRef = useRef<string | null>(null)
  const sockHeaders = () => (
    projectSocketIdRef.current ? { 'X-Socket-Id': projectSocketIdRef.current } : undefined
  )

  // Task modal state
  const [showModal, setShowModal] = useState(false)
  const [editTask, setEditTask]   = useState<Task | null>(null)
  const [form, setForm] = useState({ title: '', description: '', priority: 'MEDIUM', status: 'TODO', dueDate: '', assigneeId: '' })
  const [saving, setSaving] = useState(false)

  // ───── Auth + initial fetch ───────────────────────────────────────────
  useEffect(() => {
    if (!loading && !user) router.push('/auth/login')
  }, [user, loading, router])

  // Close modal on Escape
  useEffect(() => {
    if (!showModal) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowModal(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showModal])

  useEffect(() => {
    if (user) fetchAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId, projectId])

  // ───── Realtime kanban subscription ───────────────────────────────────
  useEffect(() => {
    if (!user) return
    const token = typeof window !== 'undefined' ? localStorage.getItem('tf_token') : null
    if (!token) return

    const socket = connectProject(token)
    projectSocketRef.current = socket

    socket.on('connect', () => {
      projectSocketIdRef.current = socket.id ?? null
      socket.emit('join', { projectId })
    })
    socket.on('disconnect', () => { projectSocketIdRef.current = null })

    socket.on('task:created', (task: Task) => {
      setBoard((prev) => {
        // Dedupe by id — we may have created this task ourselves and the
        // server happens to be replaying it.
        for (const col of Object.keys(prev) as TaskStatus[]) {
          if (prev[col].some((t) => t.id === task.id)) return prev
        }
        return {
          ...prev,
          [task.status]: [task, ...prev[task.status as TaskStatus]],
        }
      })
    })

    socket.on('task:updated', (task: Task) => {
      setBoard((prev) => {
        const next: KanbanBoard = {
          TODO:        prev.TODO.filter((t) => t.id !== task.id),
          IN_PROGRESS: prev.IN_PROGRESS.filter((t) => t.id !== task.id),
          IN_REVIEW:   prev.IN_REVIEW.filter((t) => t.id !== task.id),
          DONE:        prev.DONE.filter((t) => t.id !== task.id),
        }
        next[task.status as TaskStatus] = [task, ...next[task.status as TaskStatus]]
        return next
      })
    })

    socket.on('task:deleted', ({ id }: { id: string }) => {
      setBoard((prev) => ({
        TODO:        prev.TODO.filter((t) => t.id !== id),
        IN_PROGRESS: prev.IN_PROGRESS.filter((t) => t.id !== id),
        IN_REVIEW:   prev.IN_REVIEW.filter((t) => t.id !== id),
        DONE:        prev.DONE.filter((t) => t.id !== id),
      }))
    })

    return () => {
      socket.disconnect()
      projectSocketRef.current = null
      projectSocketIdRef.current = null
    }
  }, [user, projectId])

  const fetchAll = async () => {
    setLoadingData(true)
    try {
      // /projects/:id returns project + grouped tasks + workspace members
      // in one round-trip; the sidebar's workspace list comes from cache.
      const { data } = await api.get(`/workspaces/${workspaceId}/projects/${projectId}`)
      setProjectName(data.project.name)
      setMembers(data.members || [])

      const grouped: KanbanBoard = data.project.grouped
        || { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] }
      // Ensure all 4 columns exist even if backend omits empty ones.
      for (const col of ['TODO','IN_PROGRESS','IN_REVIEW','DONE'] as TaskStatus[]) {
        if (!grouped[col]) grouped[col] = []
      }
      setBoard(grouped)
    } catch { toast.error('Failed to load project') }
    finally { setLoadingData(false) }
  }

  // ───── Modal helpers ──────────────────────────────────────────────────
  const openNew = (status: TaskStatus = 'TODO') => {
    setEditTask(null)
    setForm({ title: '', description: '', priority: 'MEDIUM', status, dueDate: '', assigneeId: '' })
    setShowModal(true)
  }

  const openEdit = (task: Task) => {
    setEditTask(task)
    setForm({
      title: task.title,
      description: task.description || '',
      priority: task.priority,
      status: task.status,
      dueDate: task.dueDate ? task.dueDate.slice(0, 10) : '',
      assigneeId: task.assigneeId || '',
    })
    setShowModal(true)
  }

  const saveTask = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...form, dueDate: form.dueDate || null, assigneeId: form.assigneeId || null }
      const config = { headers: sockHeaders() }
      if (editTask) {
        const { data } = await api.patch(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${editTask.id}`, payload, config)
        setBoard((prev) => {
          const next = { ...prev }
          // Remove from old column
          ;(Object.keys(next) as TaskStatus[]).forEach((col) => {
            next[col] = next[col].filter((t) => t.id !== editTask.id)
          })
          next[data.task.status as TaskStatus] = [data.task, ...next[data.task.status as TaskStatus]]
          return next
        })
        toast.success('Task updated')
      } else {
        const { data } = await api.post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`, payload, config)
        setBoard((prev) => ({
          ...prev,
          [data.task.status]: [data.task, ...prev[data.task.status as TaskStatus]],
        }))
        toast.success('Task created')
      }
      setShowModal(false)
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed to save task') }
    finally { setSaving(false) }
  }

  const deleteTask = async (task: Task) => {
    if (!confirm('Delete this task?')) return
    try {
      await api.delete(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${task.id}`, { headers: sockHeaders() })
      setBoard((prev) => ({
        ...prev,
        [task.status]: prev[task.status].filter((t) => t.id !== task.id),
      }))
      toast.success('Task deleted')
    } catch { toast.error('Failed') }
  }

  // ───── Drag & drop handler ────────────────────────────────────────────
  const onDragEnd = async (result: DropResult) => {
    const { source, destination, draggableId } = result
    // Dropped outside any droppable
    if (!destination) return
    // Dropped exactly where it started — nothing to do
    if (source.droppableId === destination.droppableId && source.index === destination.index) return

    const sourceCol = source.droppableId as TaskStatus
    const destCol   = destination.droppableId as TaskStatus

    // Snapshot for rollback in case the API call fails
    const previousBoard = board

    // Optimistic local update
    setBoard((prev) => {
      const next: KanbanBoard = {
        TODO:        [...prev.TODO],
        IN_PROGRESS: [...prev.IN_PROGRESS],
        IN_REVIEW:   [...prev.IN_REVIEW],
        DONE:        [...prev.DONE],
      }
      const [moved] = next[sourceCol].splice(source.index, 1)
      if (!moved) return prev
      const updated = sourceCol === destCol ? moved : { ...moved, status: destCol }
      next[destCol].splice(destination.index, 0, updated)
      return next
    })

    // Only persist when the column (status) actually changed.
    // Reordering within a column is local-only — the schema has no `position` field.
    if (sourceCol !== destCol) {
      try {
        await api.patch(
          `/workspaces/${workspaceId}/projects/${projectId}/tasks/${draggableId}`,
          { status: destCol },
          { headers: sockHeaders() },
        )
      } catch {
        toast.error('Failed to move task')
        setBoard(previousBoard)
      }
    }
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar currentWorkspaceId={workspaceId} />
      <main className="flex-1 flex flex-col overflow-hidden bg-canvas">
        {/* Header */}
        <div className="shrink-0 bg-canvas/80 backdrop-blur border-b border-line px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link href={`/workspaces/${workspaceId}`} className="btn-ghost p-1">
              <ChevronLeft className="w-4 h-4" />
            </Link>
            <h1 className="font-semibold text-ink">{projectName}</h1>
            <span className="text-ink-subtle text-sm">/ Kanban</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/workspaces/${workspaceId}/projects/${projectId}/whiteboard`}
              className="btn-secondary flex items-center gap-1.5"
            >
              <PenLine className="w-4 h-4" /> Whiteboard
            </Link>
            <button onClick={() => openNew()} className="btn-primary flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Add Task
            </button>
          </div>
        </div>

        {/* Kanban board */}
        {loadingData ? (
          <div className="flex-1 flex items-center justify-center"><Spinner /></div>
        ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="flex-1 overflow-x-auto overflow-y-hidden">
            <div className="flex gap-4 p-4 h-full min-w-max">
              {COLUMNS.map((col) => (
                <div key={col.id} className="w-72 flex flex-col">
                  {/* Column header */}
                  <div className={cn('card rounded-t-xl rounded-b-none border-t-2 px-4 py-3 flex items-center justify-between shrink-0', COLUMN_COLORS[col.id])}>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ink">{col.label}</span>
                      <span className="text-xs bg-surface-2 text-ink-muted rounded-full px-2 py-0.5">
                        {board[col.id].length}
                      </span>
                    </div>
                    <button onClick={() => openNew(col.id)} className="btn-ghost p-1 text-ink-subtle hover:text-primary">
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Droppable area for this column */}
                  <Droppable droppableId={col.id}>
                    {(dropProvided, dropSnapshot) => (
                      <div
                        ref={dropProvided.innerRef}
                        {...dropProvided.droppableProps}
                        className={cn(
                          'flex-1 overflow-y-auto space-y-2 p-2 rounded-b-xl border border-t-0 transition-colors',
                          dropSnapshot.isDraggingOver
                            ? 'bg-primary/10 border-primary/40'
                            : 'bg-surface-2/60 border-line',
                        )}
                      >
                        {board[col.id].length === 0 && (
                          <div className="text-center py-8 pointer-events-none">
                            <p className={cn(
                              'text-xs transition-colors',
                              dropSnapshot.isDraggingOver ? 'text-primary font-medium' : 'text-ink-subtle',
                            )}>
                              {dropSnapshot.isDraggingOver ? 'Drop here' : 'No tasks'}
                            </p>
                          </div>
                        )}

                        {board[col.id].map((task, index) => (
                          <Draggable key={task.id} draggableId={task.id} index={index}>
                            {(dragProvided, dragSnapshot) => (
                              <div
                                ref={dragProvided.innerRef}
                                {...dragProvided.draggableProps}
                                {...dragProvided.dragHandleProps}
                                onClick={() => { if (!dragSnapshot.isDragging) openEdit(task) }}
                                className={cn(
                                  'card p-3 transition-all group relative outline-none',
                                  dragSnapshot.isDragging
                                    ? 'shadow-2xl ring-2 ring-primary rotate-2 scale-[1.02] cursor-grabbing'
                                    : 'cursor-grab active:cursor-grabbing hover:shadow-md hover:border-primary/40 hover:-translate-y-0.5 animate-fade-in',
                                )}
                                style={dragProvided.draggableProps.style}
                              >
                                {/* Top row: priority badge + delete */}
                                <div className="flex items-start justify-between gap-2 mb-2">
                                  <span className={cn('px-1.5 py-0.5 rounded text-xs font-medium', priorityConfig[task.priority].class)}>
                                    {priorityConfig[task.priority].label}
                                  </span>
                                  <button
                                    onClick={(e) => { e.stopPropagation(); deleteTask(task) }}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    className="opacity-0 group-hover:opacity-100 text-ink-subtle hover:text-label-red-fg transition shrink-0"
                                    aria-label="Delete task"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <p className="text-sm font-medium text-ink mb-2 leading-snug">
                                  {task.title}
                                </p>

                                {task.description && (
                                  <p className="text-xs text-ink-muted mb-2 line-clamp-2">{task.description}</p>
                                )}

                                <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-line">
                                  {task.dueDate && (
                                    <span className={cn('flex items-center gap-1 text-xs',
                                      isOverdue(task.dueDate, task.status) ? 'text-label-red-fg' : 'text-ink-subtle')}>
                                      <Calendar className="w-3 h-3" />
                                      {formatFullDate(task.dueDate)}
                                    </span>
                                  )}
                                  {task.assignee && (
                                    <div className="ml-auto w-5 h-5 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-medium">
                                      {task.assignee.name[0]}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {dropProvided.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              ))}
            </div>
          </div>
        </DragDropContext>
        )}

        {/* Task modal */}
        {showModal && (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowModal(false)}
          >
            <div className="card p-6 w-full max-w-lg animate-fade-up" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-5">
                <h2 className="font-semibold text-ink">
                  {editTask ? 'Edit Task' : 'New Task'}
                </h2>
                <button onClick={() => setShowModal(false)} className="btn-ghost p-1"><X className="w-4 h-4" /></button>
              </div>
              <form onSubmit={saveTask} className="space-y-4">
                <div>
                  <label className="block text-xs text-ink-muted mb-1">Title *</label>
                  <input className="input" placeholder="Task title" required value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus />
                </div>
                <div>
                  <label className="block text-xs text-ink-muted mb-1">Description</label>
                  <textarea className="input resize-none" rows={3} placeholder="Optional description"
                    value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">Status</label>
                    <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                      {COLUMNS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">Priority</label>
                    <select className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                      {['LOW','MEDIUM','HIGH','URGENT'].map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">Due date</label>
                    <input type="date" className="input" value={form.dueDate}
                      onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-muted mb-1">Assignee</label>
                    <select className="input" value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                      <option value="">Unassigned</option>
                      {members.map((m) => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}
                    </select>
                  </div>
                </div>
                <div className="flex gap-2 justify-end pt-2">
                  <button type="button" onClick={() => setShowModal(false)} className="btn-secondary">Cancel</button>
                  <button type="submit" disabled={saving} className="btn-primary">
                    {saving ? 'Saving...' : (editTask ? 'Save changes' : 'Create task')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
