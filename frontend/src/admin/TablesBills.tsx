import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, Clock3, Copy, Download, ExternalLink, FileText, LayoutGrid, MessageCircle, Printer, Receipt, Search, Undo2, Users } from 'lucide-react'
import { api } from '../lib/api'
import type { Bill, BillListItem, BillPaymentStatus, Paged, PaymentMethod, TableStatus } from '../lib/types'
import { date, dateTime, money, statusMeta, time, timeAgo } from '../lib/format'
import { Badge, Button, cx, Empty, errMsg, Field, Input, Modal, PageHeader, Spinner, toast } from '../components/ui'
import { useAuth, useLiveEvent } from './AdminShell'

export const payMeta: Record<BillPaymentStatus, { label: string; cls: string }> = {
  Paid: { label: 'Paid', cls: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/30' },
  Pending: { label: 'Pending', cls: 'bg-amber-400/15 text-amber-300 ring-amber-400/30' },
  Cancelled: { label: 'Cancelled', cls: 'bg-rose-400/15 text-rose-300 ring-rose-400/30' },
  Refunded: { label: 'Refunded', cls: 'bg-sky-400/15 text-sky-300 ring-sky-400/30' },
}
const methodLabel = (m?: PaymentMethod | null) => (m === 'Upi' ? 'UPI' : m ?? '—')

export default function TablesBills() {
  const [tab, setTab] = useState<'tables' | 'history'>('tables')
  return (
    <div>
      <PageHeader title="Tables & bills" subtitle="Live tables, and every closed bill with its payment status." />
      <div className="glass mb-5 inline-flex gap-1 rounded-2xl p-1">
        {([['tables', 'Tables', <LayoutGrid key="i" className="size-4" />], ['history', 'Bill history', <Clock3 key="i" className="size-4" />]] as const).map(([k, label, icon]) => (
          <button key={k} onClick={() => setTab(k)}
            className={cx('flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition', tab === k ? 'bg-accent text-onaccent glow' : 'text-zinc-400 hover:text-white')}>
            {icon}{label}
          </button>
        ))}
      </div>
      {tab === 'tables' ? <TablesGrid /> : <BillHistory />}
    </div>
  )
}

function BillHistory() {
  const [status, setStatus] = useState<BillPaymentStatus | 'All'>('All')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Paged<BillListItem> | null>(null)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => { const t = setTimeout(() => { setSearch(q); setPage(1) }, 300); return () => clearTimeout(t) }, [q])
  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '25' })
    if (status !== 'All') p.set('status', status)
    if (search) p.set('search', search)
    api.get<Paged<BillListItem>>(`/api/admin/bills/history?${p}`).then(setData).catch(e => toast.error(errMsg(e)))
  }, [status, search, page])
  useEffect(() => { load() }, [load])
  useLiveEvent('tableChanged', load)

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2">
          {(['All', 'Pending', 'Paid', 'Cancelled', 'Refunded'] as const).map(s => (
            <button key={s} onClick={() => { setStatus(s); setPage(1) }}
              className={cx('rounded-full px-3.5 py-1.5 text-sm font-semibold transition', status === s ? 'bg-accent text-onaccent glow' : 'glass text-zinc-300 hover:text-white')}>
              {s === 'All' ? 'All bills' : s}
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
          <Input className="!pl-9" placeholder="Bill no., name or mobile" value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>
      {!data ? <Spinner /> : data.items.length === 0 ? <Empty icon={<Receipt className="size-8" />} title="No bills here yet" text="Closed bills appear here." /> : (
        <div className="glass overflow-hidden rounded-3xl">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-zinc-500">
              <tr><th className="px-4 py-3">Bill</th><th className="hidden px-2 py-3 sm:table-cell">Customer</th><th className="px-2 py-3 text-right">Amount</th><th className="px-4 py-3 text-right">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {data.items.map(b => (
                <tr key={b.sessionId} className="cursor-pointer hover:bg-white/[0.03]" onClick={() => setOpen(b.sessionId)}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{b.billNumber}</div>
                    <div className="text-xs text-zinc-500">Table {b.tableNumber} · {b.closedAt ? date(b.closedAt) : ''} {b.closedAt ? time(b.closedAt) : ''}</div>
                  </td>
                  <td className="hidden px-2 py-3 sm:table-cell">{b.customerName ? <><div className="text-zinc-100">{b.customerName}</div><div className="text-xs text-zinc-500">{b.customerPhone}</div></> : <span className="text-zinc-500">—</span>}</td>
                  <td className="px-2 py-3 text-right">
                    <div className="font-semibold tabular-nums text-white">{money(b.total)}</div>
                    {b.paymentStatus === 'Paid' && <div className="text-xs text-zinc-500">{methodLabel(b.paymentMethod)}</div>}
                  </td>
                  <td className="px-4 py-3 text-right"><Badge className={payMeta[b.paymentStatus].cls}>{payMeta[b.paymentStatus].label}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3 text-sm">
              <span className="text-zinc-400">Page {page} of {pages}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>
                <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}
      <BillModal sessionId={open} onClose={() => setOpen(null)} onClosed={load} />
    </div>
  )
}

function TablesGrid() {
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
      <p className="mb-4 text-sm text-zinc-400">{busy} of {active.length} tables occupied · tap a table to see or close its bill</p>
      {active.length === 0 ? <Empty title="No tables yet" text="Add tables from Tables & QR codes." /> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {active.map(t => {
            const state = !t.sessionId ? 'free' : t.sessionStatus === 'BillRequested' ? 'bill' : 'busy'
            return (
              <button key={t.tableId} disabled={!t.sessionId} onClick={() => t.sessionId && setOpenSession(t.sessionId)}
                className={cx('flex aspect-[4/3] flex-col justify-between rounded-2xl p-4 text-left ring-1 transition active:scale-[.98]',
                  state === 'free' && 'bg-white/[0.04] text-zinc-400 ring-white/10',
                  state === 'busy' && 'bg-brand-50 ring-2 ring-violet-400/60 hover:bg-brand-100',
                  state === 'bill' && 'bg-emerald-400/10 ring-2 ring-emerald-400/60 hover:bg-emerald-400/15 animate-pulse')}>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-2xl font-bold text-white">T{t.number}</div>
                    {t.label && <div className="text-xs text-zinc-400">{t.label}</div>}
                  </div>
                  <span className="flex items-center gap-1 text-xs"><Users className="size-3.5" />{t.capacity}</span>
                </div>
                {state === 'free' ? <div className="text-sm">Free</div> : (
                  <div>
                    <div className="text-lg font-bold text-white">{money(t.runningTotal, 0)}</div>
                    <div className="truncate text-xs text-zinc-400">
                      {state === 'bill' ? '🧾 Bill requested' : t.activeOrders ? `${t.activeOrders} order${t.activeOrders > 1 ? 's' : ''} in progress` : 'All served'}
                      {t.customerName ? ` · ${t.customerName}` : ''}
                    </div>
                    {t.openedAt && <div className="text-[11px] text-zinc-500">since {timeAgo(t.openedAt)}</div>}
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
  const [busy, setBusy] = useState<'paid' | 'pending' | 'cancel' | 'update' | null>(null)

  const load = useCallback(() => {
    if (sessionId) api.get<Bill>(`/api/admin/bills/${sessionId}`).then(setBill).catch(e => toast.error(errMsg(e)))
  }, [sessionId])
  useEffect(() => { setBill(null); setDiscount(''); setMethod('Cash'); load() }, [load])
  useEffect(() => { if (bill?.paymentMethod) setMethod(bill.paymentMethod) }, [bill?.paymentMethod])
  useLiveEvent('tableChanged', (p: { tableId: number }) => { if (bill && p.tableId === bill.tableId && bill.status !== 'Closed') load() })

  // Customer link + PDF are prepared as soon as the bill is shown, so sharing works inside the tap
  // (browsers only allow the share sheet right after a user action).
  const share = useRef<{ url: string; pdfUrl: string; file: File | null } | null>(null)
  useEffect(() => {
    if (!bill) return
    let cancelled = false
    share.current = null
    api.get<{ url: string }>(`/api/admin/bills/${bill.sessionId}/link`).then(async ({ url }) => {
      const token = url.split('/bill/')[1]
      const pdfUrl = `${url.split('/bill/')[0]}/api/public/bills/${token}/pdf?download=true`
      share.current = { url, pdfUrl, file: null }
      const blob = await fetch(`/api/public/bills/${token}/pdf`).then(r => (r.ok ? r.blob() : null)).catch(() => null)
      if (!cancelled && blob && share.current) share.current.file = new File([blob], `${bill.billNumber ?? `table-${bill.tableNumber}-bill`}.pdf`, { type: 'application/pdf' })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [bill])

  if (!sessionId) return null
  const d = Math.max(0, Number(discount) || 0)
  const payable = bill ? Math.max(0, bill.subtotal + bill.taxAmount + bill.serviceCharge - (bill.status === 'Closed' ? bill.discount : d)) : 0

  async function close(paymentStatus: 'Paid' | 'Pending' | 'Cancelled') {
    if (!bill) return
    const msg = paymentStatus === 'Paid'
      ? `Close bill for Table ${bill.tableNumber}: ${money(payable)} paid by ${methodLabel(method)}?`
      : paymentStatus === 'Pending'
        ? `Close bill for Table ${bill.tableNumber} as PENDING (${money(payable)} to be paid later)? The table will be freed.`
        : `CANCEL the bill for Table ${bill.tableNumber} (${money(payable)})? Unfinished orders are cancelled, it won't count in sales, and the table is freed.`
    if (!confirm(msg)) return
    setBusy(paymentStatus === 'Paid' ? 'paid' : paymentStatus === 'Pending' ? 'pending' : 'cancel')
    try {
      const b = await api.post<Bill>(`/api/admin/bills/${bill.sessionId}/close`, { paymentMethod: paymentStatus === 'Paid' ? method : null, discount: d, paymentStatus })
      setBill(b)
      toast.success(`Bill ${b.billNumber} closed · ${paymentStatus}`)
      onClosed?.()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(null) }
  }


  const localUrl = (u: string) => u.replace(/^https?:\/\/[^/]+/, location.origin)
  function openInvoice() {
    if (share.current) window.open(localUrl(share.current.url), '_blank')
  }
  function downloadPdf() {
    if (!share.current) return
    const a = document.createElement('a')
    a.href = localUrl(share.current.pdfUrl)
    a.download = ''
    a.click()
  }
  function sendWhatsApp() {
    if (!bill || !share.current) { toast.info('Preparing the bill… try again in a second.'); return }
    const { url, pdfUrl, file } = share.current
    const text = `Hi${bill.customerName ? ` ${bill.customerName}` : ''}, here is your bill from ${settings.name}` +
      `${bill.billNumber ? ` (${bill.billNumber})` : ''}: ${settings.currencySymbol}${payable.toFixed(2)}`
    const touch = window.matchMedia('(pointer: coarse)').matches
    // Phones/tablets: share the actual PDF file (pick WhatsApp → the customer's chat).
    if (touch && file && navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file], text: `${text}\nThank you for visiting!` }).catch(() => {})
      return
    }
    // Laptop: open WhatsApp with the bill + PDF links, and download the PDF to drop into the chat.
    const phone = bill.customerPhone ? `91${bill.customerPhone.replace(/\D/g, '').slice(-10)}` : ''
    const msg = `${text}\n\n🧾 View bill: ${url}\n📄 Download PDF: ${pdfUrl}\n\nThank you for visiting!`
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank')
    downloadPdf()
    toast.info('PDF downloaded. Drag it into the WhatsApp chat to attach it.')
  }
  async function copyLink() {
    if (!share.current) return
    try { await navigator.clipboard.writeText(share.current.url); toast.success('Bill link copied') } catch { toast.info(share.current.url) }
  }

  async function setPayment(status: BillPaymentStatus) {
    if (!bill) return
    if (status === 'Refunded' && !confirm(`Mark ${money(bill.total)} as refunded?`)) return
    if (status === 'Cancelled' && !confirm(`Cancel bill ${bill.billNumber}? It won't count in sales.`)) return
    setBusy('update')
    try {
      const b = await api.patch<Bill>(`/api/admin/bills/${bill.sessionId}/payment`, { status, method: status === 'Paid' ? method : null })
      setBill(b)
      toast.success(`Bill ${b.billNumber} marked ${status}`)
      onClosed?.()
    } catch (e) { toast.error(errMsg(e)) } finally { setBusy(null) }
  }

  const closed = bill?.status === 'Closed'
  return (
    <Modal open onClose={onClose} wide title={bill ? <span className="flex items-center gap-2"><Receipt className="size-5" /> {closed ? bill.billNumber : `Table ${bill.tableNumber}`} {closed && <Badge className={payMeta[bill.paymentStatus].cls}>{payMeta[bill.paymentStatus].label}</Badge>}</span> : 'Bill'}
      footer={bill && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => window.print()} title="Print on a receipt printer"><Printer className="size-4" /> Print</Button>
          {!closed && <>
            <Button variant="ghost" className="!text-rose-400" loading={busy === 'cancel'} disabled={!!busy} onClick={() => close('Cancelled')}><Ban className="size-4" /> Cancel bill</Button>
            <Button className="ml-auto" variant="secondary" loading={busy === 'pending'} disabled={!!busy} onClick={() => close('Pending')}><Clock3 className="size-4" /> Pay later</Button>
            <Button variant="success" size="lg" loading={busy === 'paid'} disabled={!!busy} onClick={() => close('Paid')}>Mark paid & close · {money(payable)}</Button>
          </>}
          {closed && <Button className="ml-auto" onClick={onClose}>Done</Button>}
        </div>
      )}>
      {!bill ? <Spinner /> : (
        <div className="grid gap-5 md:grid-cols-[1fr_280px]">
          <div className="space-y-3">
            <div className="text-sm text-zinc-400">
              {bill.customerName ? <><span className="font-semibold text-zinc-100">{bill.customerName}</span> · {bill.customerPhone} · </> : null}
              opened {time(bill.openedAt)}
            </div>
            {bill.orders.map(o => (
              <div key={o.id} className={cx('rounded-xl p-3 ring-1 ring-white/10', o.status === 'Cancelled' && 'opacity-50')}>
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
            <dl className="space-y-1.5 rounded-xl bg-white/[0.03] p-4 text-sm">
              <R k="Subtotal" v={money(bill.subtotal)} />
              {bill.taxAmount > 0 && <R k={`GST ${bill.taxPercent}%`} v={money(bill.taxAmount)} />}
              {bill.serviceCharge > 0 && <R k={`Service ${bill.serviceChargePercent}%`} v={money(bill.serviceCharge)} />}
              {(closed ? bill.discount : d) > 0 && <R k="Discount" v={`− ${money(closed ? bill.discount : d)}`} />}
              <div className="border-t border-dashed border-white/15 pt-1.5"><R k="Total" v={money(payable)} bold /></div>
              {closed && bill.paymentStatus === 'Paid' && <R k="Paid via" v={methodLabel(bill.paymentMethod)} />}
            </dl>
            <div className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
              <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-zinc-200"><FileText className="size-4 text-violet-300" /> Customer's bill</div>
              <div className="grid grid-cols-4 gap-2">
                <button onClick={openInvoice} className="flex flex-col items-center gap-1 rounded-xl bg-white/[0.04] py-2 text-xs font-semibold ring-1 ring-white/10 hover:bg-white/10"><ExternalLink className="size-4" /> View</button>
                <button onClick={sendWhatsApp} className="flex flex-col items-center gap-1 rounded-xl bg-emerald-400/10 py-2 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30 hover:bg-emerald-400/15"><MessageCircle className="size-4" /> WhatsApp</button>
                <button onClick={downloadPdf} className="flex flex-col items-center gap-1 rounded-xl bg-white/[0.04] py-2 text-xs font-semibold ring-1 ring-white/10 hover:bg-white/10"><Download className="size-4" /> PDF</button>
                <button onClick={copyLink} className="flex flex-col items-center gap-1 rounded-xl bg-white/[0.04] py-2 text-xs font-semibold ring-1 ring-white/10 hover:bg-white/10"><Copy className="size-4" /> Link</button>
              </div>
              {!closed && <p className="mt-2 text-[11px] text-zinc-500">Running bill — the link updates as more is ordered and becomes the final invoice once closed.</p>}
            </div>
            {closed && (
              <div className="space-y-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.06]">
                <div className="text-sm font-semibold text-zinc-200">Payment status</div>
                <div className="grid grid-cols-3 gap-2">
                  {(['Pending', 'Paid', 'Cancelled'] as const).map(st => (
                    <button key={st} disabled={!!busy} onClick={() => st !== bill.paymentStatus && setPayment(st)}
                      className={cx('rounded-xl py-2 text-sm font-semibold ring-1 transition disabled:opacity-40',
                        bill.paymentStatus === st ? payMeta[st].cls + ' ring-2' : 'bg-white/[0.04] ring-white/15 hover:bg-white/10')}>
                      {st === 'Cancelled' && <Ban className="mr-1 inline size-3.5" />}{payMeta[st].label}
                    </button>
                  ))}
                </div>
                {(bill.paymentStatus === 'Paid' || bill.paymentStatus === 'Refunded') && (
                  <button disabled={!!busy} onClick={() => setPayment(bill.paymentStatus === 'Refunded' ? 'Paid' : 'Refunded')}
                    className={cx('flex items-center gap-1.5 text-xs font-semibold', bill.paymentStatus === 'Refunded' ? 'text-sky-300' : 'text-zinc-400 hover:text-white')}>
                    <Undo2 className="size-3.5" /> {bill.paymentStatus === 'Refunded' ? 'Refunded — tap to undo (mark Paid)' : 'Money returned? Mark as refunded'}
                  </button>
                )}
                {bill.paymentStatus !== 'Refunded' && bill.paymentStatus !== 'Cancelled' && (
                  <div>
                    <div className="mb-1 text-xs font-medium text-zinc-400">{bill.paymentStatus === 'Paid' ? 'Paid by (tap to correct)' : 'When they pay, choose how, then tap Paid'}</div>
                    <div className="grid grid-cols-3 gap-2">
                      {methods.map(m => (
                        <button key={m.v} disabled={!!busy}
                          onClick={() => { setMethod(m.v); if (bill.paymentStatus === 'Paid' && m.v !== bill.paymentMethod) api.patch<Bill>(`/api/admin/bills/${bill.sessionId}/payment`, { status: 'Paid', method: m.v }).then(b => { setBill(b); onClosed?.() }).catch(e => toast.error(errMsg(e))) }}
                          className={cx('rounded-xl py-2 text-sm font-semibold ring-1', method === m.v ? 'bg-accent text-onaccent ring-transparent' : 'bg-white/[0.04] ring-white/15')}>
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {!closed && (
              <>
                <Field label="Discount (₹)"><Input inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" /></Field>
                <div>
                  <div className="mb-1 text-sm font-medium text-zinc-300">Paid by</div>
                  <div className="grid grid-cols-3 gap-2">
                    {methods.map(m => (
                      <button key={m.v} onClick={() => setMethod(m.v)}
                        className={cx('rounded-xl py-2.5 text-sm font-semibold ring-1', method === m.v ? 'bg-accent text-onaccent ring-transparent' : 'bg-white/[0.04] ring-white/15')}>
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-zinc-400">Collected at the counter; this records how they paid. Use <b>Pay later</b> to free the table and keep the bill as Pending.</p>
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
              {closed && <div>{bill.paymentStatus === 'Paid' ? `Paid: ${methodLabel(bill.paymentMethod)}` : `Payment: ${bill.paymentStatus.toUpperCase()}`}</div>}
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
  <div className={cx('flex justify-between', bold ? 'text-lg font-bold' : 'text-zinc-400')}><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>
const PR = ({ k, v }: { k: string; v: number }) => <div className="flex justify-between"><span>{k}</span><span>{v.toFixed(2)}</span></div>
