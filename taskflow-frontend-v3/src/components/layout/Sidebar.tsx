'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import { cn, getInitials } from '@/lib/utils'
import {
  LayoutDashboard, FolderKanban, Users, Settings,
  LogOut, Zap, Plus, ChevronDown, MoreHorizontal, Trash2,
  GitMerge,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Workspace } from '@/types'
import {
  fetchWorkspaces, invalidateWorkspaces, readWorkspacesSync, subscribeWorkspaces,
} from '@/lib/workspacesCache'
import api from '@/lib/api'
import toast from 'react-hot-toast'

interface SidebarProps {
  currentWorkspaceId?: string
}

export default function Sidebar({ currentWorkspaceId }: SidebarProps) {
  const { user, logout } = useAuth()
  const pathname = usePathname()
  const router = useRouter()
  const [showWorkspaces, setShowWorkspaces] = useState(true)
  // Seed from the shared cache so the very first render shows the workspace
  // list when navigating between pages (no spinner flash).
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => readWorkspacesSync() ?? [])
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let alive = true
    fetchWorkspaces()
      .then((ws) => { if (alive) setWorkspaces(ws) })
      .catch(() => {})
    const unsubscribe = subscribeWorkspaces(setWorkspaces)
    return () => { alive = false; unsubscribe() }
  }, [])

  // Close the per-workspace menu on outside click / Escape
  useEffect(() => {
    if (!menuFor) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuFor(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuFor(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuFor])

  const handleLeaveOrDelete = async (ws: Workspace) => {
    setMenuFor(null)
    const isOwner = ws.ownerId === user?.id
    const verb = isOwner ? 'Delete' : 'Leave'
    const message = isOwner
      ? `Delete "${ws.name}"? All projects and tasks will be permanently deleted.`
      : `Leave "${ws.name}"? You'll lose access to its projects and tasks.`
    if (!confirm(message)) return
    try {
      if (isOwner) {
        await api.delete(`/workspaces/${ws.id}`)
        toast.success('Workspace deleted')
      } else {
        await api.delete(`/workspaces/${ws.id}/members/${user!.id}`)
        toast.success('Left workspace')
      }
      invalidateWorkspaces()
      if (currentWorkspaceId === ws.id) router.push('/dashboard')
    } catch (err: any) {
      toast.error(err.response?.data?.message || `Failed to ${verb.toLowerCase()} workspace`)
    }
  }

  const navItems = currentWorkspaceId ? [
    { href: `/dashboard`,                                          icon: LayoutDashboard, label: 'Dashboard' },
    { href: `/workspaces/${currentWorkspaceId}`,                   icon: FolderKanban,    label: 'Projects'  },
    { href: `/workspaces/${currentWorkspaceId}/members`,           icon: Users,           label: 'Members'   },
    { href: `/workspaces/${currentWorkspaceId}/settings`,          icon: Settings,        label: 'Settings'  },
  ] : [
    { href: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  ]

  return (
    <aside className="w-60 shrink-0 h-screen sticky top-0 flex flex-col bg-surface border-r border-line transition-colors">
      {/* Logo */}
      <div className="h-14 flex items-center px-4 border-b border-line">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 bg-primary rounded-lg flex items-center justify-center">
            <GitMerge className="w-4 h-4 text-primary-fg" fill="currentColor" />
          </div>
          <span className="font-semibold text-ink">Relay</span>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => (
          <Link key={item.href} href={item.href}
            className={cn(
              'flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors',
              pathname === item.href
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-ink-muted hover:text-ink hover:bg-surface-2'
            )}>
            <item.icon className="w-4 h-4" />
            {item.label}
          </Link>
        ))}

        {/* Workspaces */}
        <div className="pt-4">
          <button onClick={() => setShowWorkspaces(!showWorkspaces)}
            className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-medium text-ink-subtle hover:text-ink-muted uppercase tracking-wider">
            Workspaces
            <ChevronDown className={cn('w-3 h-3 transition-transform', showWorkspaces && 'rotate-180')} />
          </button>
          {showWorkspaces && (
            <div className="mt-1 space-y-0.5">
              {workspaces.map((ws) => {
                const isOwner = ws.ownerId === user?.id
                const active  = currentWorkspaceId === ws.id
                const open    = menuFor === ws.id
                return (
                  <div key={ws.id} className="relative group">
                    <Link href={`/workspaces/${ws.id}`}
                      className={cn(
                        'flex items-center gap-2.5 pl-3 pr-9 py-2 rounded-lg text-sm transition-colors',
                        active
                          ? 'bg-surface-2 text-ink'
                          : 'text-ink-muted hover:text-ink hover:bg-surface-2'
                      )}>
                      <div className="w-5 h-5 rounded bg-primary/20 text-primary text-xs flex items-center justify-center font-medium shrink-0">
                        {ws.name[0].toUpperCase()}
                      </div>
                      <span className="truncate">{ws.name}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuFor(open ? null : ws.id) }}
                      aria-label="Workspace actions"
                      className={cn(
                        'absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md transition',
                        'text-ink-subtle hover:text-ink hover:bg-line',
                        open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100',
                      )}
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                    {open && (
                      <div
                        ref={menuRef}
                        className="absolute right-1 top-full mt-1 z-30 min-w-[160px] rounded-lg border border-line bg-surface shadow-lg py-1"
                      >
                        <button
                          onClick={() => handleLeaveOrDelete(ws)}
                          className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-label-red-fg hover:bg-label-red/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {isOwner ? 'Delete workspace' : 'Leave workspace'}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
              <Link href="/dashboard?new=1"
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-ink-subtle hover:text-ink-muted hover:bg-surface-2 transition-colors">
                <Plus className="w-4 h-4" />
                New workspace
              </Link>
            </div>
          )}
        </div>
      </nav>

      {/* User footer */}
      <div className="px-3 py-3 border-t border-line">
        <div className="flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-surface-2 transition group">
          <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center text-primary-fg text-xs font-medium shrink-0">
            {user ? getInitials(user.name) : '?'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-ink truncate">{user?.name}</p>
            <p className="text-xs text-ink-subtle truncate">{user?.email}</p>
          </div>
          <button onClick={logout} aria-label="Log out"
            className="opacity-0 group-hover:opacity-100 transition text-ink-subtle hover:text-label-red-fg">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  )
}
