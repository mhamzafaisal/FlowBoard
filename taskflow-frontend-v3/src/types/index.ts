// types/index.ts — shared TypeScript types for the entire app

export interface User {
  id: string
  name: string
  email: string
  avatar?: string
  createdAt: string
}

export interface Workspace {
  id: string
  name: string
  slug: string
  description?: string
  ownerId: string
  myRole?: 'ADMIN' | 'MEMBER'
  _count?: { members: number; projects: number }
  createdAt: string
}

export interface WorkspaceMember {
  id: string
  workspaceId: string
  userId: string
  role: 'ADMIN' | 'MEMBER'
  joinedAt: string
  user: Pick<User, 'id' | 'name' | 'email' | 'avatar'>
}

export interface Project {
  id: string
  name: string
  description?: string
  workspaceId: string
  createdById: string
  // Optional: list endpoints trim creator metadata to keep payloads small.
  createdBy?: Pick<User, 'id' | 'name' | 'email' | 'avatar'>
  _count?: { tasks: number }
  createdAt: string
}

export type TaskStatus   = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE'
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'

export interface Task {
  id: string
  title: string
  description?: string
  status: TaskStatus
  priority: TaskPriority
  dueDate?: string
  projectId: string
  project?: Pick<Project, 'id' | 'name'>
  assigneeId?: string
  assignee?: Pick<User, 'id' | 'name' | 'email' | 'avatar'>
  createdById: string
  // Optional: list/card endpoints trim creator metadata to keep payloads small.
  createdBy?: Pick<User, 'id' | 'name'>
  createdAt: string
}

export interface KanbanBoard {
  TODO: Task[]
  IN_PROGRESS: Task[]
  IN_REVIEW: Task[]
  DONE: Task[]
}

export interface DashboardStats {
  totalProjects: number
  totalMembers: number
  totalTasks: number
  completionRate: number
  taskCounts: Record<TaskStatus, number>
}

export interface DashboardData {
  stats: DashboardStats
  overdueTasks: Task[]
  upcomingTasks: Task[]
  recentTasks: Task[]
  myTasks: Task[]
}

export interface Invite {
  id: string
  email: string
  workspaceId: string
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'CANCELLED'
  expiresAt: string
  createdAt: string
  sentBy: Pick<User, 'id' | 'name' | 'email'>
}

// GET /api/invites/mine — pending invites addressed to the current user.
export interface MyInvite {
  id: string
  token: string
  email: string
  createdAt: string
  expiresAt: string
  workspace: { id: string; name: string; description?: string }
  sentBy: Pick<User, 'id' | 'name' | 'email' | 'avatar'>
}

// Backend per-email result from bulk invite.
export type BulkInviteStatus =
  | 'sent'
  | 'already-member'
  | 'already-pending'
  | 'invalid'
  | 'error'

export interface BulkInviteResult {
  email: string
  status: BulkInviteStatus
  message?: string
}
