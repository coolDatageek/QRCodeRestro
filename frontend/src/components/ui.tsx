import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-onaccent glow hover:brightness-110',
  secondary: 'glass text-zinc-100 hover:bg-white/10',
  ghost: 'text-zinc-300 hover:bg-white/5 hover:text-white',
  danger: 'bg-gradient-to-r from-rose-600 to-red-600 text-onaccent hover:brightness-110',
  success: 'bg-gradient-to-r from-emerald-500 to-teal-500 text-onaccent glow-green hover:brightness-110',
}

export function Button({ variant = 'primary', loading, className, children, size = 'md', ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.98] disabled:opacity-40 disabled:pointer-events-none',
        size === 'sm' && 'px-3 py-1.5 text-sm', size === 'md' && 'px-4 py-2.5 text-sm', size === 'lg' && 'px-5 py-3.5 text-base',
        variants[variant], className)}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-zinc-300">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-rose-400">{error}</span>}
    </label>
  )
}

const inputCls = 'w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-[15px] text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-violet-400/60 focus:bg-white/[0.06] focus:ring-4 focus:ring-violet-500/15 disabled:opacity-60'
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx(inputCls, p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, 'pr-8', p.className)} />

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-40',
        checked ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-[0_0_14px_-2px_rgb(16_185_129/0.6)]' : 'bg-white/15')}>
      <span className={cx('inline-block size-5 rounded-full bg-onaccent shadow transition', checked ? 'translate-x-5.5' : 'translate-x-0.5')} />
    </button>
  )
}

export function Badge({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', className)}>{children}</span>
}

export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span title={veg ? 'Veg' : 'Non-veg'} aria-label={veg ? 'Veg' : 'Non-veg'}
      className={cx('inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border-[1.5px] bg-ink/70',
        veg ? 'border-emerald-400' : 'border-rose-400')}>
      <span className={cx('size-2 rounded-full', veg ? 'bg-emerald-400' : 'bg-rose-400')} />
    </span>
  )
}

/** Bottom sheet on phones, centered dialog on larger screens. */
export function Modal({ open, onClose, title, children, footer, wide }:
  { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  // Rendered at the end of <body> so blurred/sticky parents (like the header) can't clip or shift it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={cx('relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-white/10 bg-panel shadow-2xl shadow-black/60 animate-slideup sm:rounded-3xl sm:animate-pop',
        wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        {title !== undefined && (
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
            <div className="text-lg font-bold text-white">{title}</div>
            <button onClick={onClose} className="rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white" aria-label="Close"><X className="size-5" /></button>
          </div>
        )}
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-white/[0.06] px-5 py-4 pb-safe">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Spinner({ className }: { className?: string }) {
  return <div className={cx('flex items-center justify-center py-16 text-violet-300', className)}><Loader2 className="size-7 animate-spin" /></div>
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center">
      {icon && <div className="mb-3 rounded-2xl bg-white/5 p-3 text-zinc-400">{icon}</div>}
      <div className="font-semibold text-zinc-100">{title}</div>
      {text && <div className="mt-1 max-w-sm text-sm text-zinc-400">{text}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('glass rounded-3xl p-4 sm:p-5', className)}>{children}</div>
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/* ---------------- Toasts ---------------- */
type Toast = { id: number; text: string; tone: 'info' | 'error' | 'success' }
let pushToast: (t: Omit<Toast, 'id'>) => void = () => {}
export const toast = {
  info: (text: string) => pushToast({ text, tone: 'info' }),
  error: (text: string) => pushToast({ text, tone: 'error' }),
  success: (text: string) => pushToast({ text, tone: 'success' }),
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([])
  useEffect(() => {
    let id = 0
    pushToast = t => {
      const item = { ...t, id: ++id }
      setItems(x => [...x.slice(-3), item])
      setTimeout(() => setItems(x => x.filter(i => i.id !== item.id)), t.tone === 'error' ? 5000 : 3500)
    }
  }, [])
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4">
      {items.map(t => (
        <div key={t.id} role="status" className="glass-strong pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-white shadow-2xl shadow-black/50 animate-pop">
          {t.tone === 'error' ? <XCircle className="size-5 shrink-0 text-rose-400" /> : t.tone === 'success' ? <CheckCircle2 className="size-5 shrink-0 text-emerald-400" /> : <Info className="size-5 shrink-0 text-violet-300" />}
          {t.text}
        </div>
      ))}
    </div>
  )
}

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong'
}
