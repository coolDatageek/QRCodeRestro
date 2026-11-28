import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import type { HubConnection } from '@microsoft/signalr'
import { BarChart3, BookOpen, ChefHat, LayoutGrid, LogOut, Menu as MenuIcon, QrCode, Settings, Users, Volume2, VolumeX, Wifi, WifiOff, X, Bell } from 'lucide-react'
import { api, createHub, staffAuth } from '../lib/api'
import type { Order, Settings as SettingsT, Staff, StaffRole } from '../lib/types'
import { beep, setCurrency } from '../lib/format'
import { Button, cx, errMsg, Field, Input, Spinner, toast } from '../components/ui'

/* ---------------- Auth ---------------- */

interface AuthCtx { user: Staff; settings: SettingsT; reloadSettings: () => Promise<void>; logout: () => void; can: (...roles: StaffRole[]) => boolean }
const Ctx = createContext<AuthCtx | null>(null)
export const useAuth = () => useContext(Ctx)!

/* ---------------- Live events ---------------- */

type Handler = (payload: never) => void
interface LiveCtx { on: (event: string, h: Handler) => () => void; connected: boolean }
const Live = createContext<LiveCtx>({ on: () => () => {}, connected: false })
export const useLive = () => useContext(Live)

/** Subscribe to a hub event for the lifetime of a component. */
export function useLiveEvent<T>(event: string, handler: (p: T) => void) {
  const { on } = useLive()
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => on(event, ((p: T) => ref.current(p)) as Handler), [on, event])
}

export function LoginPage() {
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (staffAuth.token) return <Navigate to="/admin" replace />

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const r = await api.post<{ token: string; user: Staff }>('/api/auth/login', { email, password })
      staffAuth.set(r.token)
      nav('/admin', { replace: true })
    } catch (e) {
      setErr(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-brand-50 via-stone-50 to-stone-100 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-3xl bg-white p-7 shadow-xl ring-1 ring-stone-200">
        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-brand-700 text-white"><ChefHat className="size-6" /></div>
          <div>
            <h1 className="text-xl font-bold">Restaurant dashboard</h1>
            <p className="text-sm text-stone-500">Sign in to manage orders</p>
          </div>
        </div>
        <Field label="Email"><Input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Sign in</Button>
      </form>
    </div>
  )
}

/* ---------------- Layout ---------------- */

const nav: { to: string; label: string; icon: ReactNode; roles: StaffRole[] }[] = [
  { to: '/admin', label: 'Live orders', icon: <ChefHat className="size-5" />, roles: ['Owner', 'Manager', 'Waiter', 'Kitchen'] },
  { to: '/admin/tables', label: 'Tables & bills', icon: <LayoutGrid className="size-5" />, roles: ['Owner', 'Manager', 'Waiter'] },
  { to: '/admin/sales', label: 'Sales dashboard', icon: <BarChart3 className="size-5" />, roles: ['Owner', 'Manager'] },
  { to: '/admin/menu', label: 'Menu', icon: <BookOpen className="size-5" />, roles: ['Owner', 'Manager', 'Waiter', 'Kitchen'] },
  { to: '/admin/customers', label: 'Customers', icon: <Users className="size-5" />, roles: ['Owner', 'Manager'] },
  { to: '/admin/qr', label: 'Tables & QR codes', icon: <QrCode className="size-5" />, roles: ['Owner', 'Manager'] },
  { to: '/admin/settings', label: 'Settings', icon: <Settings className="size-5" />, roles: ['Owner', 'Manager', 'Waiter', 'Kitchen'] },
]

export function AdminLayout() {
  const [user, setUser] = useState<Staff | null>(null)
  const [settings, setSettings] = useState<SettingsT | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [connected, setConnected] = useState(false)
  const [sound, setSound] = useState(() => { try { return localStorage.getItem('rq.sound') !== 'off' } catch { return true } })
  const [alerts, setAlerts] = useState<{ id: number; text: string }[]>([])
  const hubRef = useRef<HubConnection | null>(null)
  const listeners = useRef(new Map<string, Set<Handler>>())
  const soundRef = useRef(sound)
  soundRef.current = sound
  const loc = useLocation()
  const navTo = useNavigate()

  const reloadSettings = useCallback(async () => {
    const s = await api.get<SettingsT>('/api/admin/settings')
    setCurrency(s.currencySymbol)
    setSettings(s)
  }, [])

  useEffect(() => {
    if (!staffAuth.token) return
    api.get<Staff>('/api/auth/me').then(setUser).catch(() => {})
    reloadSettings().catch(() => {})
  }, [reloadSettings])

  useEffect(() => setMenuOpen(false), [loc.pathname])

  // One SignalR connection for the whole dashboard.
  useEffect(() => {
    if (!user) return
    const hub = createHub(true)
    hubRef.current = hub
    const emit = (event: string) => (p: unknown) => listeners.current.get(event)?.forEach(h => (h as (x: unknown) => void)(p))
    for (const ev of ['orderCreated', 'orderUpdated', 'tableChanged', 'waiterCalled', 'billRequested', 'menuChanged']) hub.on(ev, emit(ev))

    const pushAlert = (text: string) => {
      const id = Date.now() + Math.random()
      setAlerts(a => [{ id, text }, ...a].slice(0, 5))
      if (soundRef.current) beep()
    }
    hub.on('orderCreated', (o: Order) => {
      if (soundRef.current) beep()
      toast.info(`New order #${o.id} · Table ${o.tableNumber}`)
    })
    hub.on('waiterCalled', (p: { tableNumber: number; customerName?: string }) => pushAlert(`Table ${p.tableNumber} is calling a waiter${p.customerName ? ` (${p.customerName})` : ''}`))
    hub.on('billRequested', (p: { tableNumber: number }) => pushAlert(`Table ${p.tableNumber} asked for the bill`))
    hub.onreconnecting(() => setConnected(false))
    hub.onreconnected(() => { setConnected(true); emit('reconnected')(null) })
    hub.onclose(() => setConnected(false))
    const started = hub.start().then(() => setConnected(true)).catch(() => setConnected(false))
    return () => { started.finally(() => hub.stop()) }
  }, [user])

  const on = useCallback((event: string, h: Handler) => {
    const set = listeners.current.get(event) ?? new Set()
    set.add(h)
    listeners.current.set(event, set)
    return () => { set.delete(h) }
  }, [])

  if (!staffAuth.token) return <Navigate to="/admin/login" replace />
  if (!user || !settings) return <Spinner className="min-h-dvh" />

  const can = (...roles: StaffRole[]) => roles.includes(user.role)
  const logout = () => { staffAuth.set(null); navTo('/admin/login', { replace: true }) }
  const allowed = nav.filter(n => n.roles.includes(user.role))
  const current = allowed.find(n => n.to === loc.pathname) ?? allowed[0]

  const toggleSound = () => {
    const v = !sound
    setSound(v)
    try { localStorage.setItem('rq.sound', v ? 'on' : 'off') } catch { /* ignore */ }
    if (v) beep()
  }

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-3">
      <div className="mb-3 flex items-center gap-3 px-2 py-2">
        {settings.logoUrl
          ? <img src={settings.logoUrl} alt="" className="size-9 rounded-lg object-cover" />
          : <div className="flex size-9 items-center justify-center rounded-lg bg-brand-700 text-white"><ChefHat className="size-5" /></div>}
        <div className="min-w-0">
          <div className="truncate font-bold">{settings.name}</div>
          <div className="truncate text-xs text-stone-500">{user.name} · {user.role}</div>
        </div>
      </div>
      {allowed.map(n => (
        <NavLink key={n.to} to={n.to} end
          className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
            isActive ? 'bg-brand-50 text-brand-800' : 'text-stone-700 hover:bg-stone-100')}>
          {n.icon}{n.label}
        </NavLink>
      ))}
      <div className="mt-auto space-y-1 border-t border-stone-200 pt-3">
        <button onClick={toggleSound} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100">
          {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />} Order sound {sound ? 'on' : 'off'}
        </button>
        <button onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100">
          <LogOut className="size-5" /> Sign out
        </button>
      </div>
    </nav>
  )

  return (
    <Ctx.Provider value={{ user, settings, reloadSettings, logout, can }}>
      <Live.Provider value={{ on, connected }}>
        <div className="min-h-dvh bg-stone-50 lg:pl-64">
          <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-stone-200 bg-white lg:block">{sidebar}</aside>

          {menuOpen && (
            <div className="fixed inset-0 z-50 lg:hidden">
              <div className="absolute inset-0 bg-stone-900/40" onClick={() => setMenuOpen(false)} />
              <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl animate-pop">
                <button className="absolute right-3 top-4 p-1.5 text-stone-500" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
                {sidebar}
              </aside>
            </div>
          )}

          <header className="no-print sticky top-0 z-30 flex items-center gap-3 border-b border-stone-200 bg-white/90 px-4 py-3 backdrop-blur lg:px-8">
            <button className="-ml-1 rounded-lg p-1.5 text-stone-700 hover:bg-stone-100 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu"><MenuIcon className="size-6" /></button>
            <div className="font-semibold lg:hidden">{current?.label}</div>
            <div className="ml-auto flex items-center gap-2">
              <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', connected ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>
                {connected ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}{connected ? 'Live' : 'Reconnecting…'}
              </span>
            </div>
          </header>

          {alerts.length > 0 && (
            <div className="no-print space-y-2 px-4 pt-4 lg:px-8">
              {alerts.map(a => (
                <div key={a.id} className="flex items-center gap-3 rounded-xl bg-amber-100 px-4 py-3 text-sm font-semibold text-amber-900 ring-1 ring-amber-200 animate-pop">
                  <Bell className="size-4 shrink-0" /> <span className="flex-1">{a.text}</span>
                  <button onClick={() => setAlerts(x => x.filter(i => i.id !== a.id))} className="rounded-lg px-2 py-1 hover:bg-amber-200">Done</button>
                </div>
              ))}
            </div>
          )}

          <main className="px-4 py-5 lg:px-8 lg:py-7">
            <Outlet />
          </main>
        </div>
      </Live.Provider>
    </Ctx.Provider>
  )
}

export function RequireRole({ roles, children }: { roles: StaffRole[]; children: ReactNode }) {
  const { user } = useAuth()
  return roles.includes(user.role) ? <>{children}</> : <Navigate to="/admin" replace />
}
