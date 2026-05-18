// lib/api.ts — Axios instance with auth token auto-injected.
// The token is cached in a module variable (primed by AuthContext) so the
// request interceptor doesn't read localStorage on every call.

import axios from 'axios'

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
})

// Cache the token in memory so we don't hit localStorage on every request.
let cachedToken: string | null = null
export function primeAuthToken(token: string | null) { cachedToken = token }

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    if (cachedToken === null) cachedToken = localStorage.getItem('tf_token')
    if (cachedToken) config.headers.Authorization = `Bearer ${cachedToken}`
  }
  return config
})

// Redirect to login on 401 from authenticated endpoints (session expired).
// Auth endpoints (/auth/login, /auth/register) also return 401
// for bad credentials — those must bubble up as toasts, NOT trigger a redirect
// that would reload the page before the toast can render.
api.interceptors.response.use(
  (res) => res,
  (error) => {
    const status = error.response?.status
    const url: string = error.config?.url || ''
    const isAuthEndpoint = url.startsWith('/auth/')
    if (status === 401 && !isAuthEndpoint && typeof window !== 'undefined') {
      cachedToken = null
      localStorage.removeItem('tf_token')
      localStorage.removeItem('tf_user')
      window.location.href = '/auth/login'
    }
    return Promise.reject(error)
  }
)

export default api
