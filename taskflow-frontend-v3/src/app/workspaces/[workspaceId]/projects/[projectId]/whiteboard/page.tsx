'use client'
// Real-time collaborative whiteboard with two themes (clean whiteboard, or
// chalkboard with chalk texture) and a full element toolkit:
//   - Free drawing: pen, highlighter, eraser
//   - Shapes: line, arrow, rectangle, ellipse (filled or outlined)
//   - Text: click to place an editable text element
//
// Architecture:
// - Server holds a flat `elements[]` (discriminated by `type`) per room plus a
//   room-level theme. Free strokes stream incrementally (`wb:stroke-*` events)
//   so collaborators see ink as it's drawn; shapes/text commit on release via
//   `wb:element-add` (we never broadcast in-progress shape previews).
// - The canvas state lives in refs so pointer events don't trigger React
//   re-renders. Only "user-visible" state (participants, presenter, drawers,
//   tool selection, theme) goes through `useState`.
// - `setStrokeStyle` is the single source of truth for ctx state per stroke —
//   it always resets `globalAlpha` / `shadowBlur` / `globalCompositeOperation`
//   first so styling never leaks between elements.

import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import type { Socket } from 'socket.io-client'
import { useAuth } from '@/context/AuthContext'
import { connectWhiteboard } from '@/lib/socket'
import Sidebar from '@/components/layout/Sidebar'
import Link from 'next/link'
import toast from 'react-hot-toast'
import {
  ChevronLeft, Crown, Eraser, Trash2,
  Pencil, Undo2, Wifi, WifiOff, Users, Hand, Eye,
  Highlighter, Minus, MoveUpRight, Square, Circle, Type, Sun, Moon, Download,
  Shield,
} from 'lucide-react'
import { cn, getInitials } from '@/lib/utils'

type Point = { x: number; y: number }
type Tool = 'pen' | 'highlighter' | 'eraser' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'text'
type Theme = 'whiteboard' | 'chalkboard'

type StrokeTool = 'pen' | 'highlighter' | 'eraser'
type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse'

type StrokeElement = {
  id: string; by: string; type: 'stroke'
  tool: StrokeTool
  color: string; width: number
  points: Point[]
}
type ShapeElement = {
  id: string; by: string; type: 'shape'
  shape: ShapeKind
  color: string; width: number
  filled: boolean
  from: Point; to: Point
}
type TextElement = {
  id: string; by: string; type: 'text'
  color: string; size: number
  position: Point; text: string
}
type Element = StrokeElement | ShapeElement | TextElement

type Participant = {
  socketId: string; id: string; name: string; email: string; avatar?: string | null
}

const WHITEBOARD_COLORS = ['#1f2937', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899']
const CHALKBOARD_COLORS = ['#ffffff', '#fecaca', '#fde68a', '#bbf7d0', '#bfdbfe', '#ddd6fe', '#fbcfe8']
const WIDTHS = [2, 4, 8, 16]
const CHALK_FONT = '"Comic Sans MS", "Caveat", "Patrick Hand", system-ui, sans-serif'
const WHITE_FONT = 'Inter, system-ui, sans-serif'

const paletteForTheme = (t: Theme) => t === 'chalkboard' ? CHALKBOARD_COLORS : WHITEBOARD_COLORS
const fontForTheme    = (t: Theme) => t === 'chalkboard' ? CHALK_FONT : WHITE_FONT
const textSizeFor     = (w: number) => w * 5 + 12  // widths 2/4/8/16 -> 22/32/52/92 px

function colorFromId(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  const palette = ['#ef4444','#f59e0b','#10b981','#3b82f6','#8b5cf6','#ec4899','#14b8a6','#f97316']
  return palette[h % palette.length]
}

// ─── Canvas drawing primitives ────────────────────────────────────────────

// Apply line styling + theme effects for a stroke or shape stroke. Always
// resets alpha/shadow/composite first so prior elements never leak through.
function setStrokeStyle(
  ctx: CanvasRenderingContext2D,
  s: { color: string; width: number; tool?: StrokeTool },
  theme: Theme,
) {
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0
  ctx.globalCompositeOperation = 'source-over'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = s.width

  if (s.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.strokeStyle = 'rgba(0,0,0,1)'
    return
  }
  ctx.strokeStyle = s.color

  if (s.tool === 'highlighter') {
    ctx.lineCap = 'butt'
    ctx.globalAlpha = theme === 'chalkboard' ? 0.5 : 0.35
  } else if (theme === 'chalkboard') {
    ctx.globalAlpha = 0.88
    ctx.shadowColor = s.color
    ctx.shadowBlur = 1.5
  }
}

function drawStrokeElement(ctx: CanvasRenderingContext2D, s: StrokeElement, theme: Theme) {
  if (s.points.length === 0) return
  ctx.save()
  setStrokeStyle(ctx, s, theme)
  ctx.beginPath()
  const [first, ...rest] = s.points
  ctx.moveTo(first.x, first.y)
  if (rest.length === 0) {
    // Single dot — draw a tiny segment so a tap is visible.
    ctx.lineTo(first.x + 0.01, first.y + 0.01)
  } else {
    for (const p of rest) ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()
  ctx.restore()
}

function drawSegment(
  ctx: CanvasRenderingContext2D,
  s: { color: string; width: number; tool?: StrokeTool },
  from: Point, to: Point,
  theme: Theme,
) {
  ctx.save()
  setStrokeStyle(ctx, s, theme)
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x, to.y)
  ctx.stroke()
  ctx.restore()
}

function drawShape(ctx: CanvasRenderingContext2D, sh: ShapeElement, theme: Theme) {
  ctx.save()
  setStrokeStyle(ctx, { color: sh.color, width: sh.width }, theme)
  ctx.fillStyle = sh.color
  const { from, to } = sh

  if (sh.shape === 'line') {
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
  } else if (sh.shape === 'arrow') {
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
    const angle = Math.atan2(to.y - from.y, to.x - from.x)
    const head = Math.max(8, sh.width * 3)
    ctx.beginPath()
    ctx.moveTo(to.x, to.y)
    ctx.lineTo(to.x - head * Math.cos(angle - Math.PI / 6), to.y - head * Math.sin(angle - Math.PI / 6))
    ctx.lineTo(to.x - head * Math.cos(angle + Math.PI / 6), to.y - head * Math.sin(angle + Math.PI / 6))
    ctx.closePath()
    ctx.fill()
  } else if (sh.shape === 'rect') {
    const x = Math.min(from.x, to.x)
    const y = Math.min(from.y, to.y)
    const w = Math.abs(to.x - from.x)
    const h = Math.abs(to.y - from.y)
    if (sh.filled) {
      ctx.save()
      ctx.globalAlpha = (theme === 'chalkboard' ? 0.85 : 1) * 0.3
      ctx.fillRect(x, y, w, h)
      ctx.restore()
    }
    ctx.strokeRect(x, y, w, h)
  } else if (sh.shape === 'ellipse') {
    const cx = (from.x + to.x) / 2
    const cy = (from.y + to.y) / 2
    const rx = Math.abs(to.x - from.x) / 2
    const ry = Math.abs(to.y - from.y) / 2
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
    if (sh.filled) {
      ctx.save()
      ctx.globalAlpha = (theme === 'chalkboard' ? 0.85 : 1) * 0.3
      ctx.fill()
      ctx.restore()
    }
    ctx.stroke()
  }
  ctx.restore()
}

function drawText(ctx: CanvasRenderingContext2D, t: TextElement, theme: Theme) {
  ctx.save()
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = t.color
  ctx.font = `${t.size}px ${fontForTheme(theme)}`
  ctx.textBaseline = 'top'
  if (theme === 'chalkboard') {
    ctx.globalAlpha = 0.92
    ctx.shadowColor = t.color
    ctx.shadowBlur = 1
  }
  const lines = t.text.split('\n')
  const lineHeight = t.size * 1.2
  let y = t.position.y
  for (const line of lines) {
    ctx.fillText(line, t.position.x, y)
    y += lineHeight
  }
  ctx.restore()
}

function drawElement(ctx: CanvasRenderingContext2D, el: Element, theme: Theme) {
  if (el.type === 'stroke') drawStrokeElement(ctx, el, theme)
  else if (el.type === 'shape') drawShape(ctx, el, theme)
  else if (el.type === 'text') drawText(ctx, el, theme)
}

// ─── Page component ───────────────────────────────────────────────────────

export default function WhiteboardPage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>()
  const { user, token, loading } = useAuth()
  const router = useRouter()

  // React state — only what affects rendering.
  const [connected, setConnected] = useState(false)
  const [participants, setParticipants] = useState<Participant[]>([])
  const [presenterId, setPresenterId] = useState<string | null>(null)
  const [ownerUserId, setOwnerUserId] = useState<string | null>(null)
  const [drawers, setDrawers] = useState<Set<string>>(new Set())
  const [mySocketId, setMySocketId] = useState<string | null>(null)
  const [projectName, setProjectName] = useState('')
  const [theme, setTheme] = useState<Theme>('whiteboard')
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState<string>(WHITEBOARD_COLORS[0])
  const [strokeWidth, setStrokeWidth] = useState(4)
  const [filled, setFilled] = useState(false)
  const [textInput, setTextInput] = useState<{ x: number; y: number; value: string } | null>(null)

  // Refs — mutable state read by the hot canvas path.
  const socketRef = useRef<Socket | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const elementsRef = useRef<Element[]>([])
  const inProgressStrokesRef = useRef<Map<string, StrokeElement>>(new Map())
  const drawingStrokeRef = useRef<{ id: string } | null>(null)
  const draftShapeRef = useRef<ShapeElement | null>(null)
  const cursorsRef = useRef<Map<string, { x: number; y: number; color: string; name: string; t: number }>>(new Map())
  const rafRef = useRef<number | null>(null)
  const cursorThrottleRef = useRef<number>(0)
  // Mirrors of state for handlers that need the latest value without
  // re-creating closures every render.
  const mySocketIdRef = useRef<string | null>(null)
  const themeRef = useRef<Theme>('whiteboard')
  const drawersRef = useRef<Set<string>>(new Set())
  const presenterIdRef = useRef<string | null>(null)
  const participantsByIdRef = useRef<Map<string, Participant>>(new Map())

  const isPresenter = presenterId !== null && presenterId === mySocketId
  // The room owner is the first joiner; their access persists even after they
  // hand off the presenter role. Tracked by user.id so a reconnect (refresh /
  // second tab) still grants them owner privileges.
  const isOwner = ownerUserId !== null && user?.id === ownerUserId
  const canManage = isPresenter || isOwner
  const canDraw = canManage || (mySocketId !== null && drawers.has(mySocketId))
  const presenter = participants.find((p) => p.socketId === presenterId)
  const palette = paletteForTheme(theme)
  const isChalk = theme === 'chalkboard'
  const shapeToolActive = tool === 'line' || tool === 'arrow' || tool === 'rect' || tool === 'ellipse'

  // ─── Auth redirect ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!loading && !user) router.push('/auth/login')
  }, [user, loading, router])

  // ─── Canvas setup + resize ─────────────────────────────────────────────
  const scheduleRedraw = useCallback(() => {
    if (rafRef.current != null) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      const canvas = canvasRef.current
      const ctx = ctxRef.current
      if (!canvas || !ctx) return
      const rect = canvas.getBoundingClientRect()
      ctx.clearRect(0, 0, rect.width, rect.height)
      const t = themeRef.current
      for (const el of elementsRef.current) drawElement(ctx, el, t)
      if (draftShapeRef.current) drawShape(ctx, draftShapeRef.current, t)
      const me = mySocketIdRef.current
      const now = performance.now()
      cursorsRef.current.forEach((c, id) => {
        if (id === me) return
        if (now - c.t > 5000) return
        drawCursorLabel(ctx, c.x, c.y, c.name, c.color)
      })
    })
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctxRef.current = ctx

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const rect = canvas.getBoundingClientRect()
      canvas.width = Math.round(rect.width * dpr)
      canvas.height = Math.round(rect.height * dpr)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.scale(dpr, dpr)
      scheduleRedraw()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    window.addEventListener('resize', resize)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [scheduleRedraw])

  // ─── Socket lifecycle ──────────────────────────────────────────────────
  useEffect(() => {
    if (!token || !user) return
    const socket = connectWhiteboard(token)
    socketRef.current = socket

    socket.on('connect', () => {
      setConnected(true)
      socket.emit('join', { projectId })
    })
    socket.on('connect_error', (err) => toast.error(`Connection failed: ${err.message}`))
    socket.on('disconnect', () => setConnected(false))
    socket.on('wb:error', (msg: string) => toast.error(msg))

    socket.on('wb:state', (state: {
      me: string; projectName: string; presenterId: string; ownerUserId: string | null;
      drawers: string[]; elements: Element[]; theme: Theme;
      participants: Participant[];
    }) => {
      mySocketIdRef.current = state.me
      presenterIdRef.current = state.presenterId
      themeRef.current = state.theme
      const drawerSet = new Set(state.drawers)
      drawersRef.current = drawerSet
      setMySocketId(state.me)
      setProjectName(state.projectName)
      setPresenterId(state.presenterId)
      setOwnerUserId(state.ownerUserId)
      setDrawers(drawerSet)
      setParticipants(state.participants)
      setTheme(state.theme)
      // Auto-swap to the new palette if our color isn't in it.
      const pal = paletteForTheme(state.theme)
      setColor((prev) => pal.includes(prev) ? prev : pal[0])
      elementsRef.current = state.elements
      inProgressStrokesRef.current = new Map()
      scheduleRedraw()
    })

    socket.on('wb:peer-joined', (p: Participant) => {
      setParticipants((prev) => [...prev.filter((x) => x.socketId !== p.socketId), p])
    })

    socket.on('wb:peer-left', ({ socketId }: { socketId: string }) => {
      setParticipants((prev) => prev.filter((p) => p.socketId !== socketId))
      cursorsRef.current.delete(socketId)
      scheduleRedraw()
    })

    socket.on('wb:presenter', (id: string) => {
      presenterIdRef.current = id
      setPresenterId(id)
    })

    socket.on('wb:drawers', (ids: string[]) => {
      const next = new Set(ids)
      const me = mySocketIdRef.current
      const wasPresenter = presenterIdRef.current === me
      if (me && !wasPresenter) {
        const wasDrawer = drawersRef.current.has(me)
        const isDrawer = next.has(me)
        if (isDrawer && !wasDrawer) toast.success('You can now draw on the board')
        else if (!isDrawer && wasDrawer) {
          toast('Drawing access removed')
          drawingStrokeRef.current = null
          draftShapeRef.current = null
        }
      }
      drawersRef.current = next
      setDrawers(next)
    })

    socket.on('wb:draw-request', ({ from, name }: { from: string; name: string }) => {
      toast(
        (t) => (
          <div className="flex items-center gap-2">
            <span className="text-sm"><span className="font-medium">{name}</span> wants to draw</span>
            <button
              onClick={() => {
                socketRef.current?.emit('wb:grant-draw', { to: from })
                toast.dismiss(t.id)
              }}
              className="px-2 py-0.5 rounded-md bg-emerald-500 text-white text-xs hover:bg-emerald-600"
            >
              Grant
            </button>
            <button onClick={() => toast.dismiss(t.id)} className="px-2 py-0.5 rounded-md text-xs text-slate-500 hover:text-slate-700">
              Dismiss
            </button>
          </div>
        ),
        { duration: 10000 },
      )
    })

    socket.on('wb:theme', ({ theme: next }: { theme: Theme }) => {
      themeRef.current = next
      setTheme(next)
      const pal = paletteForTheme(next)
      setColor((prev) => pal.includes(prev) ? prev : pal[0])
      scheduleRedraw()
    })

    socket.on('wb:stroke-start', (s: StrokeElement) => {
      elementsRef.current.push(s)
      inProgressStrokesRef.current.set(s.id, s)
      drawStrokeElement(ctxRef.current!, s, themeRef.current)
    })

    socket.on('wb:stroke-point', ({ id, point }: { id: string; point: Point }) => {
      const s = inProgressStrokesRef.current.get(id)
        ?? (elementsRef.current.find((x) => x.id === id && x.type === 'stroke') as StrokeElement | undefined)
      if (!s) return
      const prev = s.points[s.points.length - 1]
      s.points.push(point)
      drawSegment(ctxRef.current!, s, prev, point, themeRef.current)
    })

    socket.on('wb:stroke-end', ({ id }: { id: string }) => {
      inProgressStrokesRef.current.delete(id)
    })

    socket.on('wb:element-add', (el: Element) => {
      elementsRef.current.push(el)
      drawElement(ctxRef.current!, el, themeRef.current)
    })

    socket.on('wb:element-remove', ({ id }: { id: string }) => {
      elementsRef.current = elementsRef.current.filter((e) => e.id !== id)
      inProgressStrokesRef.current.delete(id)
      scheduleRedraw()
    })

    socket.on('wb:clear', () => {
      elementsRef.current = []
      inProgressStrokesRef.current.clear()
      draftShapeRef.current = null
      scheduleRedraw()
    })

    socket.on('wb:cursor', ({ socketId, x, y }: { socketId: string; x: number; y: number }) => {
      const author = participantsByIdRef.current.get(socketId)
      cursorsRef.current.set(socketId, {
        x, y, color: colorFromId(socketId), name: author?.name ?? '…', t: performance.now(),
      })
      scheduleRedraw()
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user, projectId])

  // Fast lookup of participants by socketId for the cursor handler.
  useEffect(() => {
    const map = new Map<string, Participant>()
    for (const p of participants) map.set(p.socketId, p)
    participantsByIdRef.current = map
  }, [participants])

  // Keep the theme ref in sync with state for non-socket callers.
  useEffect(() => { themeRef.current = theme }, [theme])

  // ─── Keyboard shortcuts ────────────────────────────────────────────────
  // Single-key tool switching (p/h/e/l/a/r/o/t), Ctrl/Cmd-Z to undo.
  // Suppressed when the text-input overlay is open or a form field is focused.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (textInput) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return

      const key = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && key === 'z') {
        e.preventDefault()
        socketRef.current?.emit('wb:undo-mine')
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const map: Record<string, Tool> = {
        p: 'pen', h: 'highlighter', e: 'eraser',
        l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', t: 'text',
      }
      if (map[key]) { e.preventDefault(); setTool(map[key]) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [textInput])

  // ─── Pointer handlers ─────────────────────────────────────────────────
  const pointFromEvent = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const makeId = () => `${mySocketId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    if (!canDraw) return
    const sock = socketRef.current
    if (!sock) return
    const point = pointFromEvent(e)

    if (tool === 'text') {
      // Commit any in-progress text input first by toggling state.
      setTextInput({ x: point.x, y: point.y, value: '' })
      return
    }

    e.currentTarget.setPointerCapture(e.pointerId)

    if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
      const id = makeId()
      const stroke: StrokeElement = {
        id, by: mySocketId || 'local', type: 'stroke',
        tool, color, width: strokeWidth, points: [point],
      }
      elementsRef.current.push(stroke)
      inProgressStrokesRef.current.set(id, stroke)
      drawingStrokeRef.current = { id }
      drawStrokeElement(ctxRef.current!, stroke, themeRef.current)
      sock.emit('wb:stroke-start', { id, point, color, width: strokeWidth, tool })
      return
    }

    if (shapeToolActive) {
      // Local draft only — shape previews aren't broadcast (too chatty).
      draftShapeRef.current = {
        id: makeId(),
        by: mySocketId || 'local',
        type: 'shape',
        shape: tool as ShapeKind,
        color, width: strokeWidth, filled,
        from: point, to: point,
      }
      scheduleRedraw()
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return
    const sock = socketRef.current
    if (!sock) return
    const point = pointFromEvent(e)

    const now = performance.now()
    if (now - cursorThrottleRef.current > 33) {
      cursorThrottleRef.current = now
      sock.emit('wb:cursor', { x: point.x, y: point.y })
    }

    const drawing = drawingStrokeRef.current
    if (drawing) {
      const stroke = inProgressStrokesRef.current.get(drawing.id)
      if (!stroke) return
      const prev = stroke.points[stroke.points.length - 1]
      if (prev && Math.hypot(point.x - prev.x, point.y - prev.y) < 1) return
      stroke.points.push(point)
      drawSegment(ctxRef.current!, stroke, prev, point, themeRef.current)
      sock.emit('wb:stroke-point', { id: drawing.id, point })
      return
    }

    const draft = draftShapeRef.current
    if (draft) {
      draft.to = point
      scheduleRedraw()
    }
  }

  const onPointerUp = () => {
    const drawing = drawingStrokeRef.current
    if (drawing) {
      drawingStrokeRef.current = null
      inProgressStrokesRef.current.delete(drawing.id)
      socketRef.current?.emit('wb:stroke-end', { id: drawing.id })
      return
    }
    const draft = draftShapeRef.current
    if (draft) {
      draftShapeRef.current = null
      const dx = draft.to.x - draft.from.x
      const dy = draft.to.y - draft.from.y
      if (Math.hypot(dx, dy) < 3) {
        // Discard zero-size shapes (click without drag).
        scheduleRedraw()
        return
      }
      elementsRef.current.push(draft)
      socketRef.current?.emit('wb:element-add', draft)
      scheduleRedraw()
    }
  }

  // ─── Text commit ───────────────────────────────────────────────────────
  const commitText = () => {
    if (!textInput) return
    const text = textInput.value.replace(/\s+$/, '')
    setTextInput(null)
    if (!text || !canDraw) return
    const el: TextElement = {
      id: makeId(),
      by: mySocketId || 'local',
      type: 'text',
      color, size: textSizeFor(strokeWidth),
      position: { x: textInput.x, y: textInput.y },
      text,
    }
    elementsRef.current.push(el)
    drawText(ctxRef.current!, el, themeRef.current)
    socketRef.current?.emit('wb:element-add', el)
  }
  const cancelText = () => setTextInput(null)

  // ─── Toolbar actions ───────────────────────────────────────────────────
  const handleClear = () => {
    if (!canManage) { toast.error('Only the presenter or owner can clear the board'); return }
    if (!confirm('Clear the whole board for everyone?')) return
    socketRef.current?.emit('wb:clear')
  }
  const handleUndo = () => socketRef.current?.emit('wb:undo-mine')
  const passPresenter = (toSocketId: string) => {
    if (!canManage) return
    socketRef.current?.emit('wb:presenter-pass', { to: toSocketId })
  }
  const grantDraw = (toSocketId: string) => {
    if (!canManage) return
    socketRef.current?.emit('wb:grant-draw', { to: toSocketId })
  }
  const revokeDraw = (fromSocketId: string) => {
    if (!canManage) return
    socketRef.current?.emit('wb:revoke-draw', { from: fromSocketId })
  }
  const requestDraw = () => {
    socketRef.current?.emit('wb:request-draw')
    toast('Asked the presenter for permission')
  }
  const toggleTheme = () => {
    if (!canManage) { toast.error('Only the presenter or owner can switch the board theme'); return }
    socketRef.current?.emit('wb:theme', { theme: isChalk ? 'whiteboard' : 'chalkboard' })
  }

  // Export the current board (with theme background) as a PNG. The on-screen
  // canvas is transparent under the strokes, so we composite onto a fresh
  // canvas with the theme's background colour first.
  const exportPNG = () => {
    const src = canvasRef.current
    if (!src) return
    const out = document.createElement('canvas')
    out.width = src.width
    out.height = src.height
    const ctx = out.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = isChalk ? '#13402a' : '#ffffff'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(src, 0, 0)
    out.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const safeName = (projectName || 'whiteboard').replace(/[^\w-]+/g, '-')
      a.download = `${safeName}-${Date.now()}.png`
      a.click()
      URL.revokeObjectURL(url)
    }, 'image/png')
  }

  const cursorStyle = !canDraw
    ? 'not-allowed'
    : tool === 'eraser' ? 'cell'
    : tool === 'text' ? 'text'
    : 'crosshair'

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar currentWorkspaceId={workspaceId} />

      <main className="flex-1 flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
        {/* Header */}
        <div className="shrink-0 bg-slate-50/80 dark:bg-slate-950/80 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link href={`/workspaces/${workspaceId}/projects/${projectId}`} className="btn-ghost p-1">
              <ChevronLeft className="w-4 h-4" />
            </Link>
            <h1 className="font-semibold text-slate-900 dark:text-white">
              {projectName || 'Whiteboard'}
            </h1>
            <span className="text-slate-400 text-sm">/ {isChalk ? 'Chalkboard' : 'Whiteboard'}</span>
            {connected
              ? <span className="ml-2 flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"><Wifi className="w-3.5 h-3.5" /> live</span>
              : <span className="ml-2 flex items-center gap-1 text-xs text-slate-400"><WifiOff className="w-3.5 h-3.5" /> connecting…</span>
            }
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={exportPNG}
              title="Download as PNG"
              className="btn-ghost flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" /> Export
            </button>
            {canManage && (
              <button
                onClick={toggleTheme}
                title={isChalk ? 'Switch to whiteboard' : 'Switch to chalkboard'}
                className="btn-secondary flex items-center gap-1.5"
              >
                {isChalk ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {isChalk ? 'Whiteboard' : 'Chalkboard'}
              </button>
            )}
            {!canDraw && mySocketId && presenterId && (
              <button onClick={requestDraw} className="btn-secondary flex items-center gap-1.5">
                <Hand className="w-4 h-4" /> Request to draw
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Canvas + toolbar */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Toolbar */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2 flex items-center gap-3 flex-wrap">
              <div className={cn('flex items-center gap-3 flex-wrap', !canDraw && 'opacity-50 pointer-events-none')}>
                {/* Tools */}
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <ToolButton active={tool === 'pen'}         onClick={() => setTool('pen')}         label="Pen"><Pencil className="w-4 h-4" /></ToolButton>
                  <ToolButton active={tool === 'highlighter'} onClick={() => setTool('highlighter')} label="Highlighter"><Highlighter className="w-4 h-4" /></ToolButton>
                  <ToolButton active={tool === 'eraser'}      onClick={() => setTool('eraser')}      label="Eraser"><Eraser className="w-4 h-4" /></ToolButton>
                  <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-0.5" />
                  <ToolButton active={tool === 'line'}    onClick={() => setTool('line')}    label="Line"><Minus className="w-4 h-4" /></ToolButton>
                  <ToolButton active={tool === 'arrow'}   onClick={() => setTool('arrow')}   label="Arrow"><MoveUpRight className="w-4 h-4" /></ToolButton>
                  <ToolButton active={tool === 'rect'}    onClick={() => setTool('rect')}    label="Rectangle"><Square className="w-4 h-4" /></ToolButton>
                  <ToolButton active={tool === 'ellipse'} onClick={() => setTool('ellipse')} label="Ellipse"><Circle className="w-4 h-4" /></ToolButton>
                  <ToolButton active={tool === 'text'}    onClick={() => setTool('text')}    label="Text"><Type className="w-4 h-4" /></ToolButton>
                </div>

                {/* Colors */}
                <div className="flex items-center gap-1">
                  {palette.map((c) => (
                    <button
                      key={c}
                      onClick={() => setColor(c)}
                      style={{ background: c }}
                      className={cn(
                        'w-6 h-6 rounded-full transition ring-offset-2 ring-offset-white dark:ring-offset-slate-900 border',
                        c === '#ffffff' ? 'border-slate-300' : 'border-transparent',
                        color === c ? 'ring-2 ring-slate-900 dark:ring-white' : '',
                      )}
                      aria-label={`Color ${c}`}
                    />
                  ))}
                </div>

                {/* Width */}
                <div className="flex items-center gap-1">
                  {WIDTHS.map((w) => (
                    <button
                      key={w}
                      onClick={() => setStrokeWidth(w)}
                      className={cn(
                        'w-7 h-7 rounded-md flex items-center justify-center transition',
                        strokeWidth === w ? 'bg-slate-200 dark:bg-slate-700' : 'hover:bg-slate-100 dark:hover:bg-slate-800',
                      )}
                      aria-label={`Width ${w}`}
                    >
                      <span className="rounded-full bg-slate-700 dark:bg-slate-200" style={{ width: w, height: w }} />
                    </button>
                  ))}
                </div>

                {(tool === 'rect' || tool === 'ellipse') && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filled}
                      onChange={(e) => setFilled(e.target.checked)}
                      className="accent-brand-500"
                    />
                    Fill
                  </label>
                )}

                <div className="h-6 w-px bg-slate-200 dark:bg-slate-800" />

                <button onClick={handleUndo} className="btn-ghost flex items-center gap-1 text-sm" title="Undo your last element">
                  <Undo2 className="w-4 h-4" /> Undo mine
                </button>

                <button
                  onClick={handleClear}
                  disabled={!canManage}
                  title={canManage ? 'Clear the board for everyone' : 'Only the presenter or owner can clear'}
                  className={cn(
                    'flex items-center gap-1 px-2 py-1 rounded-md text-sm transition',
                    canManage ? 'text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20' : 'text-slate-300 cursor-not-allowed',
                  )}
                >
                  <Trash2 className="w-4 h-4" /> Clear all
                </button>
              </div>

              <div className="ml-auto text-xs text-slate-500 flex items-center gap-3">
                {!canDraw && (
                  <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                    <Eye className="w-3.5 h-3.5" /> View-only
                  </span>
                )}
                {presenter ? (
                  <span className="flex items-center gap-1">
                    <Crown className="w-3.5 h-3.5 text-amber-500" />
                    Presenter: <span className="font-medium text-slate-700 dark:text-slate-200">{presenter.name}</span>
                    {isPresenter && <span className="text-slate-400">(you)</span>}
                    {isOwner && !isPresenter && (
                      <span className="ml-2 inline-flex items-center gap-1 text-violet-600 dark:text-violet-400">
                        <Shield className="w-3.5 h-3.5" /> Owner (you)
                      </span>
                    )}
                  </span>
                ) : 'No presenter'}
              </div>
            </div>

            {/* Canvas surface */}
            <div
              className={cn(
                'flex-1 relative overflow-hidden',
                isChalk ? 'wb-chalkboard' : 'bg-white dark:bg-slate-100',
              )}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className="block w-full h-full touch-none"
                style={{ cursor: cursorStyle }}
              />

              {/* Text input overlay (positioned over the canvas at the click point) */}
              {textInput && (
                <textarea
                  autoFocus
                  value={textInput.value}
                  onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
                  onBlur={commitText}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText() }
                    else if (e.key === 'Escape') { e.preventDefault(); cancelText() }
                  }}
                  placeholder="Type · Enter to commit · Shift+Enter newline · Esc cancel"
                  className="absolute outline-none bg-transparent resize-none border-2 border-dashed rounded px-0.5 min-w-[160px] leading-tight"
                  style={{
                    left: textInput.x,
                    top: textInput.y,
                    color,
                    borderColor: color,
                    fontSize: `${textSizeFor(strokeWidth)}px`,
                    fontFamily: fontForTheme(theme),
                    caretColor: color,
                  }}
                />
              )}
            </div>
          </div>

          {/* Participants panel */}
          <aside className="w-64 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
            <div className="px-4 h-10 flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
              <Users className="w-4 h-4 text-slate-500" />
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Participants</span>
              <span className="text-xs text-slate-400 ml-auto">{participants.length}</span>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {participants.map((p) => {
                const isMe = p.socketId === mySocketId
                const isPres = p.socketId === presenterId
                const isParticipantOwner = ownerUserId !== null && p.id === ownerUserId
                const isExplicitDrawer = drawers.has(p.socketId)
                // Owner always has implicit draw access; surface a single,
                // most-significant status label.
                const status = isPres ? 'Presenter'
                  : isParticipantOwner ? 'Owner · can draw'
                  : isExplicitDrawer ? 'Can draw'
                  : 'Viewing'
                return (
                  <div
                    key={p.socketId}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 py-2 rounded-lg group transition',
                      isPres ? 'bg-amber-50 dark:bg-amber-900/20'
                        : isParticipantOwner ? 'bg-violet-50 dark:bg-violet-900/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800',
                    )}
                  >
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium text-white shrink-0"
                      style={{ background: colorFromId(p.socketId) }}
                    >
                      {getInitials(p.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1">
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{p.name}</p>
                        {isPres && <Crown className="w-3 h-3 text-amber-500 shrink-0" />}
                        {isParticipantOwner && <Shield className="w-3 h-3 text-violet-500 shrink-0" />}
                        {isMe && <span className="text-xs text-slate-400">(you)</span>}
                      </div>
                      <p className="text-xs text-slate-500 truncate">{status}</p>
                    </div>
                    {canManage && !isMe && (
                      <div className="flex flex-col items-end gap-0.5 opacity-0 group-hover:opacity-100 transition">
                        {/* Owner's draw permission is implicit — no grant/revoke for them. */}
                        {!isParticipantOwner && (
                          isExplicitDrawer ? (
                            <button onClick={() => revokeDraw(p.socketId)} title="Revoke draw permission" className="text-xs text-red-600 hover:text-red-700">Revoke</button>
                          ) : (
                            <button onClick={() => grantDraw(p.socketId)} title="Grant draw permission" className="text-xs text-emerald-600 hover:text-emerald-700">Grant</button>
                          )
                        )}
                        {!isPres && (
                          <button onClick={() => passPresenter(p.socketId)} title="Pass presenter to this person" className="text-xs text-amber-600 hover:text-amber-700">
                            {isOwner && !isPresenter ? 'Make presenter' : 'Pass'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              {participants.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">No one here yet</p>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  )
}

// ─── Sub-components / helpers ──────────────────────────────────────────────

function ToolButton({ active, onClick, label, children }: {
  active: boolean; onClick: () => void; label: string; children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        'p-1.5 rounded-md transition',
        active
          ? 'bg-white shadow-sm dark:bg-slate-700 text-slate-900 dark:text-white'
          : 'text-slate-500 hover:bg-white/60 dark:hover:bg-slate-700/60',
      )}
    >
      {children}
    </button>
  )
}

function drawCursorLabel(ctx: CanvasRenderingContext2D, x: number, y: number, name: string, color: string) {
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + 12, y + 4)
  ctx.lineTo(x + 4, y + 12)
  ctx.closePath()
  ctx.fill()
  ctx.font = '11px Inter, system-ui, sans-serif'
  const padding = 4
  const w = ctx.measureText(name).width + padding * 2
  const h = 16
  ctx.fillStyle = color
  ctx.beginPath()
  const rx = x + 12, ry = y + 12, r = 4
  ctx.moveTo(rx + r, ry)
  ctx.lineTo(rx + w - r, ry)
  ctx.quadraticCurveTo(rx + w, ry, rx + w, ry + r)
  ctx.lineTo(rx + w, ry + h - r)
  ctx.quadraticCurveTo(rx + w, ry + h, rx + w - r, ry + h)
  ctx.lineTo(rx + r, ry + h)
  ctx.quadraticCurveTo(rx, ry + h, rx, ry + h - r)
  ctx.lineTo(rx, ry + r)
  ctx.quadraticCurveTo(rx, ry, rx + r, ry)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, rx + padding, ry + h / 2)
  ctx.restore()
}
