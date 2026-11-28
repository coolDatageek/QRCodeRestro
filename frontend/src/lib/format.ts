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
  Pending: { label: 'New', cls: 'bg-amber-400/15 text-amber-300 ring-amber-400/30', customer: 'Order received' },
  Accepted: { label: 'Accepted', cls: 'bg-sky-400/15 text-sky-300 ring-sky-400/30', customer: 'Accepted by kitchen' },
  Preparing: { label: 'Preparing', cls: 'bg-violet-400/15 text-violet-300 ring-violet-400/30', customer: 'Being prepared' },
  Ready: { label: 'Ready', cls: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/30', customer: 'Ready — coming to you' },
  Served: { label: 'Served', cls: 'bg-white/10 text-zinc-300 ring-white/15', customer: 'Served' },
  Cancelled: { label: 'Cancelled', cls: 'bg-rose-400/15 text-rose-300 ring-rose-400/30', customer: 'Cancelled' },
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

/** Friendly three-note chime for the customer's "order ready" alert. */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    ;[659, 784, 1047].forEach((freq, i) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      const at = ctx.currentTime + i * 0.16
      o.type = 'triangle'
      o.frequency.value = freq
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.3, at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5)
      o.connect(g).connect(ctx.destination)
      o.start(at)
      o.stop(at + 0.55)
    })
    setTimeout(() => ctx.close(), 1200)
  } catch { /* audio blocked until the user has interacted */ }
}

/** "Rupees Six Hundred Fifty One and Paise Ten Only" (Indian numbering: thousand, lakh, crore). */
export function amountInWords(amount: number) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
    'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`)
  const three = (n: number) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + two(n % 100) : ''}` : two(n))
  const words = (n: number): string => {
    if (n === 0) return 'Zero'
    const parts: string[] = []
    const crore = Math.floor(n / 1e7); n %= 1e7
    const lakh = Math.floor(n / 1e5); n %= 1e5
    const thousand = Math.floor(n / 1e3); n %= 1e3
    if (crore) parts.push(`${words(crore)} Crore`)
    if (lakh) parts.push(`${two(lakh)} Lakh`)
    if (thousand) parts.push(`${two(thousand)} Thousand`)
    if (n) parts.push(three(n))
    return parts.join(' ')
  }
  const rupees = Math.floor(amount + 1e-9)
  const paise = Math.round((amount - rupees) * 100)
  return `Rupees ${words(rupees)}${paise ? ` and Paise ${two(paise)}` : ''} Only`
}
