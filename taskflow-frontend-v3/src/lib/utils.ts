// lib/utils.ts — shared utility functions

import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { formatDistanceToNow, format, isPast } from 'date-fns'

// Merge Tailwind classes safely
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Format date as "3 days ago" or "Jan 15"
export function formatDate(date: string | Date) {
  const d = new Date(date)
  return formatDistanceToNow(d, { addSuffix: true })
}

// Format as "Dec 31, 2024"
export function formatFullDate(date: string | Date) {
  return format(new Date(date), 'MMM d, yyyy')
}

// Check if a date is past and task not done
export function isOverdue(dueDate: string | null, status: string) {
  if (!dueDate || status === 'DONE') return false
  return isPast(new Date(dueDate))
}

// Get initials from a name e.g. "John Doe" -> "JD"
export function getInitials(name: string) {
  return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
}

// Priority color classes — Slate & Citron label palette
export const priorityConfig = {
  LOW:    { label: 'Low',    class: 'bg-surface-2  text-ink-muted    border border-line' },
  MEDIUM: { label: 'Medium', class: 'bg-label-blue   text-label-blue-fg' },
  HIGH:   { label: 'High',   class: 'bg-label-amber  text-label-amber-fg' },
  URGENT: { label: 'Urgent', class: 'bg-label-red    text-label-red-fg' },
}

// Status label map — Slate & Citron label palette
export const statusConfig = {
  TODO:        { label: 'To Do',       class: 'bg-surface-2  text-ink-muted   border border-line' },
  IN_PROGRESS: { label: 'In Progress', class: 'bg-label-blue   text-label-blue-fg'   },
  IN_REVIEW:   { label: 'In Review',   class: 'bg-label-violet text-label-violet-fg' },
  DONE:        { label: 'Done',        class: 'bg-label-green  text-label-green-fg'  },
}
