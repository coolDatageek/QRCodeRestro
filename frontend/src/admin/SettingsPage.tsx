import { useEffect, useState } from 'react'
import { ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { Settings, Staff, StaffRole } from '../lib/types'
import { Badge, Button, Card, errMsg, Field, Input, Modal, PageHeader, Select, Textarea, toast, Toggle } from '../components/ui'
import { useAuth } from './AdminShell'

export default function SettingsPage() {
  const { can } = useAuth()
  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Settings" />
      <RestaurantSettings readOnly={!can('Owner', 'Manager')} />
      {can('Owner') && <StaffSection />}
      <PasswordSection />
    </div>
  )
}

function RestaurantSettings({ readOnly }: { readOnly: boolean }) {
  const { settings, reloadSettings } = useAuth()
  const [f, setF] = useState<Settings>(settings)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF(x => ({ ...x, [k]: v }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api.put('/api/admin/settings', { ...f, taxPercent: Number(f.taxPercent) || 0, serviceChargePercent: Number(f.serviceChargePercent) || 0 })
      await reloadSettings()
      toast.success('Settings saved')
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  async function upload(file?: File, field: 'logoUrl' | 'coverImageUrl' = 'logoUrl') {
    if (!file) return
    try { set(field, (await api.upload(file)).url) } catch (e) { toast.error(errMsg(e)) }
  }

  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] p-4">
          <div>
            <div className="font-semibold">Accepting orders</div>
            <div className="text-sm text-zinc-400">Turn off to stop new QR orders (e.g. kitchen closed).</div>
          </div>
          <Toggle checked={f.isOrderingOpen} disabled={readOnly} onChange={v => set('isOrderingOpen', v)} label="Accepting orders" />
        </div>
        <fieldset disabled={readOnly} className="space-y-4">
          <div>
            <span className="mb-1.5 block text-sm font-medium text-zinc-300">Cover photo <span className="font-normal text-zinc-500">(banner at the top of the customer menu)</span></span>
            <label className="group relative flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-white/15 bg-white/[0.03]">
              {f.coverImageUrl
                ? <><img src={f.coverImageUrl} alt="Cover" className="absolute inset-0 size-full object-cover" /><span className="glass-strong relative rounded-xl px-3 py-1.5 text-sm font-semibold opacity-0 transition group-hover:opacity-100">Change photo</span></>
                : <span className="flex items-center gap-2 text-sm text-zinc-400"><ImagePlus className="size-5" /> Upload a wide photo of your food or restaurant</span>}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => upload(e.target.files?.[0], 'coverImageUrl')} />
            </label>
          </div>
          <div className="flex items-center gap-4">
            <label className="flex size-20 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl bg-white/[0.06] text-zinc-500 ring-1 ring-white/10">
              {f.logoUrl ? <img src={f.logoUrl} alt="Logo" className="size-full object-cover" /> : <ImagePlus className="size-6" />}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => upload(e.target.files?.[0])} />
            </label>
            <div className="flex-1"><Field label="Restaurant name"><Input required maxLength={120} value={f.name} onChange={e => set('name', e.target.value)} /></Field></div>
          </div>
          <Field label="Tagline"><Input value={f.tagline ?? ''} onChange={e => set('tagline', e.target.value)} placeholder="Shown under the name on the menu" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone"><Input value={f.phone ?? ''} onChange={e => set('phone', e.target.value)} /></Field>
            <Field label="GSTIN"><Input value={f.gstNumber ?? ''} onChange={e => set('gstNumber', e.target.value)} /></Field>
          </div>
          <Field label="Address"><Textarea rows={2} value={f.address ?? ''} onChange={e => set('address', e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="GST %"><Input inputMode="decimal" value={f.taxPercent} onChange={e => set('taxPercent', e.target.value as unknown as number)} /></Field>
            <Field label="Service charge %"><Input inputMode="decimal" value={f.serviceChargePercent} onChange={e => set('serviceChargePercent', e.target.value as unknown as number)} /></Field>
            <Field label="Currency"><Input maxLength={5} value={f.currencySymbol} onChange={e => set('currencySymbol', e.target.value)} /></Field>
            <Field label="Time zone"><Input value={f.timeZone} onChange={e => set('timeZone', e.target.value)} /></Field>
          </div>
          <Field label="Bill footer"><Input value={f.billFooter ?? ''} onChange={e => set('billFooter', e.target.value)} /></Field>
        </fieldset>
        {!readOnly && <div className="flex justify-end"><Button type="submit" loading={busy}>Save settings</Button></div>}
      </form>
    </Card>
  )
}

const roles: { v: StaffRole; text: string }[] = [
  { v: 'Owner', text: 'Everything, including staff accounts' },
  { v: 'Manager', text: 'Everything except staff accounts' },
  { v: 'Waiter', text: 'Live orders, tables & bills' },
  { v: 'Kitchen', text: 'Live orders and sold-out switch only' },
]

function StaffSection() {
  const { user } = useAuth()
  const [list, setList] = useState<Staff[]>([])
  const [editing, setEditing] = useState<Staff | 'new' | null>(null)
  const load = () => api.get<Staff[]>('/api/admin/staff').then(setList).catch(e => toast.error(errMsg(e)))
  useEffect(() => { load() }, [])

  async function remove(s: Staff) {
    if (!confirm(`Delete ${s.name}'s account?`)) return
    try { await api.del(`/api/admin/staff/${s.id}`); load() } catch (e) { toast.error(errMsg(e)) }
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Staff accounts</h2>
        <Button size="sm" onClick={() => setEditing('new')}><Plus className="size-4" /> Add staff</Button>
      </div>
      <ul className="divide-y divide-white/[0.06]">
        {list.map(s => (
          <li key={s.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">{s.name} {!s.isActive && <Badge className="bg-white/[0.06] text-zinc-400 ring-white/10">Disabled</Badge>}</div>
              <div className="truncate text-sm text-zinc-400">{s.email}</div>
            </div>
            <Badge className="bg-brand-50 text-violet-200 ring-brand-200">{s.role}</Badge>
            <button onClick={() => setEditing(s)} className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]" aria-label={`Edit ${s.name}`}><Pencil className="size-4" /></button>
            {s.id !== user.id && <button onClick={() => remove(s)} className="rounded-lg p-2 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400" aria-label={`Delete ${s.name}`}><Trash2 className="size-4" /></button>}
          </li>
        ))}
      </ul>
      {editing && <StaffEditor staff={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </Card>
  )
}

function StaffEditor({ staff, onClose, onSaved }: { staff: Staff | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: staff?.name ?? '', email: staff?.email ?? '', password: '', role: staff?.role ?? 'Waiter' as StaffRole, isActive: staff?.isActive ?? true })
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { ...f, password: f.password || null }
      if (staff) await api.put(`/api/admin/staff/${staff.id}`, body)
      else await api.post('/api/admin/staff', body)
      onSaved()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={staff ? 'Edit staff' : 'Add staff'}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="staff-form" loading={busy}>Save</Button></div>}>
      <form id="staff-form" onSubmit={save} className="space-y-4">
        <Field label="Name"><Input required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email (used to sign in)"><Input type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={staff ? 'New password (leave empty to keep)' : 'Password'} hint="At least 6 characters">
          <Input type="password" minLength={6} required={!staff} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
        </Field>
        <Field label="Role" hint={roles.find(r => r.v === f.role)?.text}>
          <Select value={f.role} onChange={e => setF({ ...f, role: e.target.value as StaffRole })}>
            {roles.map(r => <option key={r.v} value={r.v}>{r.v}</option>)}
          </Select>
        </Field>
        <label className="flex items-center justify-between text-sm font-medium">Account active <Toggle checked={f.isActive} onChange={v => setF({ ...f, isActive: v })} label="Active" /></label>
      </form>
    </Modal>
  )
}

function PasswordSection() {
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api.post('/api/auth/change-password', { currentPassword: cur, newPassword: next })
      toast.success('Password changed')
      setCur(''); setNext('')
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Change your password</h2>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Current password"><Input type="password" required value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" /></Field>
        <Field label="New password"><Input type="password" required minLength={6} value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" /></Field>
        <Button type="submit" loading={busy}>Update</Button>
      </form>
    </Card>
  )
}
