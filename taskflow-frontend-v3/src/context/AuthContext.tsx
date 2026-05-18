'use client'
// context/AuthContext.tsx — global auth state.
//
// The login/register helpers return a tiny "post-auth hint" describing how
// many pending invites were auto-accepted and the first joined workspaceId.
// Callers (the login/register pages) use this to:
//   - show a friendly toast ("Joined N workspace(s)")
//   - jump straight into the workspace the invite pointed to
// Pages that don't care can ignore the return value.

import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import api, { primeAuthToken } from '@/lib/api'
import { fetchWorkspaces, invalidateWorkspaces } from '@/lib/workspacesCache'
import type { User } from '@/types'

export interface PostAuthHint {
  acceptedInvites?: number
  firstWorkspaceId?: string | null
}

interface AuthContextType {
  user: User | null
  token: string | null
  login: (email: string, password: string) => Promise<PostAuthHint>
  register: (name: string, email: string, password: string) => Promise<PostAuthHint>
  logout: () => void
  loading: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser]   = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const router = useRouter()

  // Restore session from localStorage on mount.
  // Guard JSON.parse: a corrupt `tf_user` blob would otherwise throw inside
  // the effect and leave `loading` stuck on true, which makes the whole app
  // look broken (auth pages stay on the spinner, form submits never run).
  useEffect(() => {
    const savedToken = localStorage.getItem('tf_token')
    const savedUser  = localStorage.getItem('tf_user')
    if (savedToken && savedUser) {
      try {
        const parsed = JSON.parse(savedUser)
        primeAuthToken(savedToken)
        setToken(savedToken)
        setUser(parsed)
        // Warm the workspaces cache before any page mounts — saves a
        // round-trip on the first page render after login restore.
        fetchWorkspaces().catch(() => {})
      } catch {
        localStorage.removeItem('tf_token')
        localStorage.removeItem('tf_user')
      }
    }
    setLoading(false)
  }, [])

  const saveSession = (user: User, token: string) => {
    localStorage.setItem('tf_token', token)
    localStorage.setItem('tf_user', JSON.stringify(user))
    primeAuthToken(token)
    invalidateWorkspaces() // user may have been added to new workspaces
    setUser(user)
    setToken(token)
    // Eagerly populate the workspaces cache so the first post-login page
    // doesn't have to wait on it.
    fetchWorkspaces().catch(() => {})
  }

  const login = async (email: string, password: string): Promise<PostAuthHint> => {
    const { data } = await api.post('/auth/login', { email, password })
    saveSession(data.user, data.token)
    return { acceptedInvites: data.acceptedInvites, firstWorkspaceId: data.firstWorkspaceId }
  }

  const register = async (name: string, email: string, password: string): Promise<PostAuthHint> => {
    const { data } = await api.post('/auth/register', { name, email, password })
    saveSession(data.user, data.token)
    return { acceptedInvites: data.acceptedInvites, firstWorkspaceId: data.firstWorkspaceId }
  }

  const logout = () => {
    localStorage.removeItem('tf_token')
    localStorage.removeItem('tf_user')
    primeAuthToken(null)
    invalidateWorkspaces()
    setUser(null)
    setToken(null)
    router.push('/auth/login')
  }

  return (
    <AuthContext.Provider value={{ user, token, login, register, logout, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
