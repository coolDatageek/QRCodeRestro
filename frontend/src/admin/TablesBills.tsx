import { useCallback, useEffect, useState } from 'react'
import { Printer, Receipt, Users } from 'lucide-react'
import { api } from '../lib/api'
import type { Bill, PaymentMethod, TableStatus } from '../lib/types'
import { dateTime, money, statusMeta, time, timeAgo } from '../lib/format'
import { Badge, Button, cx, Empty, errMsg, Field, Input, Modal, PageHeader, Spinner, toast } from '../components/ui'
import { useAuth, useLiveEvent } from './AdminShell'

export default function TablesBills() {
  const [tables, setTables] = useState<TableStatus[] | null>(null)
  const [openSession, setOpenSession] = useState<number | null>(null)

  const load = useCallback(() => api.get<TableStatus[]>('/api/admin/bills/tables').then(setTables).catch(e => toast.error(errMsg(e))), [])
  useEffect(() => { load() }, [load])
  useLiveEvent('tableChanged', load)
  useLiveEvent('orderCreated', load)
  useLiveEvent('reconnected', load)

  if (!tables) return <Spinner />
  const active = tables.filter(t => t.isActive)
  const busy = active.filter(t => t.sessionId).length

  return (
    <div>
      <PageHeader title="Tables & bills" subtitle={`${busy} of ${active.length} tables occupied · tap a table to see or close its bill`} />
      {active.length === 0 ? <Empty title="No tables yet" text="Add tables from Tables & QR codes." /> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {active.map(t => {
            const state = !t.sessionId ? 'free' : t.sessionStatus === 'BillRequested' ? 'bill' : 'busy'
            return (
              <button key={t.tableId} disabled={!t.sessionId} onClick={() => t.sessionId && setOpenSession(t.sessionId)}
                className={cx('flex aspect-[4/3] flex-col justify-between rounded-2xl p-4 text-left ring-1 transition active:scale-[.98]',
                  state === 'free' && 'bg-white text-stone-500 ring-stone-200',
                  state === 'busy' && 'bg-brand-50 ring-2 ring-brand-500 hover:bg-brand-100',
                  state === 'bill' && 'bg-emerald-50 ring-2 ring-emerald-500 hover:bg-emerald-100 animate-pulse')}>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-2xl font-bold text-stone-900">T{t.number}</div>
                    {t.label && <div className="text-xs text-stone-500">{t.label}</div>}
                  </div>
                  <span className="flex items-center gap-1 text-xs"><Users className="size-3.5" />{t.capacity}</span>
                </div>
                {state === 'free' ? <div className="text-sm">Free</div> : (
                  <div>
                    <div className="text-lg font-bold text-stone-900">{money(t.runningTotal, 0)}</div>
                    <div className="truncate text-xs text-stone-600">
                      {state === 'bill' ? '🧾 Bill requested' : t.activeOrders ? `${t.activeOrders} order${t.activeOrders > 1 ? 's' : ''} in progress` : 'All served'}
                      {t.customerName ? ` · ${t.customerName}` : ''}
                    </div>
                    {t.openedAt && <div className="text-[11px] text-stone-400">since {timeAgo(t.openedAt)}</div>}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      )}
      <BillModal sessionId={openSession} onClose={() => setOpenSession(null)} onClosed={load} />
    </div>
  )
}

const methods: { v: PaymentMethod; label: string }[] = [{ v: 'Cash', label: 'Cash' }, { v: 'Upi', label: 'UPI' }, { v: 'Card', label: 'Card' }]

export function BillModal({ sessionId, onClose, onClosed }: { sessionId: number | null; onClose: () => void; onClosed?: () => void }) {
  const { settings } = useAuth()
  const [bill, setBill] = useState<Bill | null>(null)
  const [discount, setDiscount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (sessionId) api.get<Bill>(`/api/admin/bills/${sessionId}`).then(setBill).catch(e => toast.error(errMsg(e)))
  }, [sessionId])
  useEffect(() => { setBill(null); setDiscount(''); setMethod('Cash'); load() }, [load])
  useLiveEvent('tableChanged', (p: { tableId: number }) => { if (bill && p.tableId === bill.tableId && bill.status !== 'Closed') load() })

  if (!sessionId) return null
  const d = Math.max(0, Number(discount) || 0)
  const payable = bill ? Math.max(0, bill.subtotal + bill.taxAmount + bill.serviceCharge - (bill.status === 'Closed' ? bill.discount : d)) : 0

  async function close() {
    if (!bill) return
    if (!confirm(`Close bill for Table ${bill.tableNumber}: ${money(payable)} paid by ${methods.find(m => m.v === method)?.label}?`)) return
    setBusy(true)
    try {
      const b = await api.post<Bill>(`/api/admin/bills/${bill.sessionId}/close`, { paymentMethod: method, discount: d })
      setBill(b)
      toast.success(`Bill ${b.billNumber} closed`)
      onClosed?.()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }

  const closed = bill?.status === 'Closed'
  return (
    <Modal open onClose={onClose} wide title={bill ? <span className="flex items-center gap-2"><Receipt className="size-5" /> Table {bill.tableNumber} {closed && <Badge className="bg-emerald-100 text-emerald-800 ring-emerald-200">Paid</Badge>}</span> : 'Bill'}
      footer={bill && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" /> Print</Button>
          {!closed && <Button className="ml-auto" variant="success" size="lg" loading={busy} onClick={close}>Mark paid & close · {money(payable)}</Button>}
          {closed && <Button className="ml-auto" onClick={onClose}>Done</Button>}
        </div>
      )}>
      {!bill ? <Spinner /> : (
        <div className="grid gap-5 md:grid-cols-[1fr_280px]">
          <div className="space-y-3">
            <div className="text-sm text-stone-500">
              {bill.customerName ? <><span className="font-semibold text-stone-800">{bill.customerName}</span> · {bill.customerPhone} · </> : null}
              opened {time(bill.openedAt)}
            </div>
            {bill.orders.map(o => (
              <div key={o.id} className={cx('rounded-xl p-3 ring-1 ring-stone-200', o.status === 'Cancelled' && 'opacity-50')}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-semibold">#{o.id} · {time(o.createdAt)}</span>
                  <Badge className={statusMeta[o.status].cls}>{statusMeta[o.status].label}</Badge>
                </div>
                <ul className="space-y-1 text-sm">
                  {o.items.map(i => (
                    <li key={i.id} className="flex justify-between gap-2">
                      <span>{i.quantity} × {i.itemName}{i.variantName ? ` (${i.variantName})` : ''}</span>
                      <span className="tabular-nums">{money(i.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="space-y-4">
            <dl className="space-y-1.5 rounded-xl bg-stone-50 p-4 text-sm">
              <R k="Subtotal" v={money(bill.subtotal)} />
              {bill.taxAmount > 0 && <R k={`GST ${bill.taxPercent}%`} v={money(bill.taxAmount)} />}
              {bill.serviceCharge > 0 && <R k={`Service ${bill.serviceChargePercent}%`} v={money(bill.serviceCharge)} />}
              {(closed ? bill.discount : d) > 0 && <R k="Discount" v={`− ${money(closed ? bill.discount : d)}`} />}
              <div className="border-t border-dashed border-stone-300 pt-1.5"><R k="Total" v={money(payable)} bold /></div>
              {closed && <R k="Paid via" v={bill.paymentMethod === 'Upi' ? 'UPI' : bill.paymentMethod ?? '—'} />}
            </dl>
            {!closed && (
              <>
                <Field label="Discount (₹)"><Input inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" /></Field>
                <div>
                  <div className="mb-1 text-sm font-medium text-stone-700">Paid by</div>
                  <div className="grid grid-cols-3 gap-2">
                    {methods.map(m => (
                      <button key={m.v} onClick={() => setMethod(m.v)}
                        className={cx('rounded-xl py-2.5 text-sm font-semibold ring-1', method === m.v ? 'bg-stone-900 text-white ring-stone-900' : 'bg-white ring-stone-300')}>
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-stone-500">Payment is collected at the counter; this just records how they paid.</p>
                </div>
              </>
            )}
          </div>

          {/* Printable receipt (hidden on screen) */}
          <div className="print-area hidden print:block">
            <div className="mx-auto w-[300px] p-2 font-mono text-[12px] text-black">
              <div className="text-center text-base font-bold">{settings.name}</div>
              {settings.address && <div className="text-center">{settings.address}</div>}
              {settings.phone && <div className="text-center">Ph: {settings.phone}</div>}
              {settings.gstNumber && <div className="text-center">GSTIN: {settings.gstNumber}</div>}
              <div className="my-2 border-t border-dashed border-black" />
              <div>Bill: {bill.billNumber ?? 'DRAFT'} · Table {bill.tableNumber}</div>
              <div>{dateTime(bill.closedAt ?? new Date().toISOString())}</div>
              {bill.customerName && <div>Guest: {bill.customerName}</div>}
              <div className="my-2 border-t border-dashed border-black" />
              {bill.orders.filter(o => o.status !== 'Cancelled').flatMap(o => o.items).map(i => (
                <div key={i.id} className="flex justify-between gap-2">
                  <span>{i.quantity} {i.itemName}{i.variantName ? ` (${i.variantName})` : ''}</span><span>{i.lineTotal.toFixed(2)}</span>
                </div>
              ))}
              <div className="my-2 border-t border-dashed border-black" />
              <PR k="Subtotal" v={bill.subtotal} />
              {bill.taxAmount > 0 && <><PR k={`CGST ${bill.taxPercent / 2}%`} v={bill.taxAmount / 2} /><PR k={`SGST ${bill.taxPercent / 2}%`} v={bill.taxAmount / 2} /></>}
              {bill.serviceCharge > 0 && <PR k="Service charge" v={bill.serviceCharge} />}
              {(closed ? bill.discount : d) > 0 && <PR k="Discount" v={-(closed ? bill.discount : d)} />}
              <div className="mt-1 flex justify-between text-sm font-bold"><span>TOTAL</span><span>{settings.currencySymbol}{payable.toFixed(2)}</span></div>
              {closed && <div>Paid: {bill.paymentMethod === 'Upi' ? 'UPI' : bill.paymentMethod}</div>}
              <div className="my-2 border-t border-dashed border-black" />
              {settings.billFooter && <div className="text-center">{settings.billFooter}</div>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

const R = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) =>
  <div className={cx('flex justify-between', bold ? 'text-lg font-bold' : 'text-stone-600')}><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>
const PR = ({ k, v }: { k: string; v: number }) => <div className="flex justify-between"><span>{k}</span><span>{v.toFixed(2)}</span></div>
