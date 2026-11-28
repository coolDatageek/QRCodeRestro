import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Gift, ImagePlus, Pencil, Plus, Tag, Trash2, X } from 'lucide-react'
import { api } from '../lib/api'
import type { MenuItem, Offer, OfferKind, OfferState } from '../lib/types'
import { money } from '../lib/format'
import { Button, cx, Empty, errMsg, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, toast, Toggle } from '../components/ui'
import { useAuth } from './AdminShell'

const stateMeta: Record<OfferState, { label: string }> = {
  Live: { label: 'Live' }, Upcoming: { label: 'Upcoming' }, Ended: { label: 'Ended' }, Hidden: { label: 'Hidden' },
}

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null

export default function OffersManager() {
  const { can } = useAuth()
  const canEdit = can('Owner', 'Manager')
  const [offers, setOffers] = useState<Offer[] | null>(null)
  const [dishes, setDishes] = useState<MenuItem[]>([])
  const [editing, setEditing] = useState<Offer | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const [o, d] = await Promise.all([api.get<Offer[]>('/api/admin/offers'), api.get<MenuItem[]>('/api/admin/menu-items')])
      setOffers(o)
      setDishes(d)
    } catch (e) { toast.error(errMsg(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  async function toggleActive(o: Offer, isActive: boolean) {
    try {
      await api.put(`/api/admin/offers/${o.id}`, { ...o, isActive, items: o.items.map(i => ({ menuItemId: i.menuItemId, variantId: i.variantId, quantity: i.quantity })) })
      load()
    } catch (e) { toast.error(errMsg(e)) }
  }
  async function remove(o: Offer) {
    if (!confirm(`Delete "${o.title}"? Past orders keep it.`)) return
    try { await api.del(`/api/admin/offers/${o.id}`); toast.success('Deleted'); load() } catch (e) { toast.error(errMsg(e)) }
  }

  if (!offers) return <Spinner />
  const groups: { title: string; list: Offer[] }[] = [
    { title: 'Live now', list: offers.filter(o => o.state === 'Live') },
    { title: 'Upcoming', list: offers.filter(o => o.state === 'Upcoming') },
    { title: 'Hidden & ended', list: offers.filter(o => o.state === 'Hidden' || o.state === 'Ended') },
  ]

  return (
    <div>
      <PageHeader title="Combos & deals" subtitle="Shown at the top of the customer menu. Combos can be ordered; deals are announcements. Set a future start date to show it as “coming soon”."
        actions={canEdit && <Button onClick={() => setEditing('new')}><Plus className="size-4" /> New combo or deal</Button>} />

      {offers.length === 0 ? (
        <Empty icon={<Gift className="size-8" />} title="No combos or deals yet" text="Create a combo (e.g. Butter Chicken + 2 Naan + Lassi at a special price) or announce an upcoming deal."
          action={canEdit && <Button onClick={() => setEditing('new')}>Create one</Button>} />
      ) : groups.filter(g => g.list.length).map(g => (
        <section key={g.title} className="mb-7">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">{g.title} <span className="text-zinc-500">({g.list.length})</span></h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {g.list.map(o => {
              const save = o.price && o.originalPrice > o.price ? o.originalPrice - o.price : 0
              return (
                <article key={o.id} className={cx('glass flex flex-col overflow-hidden rounded-3xl', (o.state === 'Hidden' || o.state === 'Ended') && 'opacity-60')}>
                  <div className="relative h-36">
                    {o.imageUrl ? <img src={o.imageUrl} alt="" className="size-full object-cover" /> : <div className="bg-accent size-full opacity-60" />}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                    <div className="absolute left-3 top-3 flex gap-1.5">
                      <span className="bg-accent rounded-full px-2.5 py-1 text-[11px] font-bold uppercase text-onaccent">{o.kind}</span>
                      {o.badge && <span className="rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold text-onaccent">{o.badge}</span>}
                    </div>
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-bold text-onaccent backdrop-blur">
                      <span className={cx('size-2 rounded-full', o.state === 'Live' ? 'bg-emerald-400' : o.state === 'Upcoming' ? 'bg-amber-400' : 'bg-zinc-400')} />{stateMeta[o.state].label}
                    </span>
                    <h3 className="absolute inset-x-3 bottom-2.5 text-lg font-bold text-onaccent drop-shadow">{o.title}</h3>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-4 text-sm">
                    {o.kind === 'Combo'
                      ? <p className="text-zinc-400">{o.items.map(i => `${i.quantity}× ${i.name}${i.variantName ? ` (${i.variantName})` : ''}`).join(' · ')}</p>
                      : <p className="text-zinc-400">{o.description}</p>}
                    {(o.startsAt || o.endsAt) && (
                      <p className="flex items-center gap-1.5 text-xs text-zinc-500"><CalendarClock className="size-3.5" />
                        {o.startsAt ? `From ${fmtDate(o.startsAt)}` : 'Now'}{o.endsAt ? ` · till ${fmtDate(o.endsAt)}` : ''}</p>
                    )}
                    {o.kind === 'Combo' && o.state === 'Live' && !o.isOrderable && <p className="text-xs font-semibold text-amber-300">A dish in this combo is sold out, so customers can't order it right now.</p>}
                    <div className="mt-auto flex items-center justify-between pt-2">
                      {o.kind === 'Combo' && o.price ? (
                        <div>
                          <span className="text-lg font-bold text-white">{money(o.price)}</span>
                          {save > 0 && <span className="ml-2 text-zinc-500 line-through">{money(o.originalPrice)}</span>}
                          {save > 0 && <div className="flex items-center gap-1 text-xs font-semibold text-emerald-300"><Tag className="size-3" /> Customers save {money(save)}</div>}
                        </div>
                      ) : <span />}
                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <Toggle checked={o.isActive} onChange={v => toggleActive(o, v)} label={`${o.title} visible`} />
                          <button className="rounded-lg p-2 text-zinc-400 hover:bg-white/5 hover:text-white" onClick={() => setEditing(o)} aria-label={`Edit ${o.title}`}><Pencil className="size-4" /></button>
                          <button className="rounded-lg p-2 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400" onClick={() => remove(o)} aria-label={`Delete ${o.title}`}><Trash2 className="size-4" /></button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ))}

      {editing && <OfferEditor offer={editing === 'new' ? null : editing} dishes={dishes} nextSort={offers.length + 1}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

/** "2026-12-05T12:00" in local time for <input type="datetime-local"> */
const toLocalInput = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

type Row = { menuItemId: number; variantId: number | null; quantity: number }

function OfferEditor({ offer, dishes, nextSort, onClose, onSaved }: { offer: Offer | null; dishes: MenuItem[]; nextSort: number; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<OfferKind>(offer?.kind ?? 'Combo')
  const [f, setF] = useState({
    title: offer?.title ?? '', description: offer?.description ?? '', imageUrl: offer?.imageUrl ?? '', badge: offer?.badge ?? '',
    price: offer?.price != null ? String(offer.price) : '', startsAt: toLocalInput(offer?.startsAt), endsAt: toLocalInput(offer?.endsAt),
    isActive: offer?.isActive ?? true, sortOrder: offer?.sortOrder ?? nextSort,
  })
  const [rows, setRows] = useState<Row[]>(offer?.items.map(i => ({ menuItemId: i.menuItemId, variantId: i.variantId ?? null, quantity: i.quantity })) ?? [])
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }))
  const byId = useMemo(() => new Map(dishes.map(d => [d.id, d])), [dishes])

  const original = rows.reduce((sum, r) => {
    const d = byId.get(r.menuItemId)
    const price = d?.variants.find(v => v.id === r.variantId)?.price ?? d?.price ?? 0
    return sum + price * r.quantity
  }, 0)
  const price = Number(f.price) || 0

  function addRow(id: number) {
    const d = byId.get(id)
    if (!d) return
    setRows(r => [...r, { menuItemId: id, variantId: d.variants[0]?.id ?? null, quantity: 1 }])
  }

  async function upload(file?: File) {
    if (!file) return
    try { set('imageUrl', (await api.upload(file)).url) } catch (e) { toast.error(errMsg(e)) }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const body = {
      kind, title: f.title, description: f.description || null, imageUrl: f.imageUrl || null, badge: f.badge || null,
      price: f.price === '' ? null : Number(f.price),
      startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : null,
      endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : null,
      isActive: f.isActive, sortOrder: f.sortOrder,
      items: kind === 'Combo' ? rows : [],
    }
    try {
      if (offer) await api.put(`/api/admin/offers/${offer.id}`, body)
      else await api.post('/api/admin/offers', body)
      toast.success(offer ? 'Saved' : 'Created')
      onSaved()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} wide title={offer ? `Edit ${offer.kind.toLowerCase()}` : 'New combo or deal'}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="offer-form" loading={busy}>Save</Button></div>}>
      <form id="offer-form" onSubmit={save} className="space-y-5">
        <div className="glass inline-flex gap-1 rounded-2xl p-1">
          {(['Combo', 'Deal'] as const).map(k => (
            <button type="button" key={k} onClick={() => setKind(k)}
              className={cx('rounded-xl px-4 py-2 text-sm font-semibold', kind === k ? 'bg-accent text-onaccent glow' : 'text-zinc-400')}>
              {k === 'Combo' ? 'Combo (orderable bundle)' : 'Deal (announcement)'}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <label className="relative flex h-32 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-white/15 bg-white/[0.03] text-zinc-400">
            {f.imageUrl ? <img src={f.imageUrl} alt="" className="absolute inset-0 size-full object-cover" /> : <span className="flex flex-col items-center gap-1 text-xs"><ImagePlus className="size-6" /> Add photo</span>}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => upload(e.target.files?.[0])} />
          </label>
          <div className="space-y-3">
            <Field label="Title"><Input required maxLength={120} value={f.title} onChange={e => set('title', e.target.value)} placeholder={kind === 'Combo' ? 'e.g. Butter Chicken Feast' : 'e.g. Weekend Dessert Fest'} /></Field>
            <Field label="Badge (optional)" hint="Short label on the card, e.g. “Best value”, “20% OFF”"><Input maxLength={40} value={f.badge} onChange={e => set('badge', e.target.value)} /></Field>
          </div>
        </div>
        <Field label="Description"><Textarea rows={2} maxLength={500} value={f.description} onChange={e => set('description', e.target.value)} /></Field>

        {kind === 'Combo' && (
          <div className="space-y-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.06]">
            <div className="text-sm font-semibold text-zinc-200">Dishes in this combo</div>
            {rows.length === 0 && <p className="text-sm text-zinc-500">Add the dishes customers get.</p>}
            {rows.map((r, idx) => {
              const d = byId.get(r.menuItemId)
              return (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{d?.name ?? 'Removed dish'}</span>
                  {d && d.variants.length > 0 && (
                    <Select className="!w-32 !py-1.5" value={r.variantId ?? ''} onChange={e => setRows(list => list.map((x, i) => i === idx ? { ...x, variantId: Number(e.target.value) } : x))}>
                      {d.variants.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </Select>
                  )}
                  <Input type="number" min={1} max={20} className="!w-20 !py-1.5" value={r.quantity} onChange={e => setRows(list => list.map((x, i) => i === idx ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x))} aria-label="Quantity" />
                  <button type="button" className="rounded-lg p-2 text-zinc-500 hover:text-rose-400" onClick={() => setRows(list => list.filter((_, i) => i !== idx))} aria-label="Remove"><X className="size-4" /></button>
                </div>
              )
            })}
            <Select value="" onChange={e => e.target.value && addRow(Number(e.target.value))}>
              <option value="">+ Add a dish…</option>
              {dishes.map(d => <option key={d.id} value={d.id}>{d.categoryName} · {d.name}</option>)}
            </Select>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Combo price (₹)"><Input inputMode="decimal" required value={f.price} onChange={e => set('price', e.target.value.replace(/[^\d.]/g, ''))} /></Field>
              <div className="flex flex-col justify-end text-sm">
                <span className="text-zinc-400">Separately: <b className="text-zinc-100">{money(original)}</b></span>
                {price > 0 && original > price && <span className="font-semibold text-emerald-300">Customer saves {money(original - price)} ({Math.round((1 - price / original) * 100)}%)</span>}
                {price > 0 && original > 0 && price >= original && <span className="font-semibold text-amber-300">Combo price is not lower than buying separately.</span>}
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts (optional)" hint="Leave empty to start now. A future date shows it as “coming soon”."><Input type="datetime-local" value={f.startsAt} onChange={e => set('startsAt', e.target.value)} /></Field>
          <Field label="Ends (optional)" hint="It disappears from the menu after this."><Input type="datetime-local" value={f.endsAt} onChange={e => set('endsAt', e.target.value)} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <label className="flex items-center gap-3 font-medium">Visible to customers <Toggle checked={f.isActive} onChange={v => set('isActive', v)} label="Visible" /></label>
          <label className="flex items-center gap-2 font-medium">Position <Input type="number" className="!w-20 !py-1.5" value={f.sortOrder} onChange={e => set('sortOrder', Number(e.target.value) || 0)} /></label>
        </div>
      </form>
    </Modal>
  )
}
