import { useCallback, useEffect, useMemo, useState } from 'react'
import { ImagePlus, Pencil, Plus, Search, Sparkles, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { api } from '../lib/api'
import type { Category, MenuItem } from '../lib/types'
import { money } from '../lib/format'
import { Button, cx, Empty, errMsg, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, toast, Toggle, VegMark } from '../components/ui'
import { useAuth } from './AdminShell'

export default function MenuManager() {
  const { can } = useAuth()
  const canEdit = can('Owner', 'Manager')
  const [cats, setCats] = useState<Category[] | null>(null)
  const [items, setItems] = useState<MenuItem[]>([])
  const [catFilter, setCatFilter] = useState<number | 'all'>('all')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<MenuItem | 'new' | null>(null)
  const [editingCat, setEditingCat] = useState<Category | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const [c, i] = await Promise.all([api.get<Category[]>('/api/admin/categories'), api.get<MenuItem[]>('/api/admin/menu-items')])
      setCats(c)
      setItems(i)
    } catch (e) { toast.error(errMsg(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return items.filter(i => (catFilter === 'all' || i.categoryId === catFilter) && (!s || i.name.toLowerCase().includes(s)))
  }, [items, catFilter, q])

  async function toggleAvailable(i: MenuItem, v: boolean) {
    setItems(list => list.map(x => x.id === i.id ? { ...x, isAvailable: v } : x))
    try { await api.patch(`/api/admin/menu-items/${i.id}/availability`, { isAvailable: v }) }
    catch (e) { toast.error(errMsg(e)); load() }
  }

  async function remove(i: MenuItem) {
    if (!confirm(`Delete "${i.name}" from the menu? Past bills keep it.`)) return
    try { await api.del(`/api/admin/menu-items/${i.id}`); toast.success('Item deleted'); load() } catch (e) { toast.error(errMsg(e)) }
  }

  if (!cats) return <Spinner />

  return (
    <div>
      <PageHeader title="Menu" subtitle={canEdit ? 'Changes show on customers\' phones instantly.' : 'Use the switch to mark dishes as sold out.'}
        actions={canEdit && <>
          <Button variant="secondary" onClick={() => setEditingCat('new')}><Plus className="size-4" /> Category</Button>
          <Button onClick={() => setEditing('new')} disabled={!cats.length}><Plus className="size-4" /> Add dish</Button>
        </>} />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
          <Input className="!pl-9" placeholder="Search dishes" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <Chip active={catFilter === 'all'} onClick={() => setCatFilter('all')}>All ({items.length})</Chip>
          {cats.map(c => (
            <div key={c.id} className="flex shrink-0 items-center">
              <Chip active={catFilter === c.id} onClick={() => setCatFilter(c.id)} muted={!c.isActive}>
                {c.name} ({c.itemCount}){!c.isActive && ' · hidden'}
              </Chip>
              {canEdit && catFilter === c.id && (
                <button className="ml-1 rounded-full p-1.5 text-zinc-400 hover:bg-white/10" onClick={() => setEditingCat(c)} aria-label={`Edit ${c.name}`}><Pencil className="size-3.5" /></button>
              )}
            </div>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty icon={<UtensilsCrossed className="size-8" />} title={items.length ? 'No dishes match' : 'Your menu is empty'}
          text={cats.length ? undefined : 'Start by adding a category such as "Starters".'}
          action={canEdit && (cats.length ? <Button onClick={() => setEditing('new')}>Add dish</Button> : <Button onClick={() => setEditingCat('new')}>Add category</Button>)} />
      ) : (
        <div className="overflow-hidden rounded-2xl bg-white/[0.04] ring-1 ring-white/10">
          <ul className="divide-y divide-white/[0.06]">
            {shown.map(i => (
              <li key={i.id} className={cx('flex items-center gap-3 px-4 py-3', !i.isAvailable && 'bg-white/[0.03]')}>
                {i.imageUrl
                  ? <img src={i.imageUrl} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
                  : <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-500"><UtensilsCrossed className="size-5" /></div>}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <VegMark veg={i.isVeg} />
                    <span className={cx('truncate font-semibold', !i.isAvailable && 'text-zinc-400')}>{i.name}</span>
                    {i.isBestseller && <Sparkles className="size-3.5 shrink-0 text-violet-300" aria-label="Bestseller" />}
                  </div>
                  <div className="truncate text-sm text-zinc-400">
                    {i.categoryName} · {i.variants.length ? i.variants.map(v => `${v.name} ${money(v.price)}`).join(' / ') : money(i.price)}
                  </div>
                </div>
                <label className="flex shrink-0 items-center gap-2 text-xs font-medium text-zinc-400">
                  <span className="hidden sm:inline">{i.isAvailable ? 'Available' : 'Sold out'}</span>
                  <Toggle checked={i.isAvailable} onChange={v => toggleAvailable(i, v)} label={`${i.name} available`} />
                </label>
                {canEdit && (
                  <div className="flex shrink-0">
                    <button className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]" onClick={() => setEditing(i)} aria-label={`Edit ${i.name}`}><Pencil className="size-4" /></button>
                    <button className="rounded-lg p-2 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400" onClick={() => remove(i)} aria-label={`Delete ${i.name}`}><Trash2 className="size-4" /></button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {editing && <ItemEditor item={editing === 'new' ? null : editing} cats={cats} defaultCat={catFilter === 'all' ? cats[0]?.id : catFilter}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {editingCat && <CategoryEditor cat={editingCat === 'new' ? null : editingCat} nextSort={(cats.at(-1)?.sortOrder ?? 0) + 1}
        onClose={() => setEditingCat(null)} onSaved={() => { setEditingCat(null); load() }} />}
    </div>
  )
}

function Chip({ active, muted, onClick, children }: { active: boolean; muted?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx('shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1',
      active ? 'bg-accent text-white ring-transparent' : 'bg-white/[0.04] text-zinc-300 ring-white/10', muted && !active && 'text-zinc-500')}>
      {children}
    </button>
  )
}

type VariantRow = { name: string; price: string }

function ItemEditor({ item, cats, defaultCat, onClose, onSaved }:
  { item: MenuItem | null; cats: Category[]; defaultCat?: number; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: item?.name ?? '', description: item?.description ?? '', price: item ? String(item.price) : '',
    categoryId: item?.categoryId ?? defaultCat ?? cats[0]?.id, imageUrl: item?.imageUrl ?? '',
    isVeg: item?.isVeg ?? true, isAvailable: item?.isAvailable ?? true, isBestseller: item?.isBestseller ?? false,
    sortOrder: item?.sortOrder ?? 0,
  })
  const [variants, setVariants] = useState<VariantRow[]>(item?.variants.map(v => ({ name: v.name, price: String(v.price) })) ?? [])
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }))

  async function upload(file?: File) {
    if (!file) return
    setUploading(true)
    try { set('imageUrl', (await api.upload(file)).url) } catch (e) { toast.error(errMsg(e)) } finally { setUploading(false) }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const vs = variants.filter(v => v.name.trim())
    if (!vs.length && !(Number(f.price) >= 0 && f.price !== '')) { toast.error('Enter a price.'); return }
    if (vs.some(v => v.price === '' || isNaN(Number(v.price)))) { toast.error('Every option needs a price.'); return }
    setBusy(true)
    const body = { ...f, price: Number(f.price) || 0, categoryId: Number(f.categoryId), variants: vs.map(v => ({ name: v.name.trim(), price: Number(v.price) })) }
    try {
      if (item) await api.put(`/api/admin/menu-items/${item.id}`, body)
      else await api.post('/api/admin/menu-items', body)
      toast.success(item ? 'Dish updated' : 'Dish added')
      onSaved()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={item ? 'Edit dish' : 'Add dish'}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="item-form" loading={busy}>Save</Button></div>}>
      <form id="item-form" onSubmit={save} className="space-y-4">
        <div className="flex gap-4">
          <label className="relative flex size-24 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-white/[0.06] text-zinc-500 ring-1 ring-white/10 hover:bg-white/10">
            {f.imageUrl ? <img src={f.imageUrl} alt="" className="size-full object-cover" /> : uploading ? '…' : <ImagePlus className="size-7" />}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => upload(e.target.files?.[0])} />
            {f.imageUrl && <button type="button" onClick={e => { e.preventDefault(); set('imageUrl', '') }} className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-zinc-300" aria-label="Remove photo"><X className="size-3.5" /></button>}
          </label>
          <div className="flex-1 space-y-3">
            <Field label="Dish name"><Input required maxLength={120} value={f.name} onChange={e => set('name', e.target.value)} /></Field>
            <Field label="Category">
              <Select value={f.categoryId} onChange={e => set('categoryId', Number(e.target.value))}>
                {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>
        </div>
        <Field label="Description"><Textarea rows={2} maxLength={500} value={f.description} onChange={e => set('description', e.target.value)} /></Field>

        {variants.length === 0 && (
          <Field label="Price (₹)"><Input inputMode="decimal" required value={f.price} onChange={e => set('price', e.target.value.replace(/[^\d.]/g, ''))} /></Field>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-sm font-medium text-zinc-300">Options (Half / Full, sizes…)</span>
            <button type="button" className="text-sm font-semibold text-violet-300" onClick={() => setVariants(v => [...v, { name: '', price: '' }])}>+ Add option</button>
          </div>
          {variants.length === 0 && <p className="text-xs text-zinc-400">No options: one fixed price.</p>}
          <div className="space-y-2">
            {variants.map((v, idx) => (
              <div key={idx} className="flex gap-2">
                <Input placeholder="e.g. Half" value={v.name} maxLength={60} onChange={e => setVariants(list => list.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} />
                <Input placeholder="Price" inputMode="decimal" className="!w-28" value={v.price} onChange={e => setVariants(list => list.map((x, i) => i === idx ? { ...x, price: e.target.value.replace(/[^\d.]/g, '') } : x))} />
                <button type="button" className="rounded-lg px-2 text-zinc-500 hover:text-rose-400" onClick={() => setVariants(list => list.filter((_, i) => i !== idx))} aria-label="Remove option"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-xl bg-white/[0.03] p-3 text-sm">
          <Check label="Vegetarian" v={f.isVeg} on={v => set('isVeg', v)} />
          <Check label="Available" v={f.isAvailable} on={v => set('isAvailable', v)} />
          <Check label="Bestseller tag" v={f.isBestseller} on={v => set('isBestseller', v)} />
          <label className="flex items-center justify-between gap-2">Position
            <Input type="number" className="!w-20 !py-1.5" value={f.sortOrder} onChange={e => set('sortOrder', Number(e.target.value) || 0)} />
          </label>
        </div>
      </form>
    </Modal>
  )
}

const Check = ({ label, v, on }: { label: string; v: boolean; on: (v: boolean) => void }) =>
  <label className="flex items-center justify-between gap-2">{label}<Toggle checked={v} onChange={on} label={label} /></label>

function CategoryEditor({ cat, nextSort, onClose, onSaved }: { cat: Category | null; nextSort: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(cat?.name ?? '')
  const [sortOrder, setSort] = useState(cat?.sortOrder ?? nextSort)
  const [isActive, setActive] = useState(cat?.isActive ?? true)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { name, sortOrder, isActive }
      if (cat) await api.put(`/api/admin/categories/${cat.id}`, body)
      else await api.post('/api/admin/categories', body)
      onSaved()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!cat || !confirm(`Delete category "${cat.name}"?`)) return
    try { await api.del(`/api/admin/categories/${cat.id}`); onSaved() } catch (e) { toast.error(errMsg(e)) }
  }

  return (
    <Modal open onClose={onClose} title={cat ? 'Edit category' : 'New category'}
      footer={<div className="flex gap-2">
        {cat && <Button variant="ghost" className="!text-rose-400" onClick={remove}><Trash2 className="size-4" /> Delete</Button>}
        <Button variant="secondary" className="ml-auto" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="cat-form" loading={busy}>Save</Button>
      </div>}>
      <form id="cat-form" onSubmit={save} className="space-y-4">
        <Field label="Name"><Input required autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Starters" /></Field>
        <Field label="Position" hint="Lower numbers show first on the menu."><Input type="number" value={sortOrder} onChange={e => setSort(Number(e.target.value) || 0)} /></Field>
        <label className="flex items-center justify-between text-sm font-medium">Show on menu <Toggle checked={isActive} onChange={setActive} label="Show on menu" /></label>
      </form>
    </Modal>
  )
}
