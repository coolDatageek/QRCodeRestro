import type { OrderStatus } from './types'

let currency = '₹'
export const setCurrency = (c: string) => { currency = c || '₹' }

export function money(v: number, decimals: 0 | 2 = 2) {
  const n = Number(v) || 0
  const opts = decimals === 0 || Number.isInteger(n)
    ? { maximumFractionDigits: 0 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  return currency + n.toLocaleString('en-IN', opts)
}

/** Compact Indian notation for chart axes: ₹1.2L, ₹45K. */
export function moneyShort(v: number) {
  const n = Number(v) || 0
  if (n >= 1e7) return `${currency}${(n / 1e7).toFixed(1)}Cr`
  if (n >= 1e5) return `${currency}${(n / 1e5).toFixed(1)}L`
  if (n >= 1e3) return `${currency}${(n / 1e3).toFixed(0)}K`
  return `${currency}${n.toFixed(0)}`
}

export const num = (v: number) => (Number(v) || 0).toLocaleString('en-IN')

export function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
export const date = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`

export const statusMeta: Record<OrderStatus, { label: string; cls: string; customer: string }> = {
  Pending: { label: 'New', cls: 'bg-amber-100 text-amber-800 ring-amber-200', customer: 'Order received' },
  Accepted: { label: 'Accepted', cls: 'bg-sky-100 text-sky-800 ring-sky-200', customer: 'Accepted by kitchen' },
  Preparing: { label: 'Preparing', cls: 'bg-indigo-100 text-indigo-800 ring-indigo-200', customer: 'Being prepared' },
  Ready: { label: 'Ready', cls: 'bg-emerald-100 text-emerald-800 ring-emerald-200', customer: 'Ready — coming to you' },
  Served: { label: 'Served', cls: 'bg-stone-100 text-stone-700 ring-stone-200', customer: 'Served' },
  Cancelled: { label: 'Cancelled', cls: 'bg-red-100 text-red-700 ring-red-200', customer: 'Cancelled' },
}

export const nextStatus: Partial<Record<OrderStatus, OrderStatus>> = {
  Pending: 'Accepted',
  Accepted: 'Preparing',
  Preparing: 'Ready',
  Ready: 'Served',
}

/** Short beep for new orders, generated so there is no audio file to ship. */
export function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    const play = (freq: number, at: number) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = freq
      o.type = 'sine'
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + at)
      o.stop(ctx.currentTime + at + 0.3)
    }
    play(880, 0)
    play(1175, 0.18)
    setTimeout(() => ctx.close(), 800)
  } catch { /* audio not allowed yet */ }
}
