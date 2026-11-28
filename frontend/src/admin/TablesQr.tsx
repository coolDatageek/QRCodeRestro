import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, Pencil, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { Table } from '../lib/types'
import { Badge, Button, cx, Empty, errMsg, Field, Input, Modal, PageHeader, Spinner, toast, Toggle } from '../components/ui'
import { useAuth } from './AdminShell'

const qrSrc = (t: Table) => `/api/admin/tables/${t.id}/qr.png?token=${encodeURIComponent(t.qrToken)}`

export default function TablesQr() {
  const { settings } = useAuth()
  const [tables, setTables] = useState<Table[] | null>(null)
  const [editing, setEditing] = useState<Table | 'new' | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)

  const load = useCallback(() => api.get<Table[]>('/api/admin/tables').then(setTables).catch(e => toast.error(errMsg(e))), [])
  useEffect(() => { load() }, [load])

  async function regenerate(t: Table) {
    if (!confirm(`Make a new QR code for Table ${t.number}? The old printed QR will stop working.`)) return
    try { await api.post(`/api/admin/tables/${t.id}/regenerate-qr`); toast.success('New QR code created. Print it again.'); load() } catch (e) { toast.error(errMsg(e)) }
  }
  async function remove(t: Table) {
    if (!confirm(`Remove Table ${t.number}?`)) return
    try { await api.del(`/api/admin/tables/${t.id}`); load() } catch (e) { toast.error(errMsg(e)) }
  }

  if (!tables) return <Spinner />
  const active = tables.filter(t => t.isActive)

  return (
    <div>
      <div className="no-print">
        <PageHeader title="Tables & QR codes" subtitle="Print a QR for every table. Customers scan it to see the menu and order."
          actions={<>
            <Button variant="secondary" onClick={() => setBulkOpen(true)}><Plus className="size-4" /> Add many</Button>
            <Button variant="secondary" onClick={() => setEditing('new')}><Plus className="size-4" /> Add table</Button>
            <Button onClick={() => window.print()} disabled={!active.length}><Printer className="size-4" /> Print all QR codes</Button>
          </>} />
        {tables[0]?.qrUrl.includes('localhost') && (
          <p className="mb-4 rounded-xl bg-amber-400/10 px-4 py-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
            QR codes currently point to <b>localhost</b>, which phones can't open. For testing, open this dashboard using your computer's Wi-Fi address (e.g. http://192.168.x.x:5173). For the live restaurant, set <code>App:PublicBaseUrl</code> to your website before printing.
          </p>
        )}

        {tables.length === 0 ? <Empty title="No tables yet" action={<Button onClick={() => setBulkOpen(true)}>Add tables</Button>} /> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {tables.map(t => (
              <div key={t.id} className={cx('flex flex-col rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10', !t.isActive && 'opacity-60')}>
                <div className="mb-2 flex items-center justify-between">
                  <div className="font-bold">Table {t.number}{t.label && <span className="font-normal text-zinc-400"> · {t.label}</span>}</div>
                  {!t.isActive && <Badge className="bg-white/[0.06] text-zinc-400 ring-white/10">Off</Badge>}
                </div>
                <img src={qrSrc(t)} alt={`QR code for table ${t.number}`} className="aspect-square w-full rounded-lg bg-white/[0.04]" loading="lazy" />
                <div className="mt-2 flex flex-wrap justify-center gap-0.5">
                  <IconBtn href={qrSrc(t)} download={`table-${t.number}.png`} label="Download"><Download className="size-4" /></IconBtn>
                  <IconBtn href={t.qrUrl} label="Open menu"><ExternalLink className="size-4" /></IconBtn>
                  <IconBtn onClick={() => setEditing(t)} label="Edit"><Pencil className="size-4" /></IconBtn>
                  <IconBtn onClick={() => regenerate(t)} label="New QR"><RefreshCw className="size-4" /></IconBtn>
                  <IconBtn onClick={() => remove(t)} label="Remove" danger><Trash2 className="size-4" /></IconBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Print sheet: 2 × 3 table cards per A4 page */}
      <div className="print-area hidden print:block">
        <div className="grid grid-cols-2 gap-6 p-6">
          {active.map(t => (
            <div key={t.id} className="flex break-inside-avoid flex-col items-center rounded-2xl border-2 border-black p-5 text-center text-black">
              <div className="text-xl font-bold">{settings.name}</div>
              <div className="mb-2 text-sm">Scan to see the menu & order</div>
              <img src={qrSrc(t)} alt="" className="w-52" />
              <div className="mt-2 text-3xl font-black">TABLE {t.number}</div>
            </div>
          ))}
        </div>
      </div>

      {editing && <TableEditor table={editing === 'new' ? null : editing} next={(Math.max(0, ...tables.map(t => t.number)) + 1)}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {bulkOpen && <BulkAdd onClose={() => setBulkOpen(false)} onSaved={() => { setBulkOpen(false); load() }} />}
    </div>
  )
}

function IconBtn({ children, label, onClick, href, download, danger }:
  { children: React.ReactNode; label: string; onClick?: () => void; href?: string; download?: string; danger?: boolean }) {
  const cls = cx('rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]', danger && 'hover:!bg-rose-500/10 hover:text-rose-400')
  return href
    ? <a href={href} download={download} target={download ? undefined : '_blank'} rel="noreferrer" className={cls} title={label} aria-label={label}>{children}</a>
    : <button onClick={onClick} className={cls} title={label} aria-label={label}>{children}</button>
}

function TableEditor({ table, next, onClose, onSaved }: { table: Table | null; next: number; onClose: () => void; onSaved: () => void }) {
  const [number, setNumber] = useState(table?.number ?? next)
  const [label, setLabel] = useState(table?.label ?? '')
  const [capacity, setCapacity] = useState(table?.capacity ?? 4)
  const [isActive, setActive] = useState(table?.isActive ?? true)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { number, label: label || null, capacity, isActive }
      if (table) await api.put(`/api/admin/tables/${table.id}`, body)
      else await api.post('/api/admin/tables', body)
      onSaved()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={table ? `Edit table ${table.number}` : 'Add table'}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="table-form" loading={busy}>Save</Button></div>}>
      <form id="table-form" onSubmit={save} className="grid grid-cols-2 gap-4">
        <Field label="Table number"><Input type="number" min={1} required value={number} onChange={e => setNumber(Number(e.target.value))} /></Field>
        <Field label="Seats"><Input type="number" min={1} max={50} value={capacity} onChange={e => setCapacity(Number(e.target.value))} /></Field>
        <div className="col-span-2"><Field label="Label (optional)"><Input placeholder="e.g. Terrace, Family room" maxLength={60} value={label} onChange={e => setLabel(e.target.value)} /></Field></div>
        <label className="col-span-2 flex items-center justify-between text-sm font-medium">QR code active <Toggle checked={isActive} onChange={setActive} label="Active" /></label>
      </form>
    </Modal>
  )
}

function BulkAdd({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [count, setCount] = useState(5)
  const [capacity, setCapacity] = useState(4)
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api.post('/api/admin/tables/bulk', { count, capacity }); toast.success(`${count} tables added`); onSaved() }
    catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Add many tables"
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="bulk-form" loading={busy}>Add {count} tables</Button></div>}>
      <form id="bulk-form" onSubmit={save} className="grid grid-cols-2 gap-4">
        <Field label="How many"><Input type="number" min={1} max={200} value={count} onChange={e => setCount(Number(e.target.value))} /></Field>
        <Field label="Seats each"><Input type="number" min={1} max={50} value={capacity} onChange={e => setCapacity(Number(e.target.value))} /></Field>
        <p className="col-span-2 text-sm text-zinc-400">Numbers continue after your highest table number.</p>
      </form>
    </Modal>
  )
}
