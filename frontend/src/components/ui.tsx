import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Loader2, X } from 'lucide-react'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
const variants: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 shadow-sm',
  secondary: 'bg-white text-stone-800 ring-1 ring-stone-300 hover:bg-stone-50',
  ghost: 'text-stone-700 hover:bg-stone-100',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
}

export function Button({ variant = 'primary', loading, className, children, size = 'md', ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none',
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
      <span className="mb-1 block text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  )
}

const inputCls = 'w-full rounded-xl border-0 bg-white px-3.5 py-2.5 text-[15px] text-stone-900 ring-1 ring-stone-300 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-600 outline-none'
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx(inputCls, p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, 'pr-8', p.className)} />

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50', checked ? 'bg-emerald-600' : 'bg-stone-300')}>
      <span className={cx('inline-block size-5 rounded-full bg-white shadow transition', checked ? 'translate-x-5.5' : 'translate-x-0.5')} />
    </button>
  )
}

export function Badge({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', className)}>{children}</span>
}

export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span title={veg ? 'Veg' : 'Non-veg'} aria-label={veg ? 'Veg' : 'Non-veg'}
      className={cx('inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white', veg ? 'border-emerald-700' : 'border-red-700')}>
      <span className={cx('size-2 rounded-full', veg ? 'bg-emerald-700' : 'bg-red-700')} />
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
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-stone-900/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cx('relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-white shadow-2xl animate-slideup sm:rounded-2xl sm:animate-pop',
        wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        {title !== undefined && (
          <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-4">
            <div className="text-lg font-bold text-stone-900">{title}</div>
            <button onClick={onClose} className="rounded-full p-1.5 text-stone-500 hover:bg-stone-100" aria-label="Close"><X className="size-5" /></button>
          </div>
        )}
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-stone-100 px-5 py-4 pb-safe">{footer}</div>}
      </div>
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <div className={cx('flex items-center justify-center py-16 text-stone-400', className)}><Loader2 className="size-7 animate-spin" /></div>
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center">
      {icon && <div className="mb-3 text-stone-400">{icon}</div>}
      <div className="font-semibold text-stone-800">{title}</div>
      {text && <div className="mt-1 max-w-sm text-sm text-stone-500">{text}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl bg-white p-4 ring-1 ring-stone-200 sm:p-5', className)}>{children}</div>
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p>}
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
        <div key={t.id} role="status" className={cx('pointer-events-auto max-w-md rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg animate-pop',
          t.tone === 'error' ? 'bg-red-600 text-white' : t.tone === 'success' ? 'bg-emerald-600 text-white' : 'bg-stone-900 text-white')}>
          {t.text}
        </div>
      ))}
    </div>
  )
}

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong'
}
