import { useCallback, useEffect, useState } from 'react'
import { Download, FileSpreadsheet, Receipt, Search } from 'lucide-react'
import { api, staffAuth } from '../lib/api'
import { money, num } from '../lib/format'
import { Badge, Button, cx, Empty, errMsg, Input, PageHeader, Spinner, toast } from '../components/ui'
import { BillModal, payMeta } from './TablesBills'
import type { BillPaymentStatus } from '../lib/types'

interface OrderRow { orderId: number; createdAt: string; tableNumber: number; customerName?: string | null; customerPhone?: string | null; billNumber?: string | null; sessionId: number; items: string; quantity: number; amount: number; orderStatus: string; paymentStatus: string; paymentMethod?: string | null }
interface OrderReport { rows: OrderRow[]; summary: { orders: number; activeOrders: number; itemsSold: number; orderValue: number; cancelledOrders: number }; page: number; pageSize: number }
interface BillRow { sessionId: number; billNumber?: string | null; openedAt: string; closedAt?: string | null; tableNumber: number; customerName?: string | null; customerPhone?: string | null; orderCount: number; itemCount: number; subtotal: number; tax: number; serviceCharge: number; discount: number; total: number; paymentStatus: string; paymentMethod?: string | null }
interface BillReport { rows: BillRow[]; summary: { bills: number; paidTotal: number; pendingTotal: number; taxCollected: number; discounts: number; cancelledBills: number }; page: number; pageSize: number }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const presets = [
  { key: 'today', label: 'Today', range: () => [iso(new Date()), iso(new Date())] },
  { key: 'yesterday', label: 'Yesterday', range: () => [daysAgo(1), daysAgo(1)] },
  { key: '7d', label: '7 days', range: () => [daysAgo(6), iso(new Date())] },
  { key: 'month', label: 'This month', range: () => { const d = new Date(); return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(d)] } },
  { key: '30d', label: '30 days', range: () => [daysAgo(29), iso(new Date())] },
] as const

const PAGE = 50
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })
const methodLabel = (m?: string | null) => (m === 'Upi' ? 'UPI' : m ?? '')

function PayBadge({ status, method }: { status: string; method?: string | null }) {
  const meta = status === 'Open' ? { label: 'Open', cls: 'bg-violet-400/15 text-violet-300 ring-violet-400/30' } : payMeta[status as BillPaymentStatus]
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <Badge className={meta?.cls ?? ''}>{meta?.label ?? status}</Badge>
      {status === 'Paid' && method && <span className="text-[11px] text-zinc-500">{methodLabel(method)}</span>}
    </span>
  )
}

export default function SalesReport() {
  const [view, setView] = useState<'orders' | 'bills'>('orders')
  const [preset, setPreset] = useState('7d')
  const [[from, to], setRange] = useState<string[]>(presets[2].range())
  const [payment, setPayment] = useState('')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [orders, setOrders] = useState<OrderReport | null>(null)
  const [bills, setBills] = useState<BillReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [openBill, setOpenBill] = useState<number | null>(null)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => { const t = setTimeout(() => { setSearch(q); setPage(1) }, 300); return () => clearTimeout(t) }, [q])

  const params = useCallback((paged: boolean) => {
    const p = new URLSearchParams({ from, to })
    if (payment) p.set('payment', payment)
    if (search) p.set('search', search)
    if (paged) { p.set('page', String(page)); p.set('pageSize', String(PAGE)) }
    return p
  }, [from, to, payment, search, page])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (view === 'orders') setOrders(await api.get<OrderReport>(`/api/admin/reports/orders?${params(true)}`))
      else setBills(await api.get<BillReport>(`/api/admin/reports/bills?${params(true)}`))
    } catch (e) { toast.error(errMsg(e)) } finally { setLoading(false) }
  }, [view, params])
  useEffect(() => { load() }, [load])

  async function download() {
    setDownloading(true)
    try {
      const res = await fetch(`/api/admin/reports/${view}.csv?${params(false)}`, { headers: { Authorization: `Bearer ${staffAuth.token}` } })
      if (!res.ok) throw new Error(`Download failed (${res.status})`)
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${view}-${from}-to-${to}.csv`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) { toast.error(errMsg(e)) } finally { setDownloading(false) }
  }

  const pick = (key: string) => { const p = presets.find(x => x.key === key)!; setPreset(key); setRange(p.range()); setPage(1) }
  const switchView = (v: 'orders' | 'bills') => { setView(v); setPage(1); if (v === 'bills' && payment === 'Open') setPayment('') }
  const statuses = view === 'orders' ? ['', 'Open', 'Paid', 'Pending', 'Cancelled', 'Refunded'] : ['', 'Paid', 'Pending', 'Cancelled', 'Refunded']
  const total = view === 'orders' ? orders?.summary.orders ?? 0 : bills?.summary.bills ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE))

  return (
    <div className="space-y-5">
      <PageHeader title="Sales report" subtitle="Every order and bill with customer details. Download it for Excel or your accountant."
        actions={<Button variant="secondary" loading={downloading} onClick={download}><Download className="size-4" /> Download Excel (CSV)</Button>} />

      <div className="glass inline-flex gap-1 rounded-2xl p-1">
        {(['orders', 'bills'] as const).map(v => (
          <button key={v} onClick={() => switchView(v)}
            className={cx('flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition', view === v ? 'bg-accent text-onaccent glow' : 'text-zinc-400 hover:text-white')}>
            {v === 'orders' ? <FileSpreadsheet className="size-4" /> : <Receipt className="size-4" />}{v === 'orders' ? 'By order' : 'By bill'}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {presets.map(p => (
          <button key={p.key} onClick={() => pick(p.key)}
            className={cx('rounded-full px-3.5 py-1.5 text-sm font-medium ring-1', preset === p.key ? 'bg-accent text-onaccent ring-transparent' : 'bg-white/[0.04] ring-white/10 hover:bg-white/10')}>
            {p.label}
          </button>
        ))}
        <Input type="date" aria-label="From" value={from} max={to} className="!w-auto !py-1.5" onChange={e => { setPreset('custom'); setRange([e.target.value, to]); setPage(1) }} />
        <span className="text-zinc-500">to</span>
        <Input type="date" aria-label="To" value={to} min={from} className="!w-auto !py-1.5" onChange={e => { setPreset('custom'); setRange([from, e.target.value]); setPage(1) }} />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2">
          {statuses.map(s => (
            <button key={s || 'all'} onClick={() => { setPayment(s); setPage(1) }}
              className={cx('rounded-full px-3 py-1 text-xs font-semibold ring-1', payment === s ? 'bg-white/15 text-white ring-white/20' : 'text-zinc-400 ring-white/10 hover:text-white')}>
              {s === '' ? 'All payments' : s === 'Open' ? 'Open bills' : s}
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
          <Input className="!pl-9" placeholder={view === 'orders' ? 'Customer, mobile, bill no. or order #' : 'Customer, mobile or bill no.'} value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>

      {/* Summary */}
      {view === 'orders' && orders && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Orders" value={num(orders.summary.orders)} sub={orders.summary.cancelledOrders ? `${orders.summary.cancelledOrders} cancelled` : undefined} />
          <Tile label="Dishes sold" value={num(orders.summary.itemsSold)} />
          <Tile label="Order value" value={money(orders.summary.orderValue, 0)} sub="before tax, excl. cancelled" />
          <Tile label="Average order" value={money(orders.summary.activeOrders ? orders.summary.orderValue / orders.summary.activeOrders : 0, 0)} />
        </div>
      )}
      {view === 'bills' && bills && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Paid" value={money(bills.summary.paidTotal, 0)} sub={`${num(bills.summary.bills)} bills in range`} />
          <Tile label="Pending" value={money(bills.summary.pendingTotal, 0)} sub="still to collect" />
          <Tile label="GST collected" value={money(bills.summary.taxCollected, 0)} sub="on paid bills" />
          <Tile label="Discounts" value={money(bills.summary.discounts, 0)} sub={bills.summary.cancelledBills ? `${bills.summary.cancelledBills} cancelled bills` : undefined} />
        </div>
      )}

      {/* Table */}
      <div className={cx('glass overflow-hidden rounded-3xl transition-opacity', loading && 'opacity-60')}>
        {view === 'orders' ? (
          !orders ? <Spinner /> : orders.rows.length === 0 ? <Empty icon={<FileSpreadsheet className="size-8" />} title="No orders in this period" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Date & time</th><th className="px-2 py-3">Order</th><th className="px-2 py-3">Customer</th>
                    <th className="px-2 py-3">Items</th><th className="px-2 py-3 text-right">Qty</th><th className="px-2 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Payment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {orders.rows.map(r => (
                    <tr key={r.orderId} className={cx('cursor-pointer align-top hover:bg-white/[0.03]', r.orderStatus === 'Cancelled' && 'opacity-50')} onClick={() => setOpenBill(r.sessionId)}>
                      <td className="whitespace-nowrap px-4 py-3 text-zinc-300">{when(r.createdAt)}</td>
                      <td className="whitespace-nowrap px-2 py-3">
                        <div className="font-semibold text-white">#{r.orderId} · T{r.tableNumber}</div>
                        <div className="text-xs text-zinc-500">{r.billNumber ?? 'running bill'}{r.orderStatus === 'Cancelled' ? ' · cancelled' : ''}</div>
                      </td>
                      <td className="px-2 py-3">{r.customerName ? <><div className="text-zinc-100">{r.customerName}</div><div className="text-xs text-zinc-500">{r.customerPhone}</div></> : <span className="text-zinc-500">—</span>}</td>
                      <td className="max-w-xs px-2 py-3 text-zinc-300">{r.items}</td>
                      <td className="px-2 py-3 text-right tabular-nums">{r.quantity}</td>
                      <td className="px-2 py-3 text-right font-semibold tabular-nums text-white">{money(r.amount)}</td>
                      <td className="px-4 py-3 text-right"><PayBadge status={r.paymentStatus} method={r.paymentMethod} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          !bills ? <Spinner /> : bills.rows.length === 0 ? <Empty icon={<Receipt className="size-8" />} title="No closed bills in this period" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Bill</th><th className="px-2 py-3">Customer</th><th className="px-2 py-3 text-right">Items</th>
                    <th className="px-2 py-3 text-right">Subtotal</th><th className="px-2 py-3 text-right">GST</th><th className="px-2 py-3 text-right">Discount</th>
                    <th className="px-2 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Payment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {bills.rows.map(r => (
                    <tr key={r.sessionId} className="cursor-pointer hover:bg-white/[0.03]" onClick={() => setOpenBill(r.sessionId)}>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold text-white">{r.billNumber}</div>
                        <div className="text-xs text-zinc-500">{r.closedAt ? when(r.closedAt) : ''} · Table {r.tableNumber}</div>
                      </td>
                      <td className="px-2 py-3">{r.customerName ? <><div className="text-zinc-100">{r.customerName}</div><div className="text-xs text-zinc-500">{r.customerPhone}</div></> : <span className="text-zinc-500">—</span>}</td>
                      <td className="px-2 py-3 text-right tabular-nums">{r.itemCount}</td>
                      <td className="px-2 py-3 text-right tabular-nums">{money(r.subtotal)}</td>
                      <td className="px-2 py-3 text-right tabular-nums text-zinc-400">{money(r.tax)}</td>
                      <td className="px-2 py-3 text-right tabular-nums text-zinc-400">{r.discount ? `− ${money(r.discount)}` : '—'}</td>
                      <td className="px-2 py-3 text-right font-semibold tabular-nums text-white">{money(r.total)}</td>
                      <td className="px-4 py-3 text-right"><PayBadge status={r.paymentStatus} method={r.paymentMethod} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3 text-sm">
            <span className="text-zinc-400">Page {page} of {pages} · {num(total)} rows</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-zinc-500">Tip: click any row to open its bill (view invoice, PDF, WhatsApp, change payment status).</p>

      <BillModal sessionId={openBill} onClose={() => setOpenBill(null)} onClosed={load} />
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="text-xs font-medium text-zinc-400">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-white">{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  )
}
