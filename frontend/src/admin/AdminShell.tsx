import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import type { HubConnection } from '@microsoft/signalr'
import { BarChart3, BookOpen, ChefHat, FileSpreadsheet, Gift, LayoutGrid, LogOut, Menu as MenuIcon, QrCode, Settings, Users, Volume2, VolumeX, WifiOff, X, Bell } from 'lucide-react'
import { api, createHub, staffAuth } from '../lib/api'
import type { Order, Settings as SettingsT, Staff, StaffRole } from '../lib/types'
import { audioReady, beep, bell, setCurrency, unlockAudio } from '../lib/format'
import { Button, cx, errMsg, Field, Input, Modal, Spinner, toast } from '../components/ui'
import { ThemeToggle } from '../components/ThemeToggle'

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
    <div className="aurora flex min-h-dvh items-center justify-center p-4">
      <ThemeToggle className="fixed right-4 top-4" />
      <form onSubmit={submit} className="glass-strong w-full max-w-sm space-y-5 rounded-3xl p-7 shadow-2xl shadow-black/60 animate-fadeup">
        <div className="flex items-center gap-3">
          <div className="bg-accent glow flex size-12 items-center justify-center rounded-2xl text-onaccent"><ChefHat className="size-6" /></div>
          <div>
            <h1 className="text-xl font-bold text-white">Restaurant dashboard</h1>
            <p className="text-sm text-zinc-400">Sign in to manage orders</p>
          </div>
        </div>
        <Field label="Email"><Input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
        {err && <p className="text-sm text-rose-400">{err}</p>}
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
  { to: '/admin/report', label: 'Sales report', icon: <FileSpreadsheet className="size-5" />, roles: ['Owner', 'Manager'] },
  { to: '/admin/offers', label: 'Combos & deals', icon: <Gift className="size-5" />, roles: ['Owner', 'Manager'] },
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

  // Browsers block sound until the page is clicked/tapped once: unlock on the first interaction.
  const [audioOk, setAudioOk] = useState(audioReady)
  useEffect(() => {
    if (audioOk) return
    const unlock = () => { unlockAudio(); setTimeout(() => setAudioOk(audioReady()), 150) }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock) }
  }, [audioOk])

  // One SignalR connection for the whole dashboard.
  useEffect(() => {
    if (!user) return
    const hub = createHub(true)
    hubRef.current = hub
    const emit = (event: string) => (p: unknown) => listeners.current.get(event)?.forEach(h => (h as (x: unknown) => void)(p))
    for (const ev of ['orderCreated', 'orderUpdated', 'tableChanged', 'waiterCalled', 'billRequested', 'menuChanged', 'kitchenChanged']) hub.on(ev, emit(ev))
    hub.on('kitchenChanged', () => { reloadSettings().catch(() => {}) })

    const pushAlert = (text: string) => {
      const id = Date.now() + Math.random()
      setAlerts(a => [{ id, text }, ...a].slice(0, 5))
      if (soundRef.current) bell()
      toast.info(text)
    }
    const who = (name?: string | null) => (name ? ` · ${name}` : '')
    hub.on('orderCreated', (o: Order) => {
      if (soundRef.current) beep()
      toast.info(`New order #${o.id} · Table ${o.tableNumber}`)
    })
    hub.on('waiterCalled', (p: { tableNumber: number; customerName?: string | null }) => pushAlert(`🔔 Table ${p.tableNumber}${who(p.customerName)} is calling a waiter`))
    hub.on('billRequested', (p: { tableNumber: number; customerName?: string | null }) => pushAlert(`🧾 Table ${p.tableNumber}${who(p.customerName)} asked for the bill`))
    hub.onreconnecting(() => setConnected(false))
    hub.onreconnected(() => { setConnected(true); emit('reconnected')(null) })
    hub.onclose(() => setConnected(false))
    const started = hub.start().then(() => setConnected(true)).catch(() => setConnected(false))
    return () => { started.finally(() => hub.stop()) }
  }, [user, reloadSettings])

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
    if (v) { unlockAudio(); beep(); setTimeout(() => setAudioOk(audioReady()), 150) }
  }

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-3">
      <div className="mb-3 flex items-center gap-3 px-2 py-2">
        {settings.logoUrl
          ? <img src={settings.logoUrl} alt="" className="size-10 rounded-xl object-cover ring-1 ring-white/15" />
          : <div className="bg-accent glow flex size-10 items-center justify-center rounded-xl text-onaccent"><ChefHat className="size-5" /></div>}
        <div className="min-w-0">
          <div className="truncate font-display font-bold text-white">{settings.name}</div>
          <div className="truncate text-xs text-zinc-400">{user.name} · {user.role}</div>
        </div>
      </div>
      {allowed.map(n => (
        <NavLink key={n.to} to={n.to} end
          className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
            isActive ? 'bg-gradient-to-r from-violet-500/25 to-fuchsia-500/10 text-white ring-1 ring-violet-400/30 shadow-[0_0_20px_-6px_rgb(168_85_247/0.6)]' : 'text-zinc-400 hover:bg-white/5 hover:text-white')}>
          {n.icon}{n.label}
        </NavLink>
      ))}
      <div className="mt-auto space-y-1 border-t border-white/10 pt-3">
        <button onClick={toggleSound} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/[0.06]">
          {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />} Order sound {sound ? 'on' : 'off'}
        </button>
        <button onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/[0.06]">
          <LogOut className="size-5" /> Sign out
        </button>
      </div>
    </nav>
  )

  return (
    <Ctx.Provider value={{ user, settings, reloadSettings, logout, can }}>
      <Live.Provider value={{ on, connected }}>
        <div className="aurora min-h-dvh lg:pl-64">
          <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-white/[0.06] bg-panel/80 backdrop-blur-xl lg:block">{sidebar}</aside>

          {menuOpen && (
            <div className="fixed inset-0 z-50 lg:hidden">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
              <aside className="absolute inset-y-0 left-0 w-72 border-r border-white/10 bg-panel shadow-2xl animate-pop">
                <button className="absolute right-3 top-4 p-1.5 text-zinc-400" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
                {sidebar}
              </aside>
            </div>
          )}

          <header className="no-print sticky top-0 z-30 flex items-center gap-3 border-b border-white/[0.06] bg-ink/70 px-4 py-3 backdrop-blur-xl lg:px-8">
            <button className="-ml-1 rounded-lg p-1.5 text-zinc-300 hover:bg-white/[0.06] lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu"><MenuIcon className="size-6" /></button>
            <div className="font-display font-semibold text-white lg:hidden">{current?.label}</div>
            <div className="ml-auto flex items-center gap-2">
              <KitchenSwitch isOwner={user.role === 'Owner'} settings={settings} onChanged={setSettings} />
              <ThemeToggle className="size-9" />
              <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', connected ? 'bg-emerald-400/10 text-emerald-300' : 'bg-rose-500/10 text-rose-300')}>
                {connected ? <span className="size-2 rounded-full bg-emerald-400 pulse-ring" /> : <WifiOff className="size-3.5" />}{connected ? 'Live' : 'Reconnecting…'}
              </span>
            </div>
          </header>

          {sound && !audioOk && (
            <div className="no-print px-4 pt-4 lg:px-8">
              <button onClick={() => { unlockAudio(); beep(); setTimeout(() => setAudioOk(audioReady()), 150) }}
                className="flex w-full items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-left text-sm font-semibold text-amber-200">
                <VolumeX className="size-4 shrink-0" />
                <span className="flex-1">Sound is blocked by the browser until you click the page once. Tap here to turn on order & waiter sounds.</span>
                <span className="rounded-lg bg-amber-400/20 px-2 py-1">Turn on</span>
              </button>
            </div>
          )}

          {alerts.length > 0 && (
            <div className="no-print space-y-2 px-4 pt-4 lg:px-8">
              {alerts.map(a => (
                <div key={a.id} className="flex items-center gap-3 rounded-xl bg-amber-400/15 px-4 py-3 text-sm font-semibold text-amber-200 ring-1 ring-amber-400/30 animate-pop">
                  <Bell className="size-4 shrink-0" /> <span className="flex-1">{a.text}</span>
                  <button onClick={() => setAlerts(x => x.filter(i => i.id !== a.id))} className="rounded-lg px-2 py-1 hover:bg-amber-400/25">Done</button>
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

/** Kitchen open/closed. Only the owner can change it; everyone else sees the status. Takes effect immediately for customers. */
function KitchenSwitch({ isOwner, settings, onChanged }: { isOwner: boolean; settings: SettingsT; onChanged: (s: SettingsT) => void }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState(settings.closedMessage ?? '')
  const [busy, setBusy] = useState(false)
  const isOpen = settings.isOrderingOpen

  async function save(next: boolean) {
    setBusy(true)
    try {
      const s = await api.put<SettingsT>('/api/admin/settings/kitchen', { isOpen: next, closedMessage: next ? null : message })
      onChanged(s)
      setOpen(false)
      toast.success(next ? 'Kitchen is open. Customers can order again.' : 'Kitchen closed. Customers can no longer order.')
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  const pill = (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ring-1',
      isOpen ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30' : 'bg-rose-500/15 text-rose-300 ring-rose-400/40')}>
      <span className={cx('size-2 rounded-full', isOpen ? 'bg-emerald-400' : 'bg-rose-400')} />
      {isOpen ? 'Kitchen open' : 'Kitchen closed'}
    </span>
  )
  if (!isOwner) return <span title="Only the owner can open or close the kitchen">{pill}</span>

  return (
    <>
      <button onClick={() => { setMessage(settings.closedMessage ?? ''); setOpen(true) }} title="Open or close the kitchen">{pill}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={isOpen ? 'Close the kitchen?' : 'Open the kitchen?'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            {isOpen
              ? <Button variant="danger" loading={busy} onClick={() => save(false)}>Close kitchen now</Button>
              : <Button variant="success" loading={busy} onClick={() => save(true)}>Open kitchen now</Button>}
          </div>
        }>
        {isOpen ? (
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">Customers will still see the menu, but they can't place orders until you open again. Orders already placed are not affected.</p>
            <Field label="Message for customers (optional)" hint="Shown on the menu while closed.">
              <Input maxLength={200} value={message} onChange={e => setMessage(e.target.value)} placeholder="e.g. Kitchen closed — we open at 7 PM" />
            </Field>
          </div>
        ) : (
          <p className="text-sm text-zinc-400">Customers can start ordering again right away.{settings.closedMessage ? ` The message “${settings.closedMessage}” will be hidden.` : ''}</p>
        )}
      </Modal>
    </>
  )
}
