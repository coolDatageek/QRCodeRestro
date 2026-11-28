import { useCallback, useEffect, useState } from 'react'
import { ChefHat, Clock, IndianRupee, LayoutGrid, Receipt, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import type { LiveSnapshot, Order, OrderStatus } from '../lib/types'
import { money, nextStatus, statusMeta, timeAgo } from '../lib/format'
import { Badge, Button, cx, Empty, errMsg, PageHeader, Spinner, toast } from '../components/ui'
import { useAuth, useLiveEvent } from './AdminShell'

const columns: { key: string; title: string; statuses: OrderStatus[] }[] = [
  { key: 'new', title: 'New', statuses: ['Pending'] },
  { key: 'kitchen', title: 'In kitchen', statuses: ['Accepted', 'Preparing'] },
  { key: 'ready', title: 'Ready to serve', statuses: ['Ready'] },
]

const actionLabel: Partial<Record<OrderStatus, string>> = {
  Pending: 'Accept', Accepted: 'Start preparing', Preparing: 'Mark ready', Ready: 'Complete order',
}

export default function LiveOrders() {
  const { can } = useAuth()
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [live, setLive] = useState<LiveSnapshot | null>(null)
  const [tab, setTab] = useState('new')
  const [, tick] = useState(0)

  const load = useCallback(async () => {
    try {
      const [o, l] = await Promise.all([
        api.get<Order[]>('/api/admin/orders?active=true'),
        can('Owner', 'Manager', 'Waiter') ? api.get<LiveSnapshot>('/api/admin/analytics/live') : Promise.resolve(null),
      ])
      setOrders(o)
      setLive(l)
    } catch (e) { toast.error(errMsg(e)) }
  }, [can])

  useEffect(() => { load() }, [load])
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(t) }, [])

  const upsert = (o: Order) => setOrders(list => {
    if (!list) return list
    const rest = list.filter(x => x.id !== o.id)
    return ['Served', 'Cancelled'].includes(o.status) ? rest : [o, ...rest]
  })
  useLiveEvent<Order>('orderCreated', o => { upsert(o); load() })
  useLiveEvent<Order>('orderUpdated', o => upsert(o))
  useLiveEvent('tableChanged', () => load())
  useLiveEvent('reconnected', () => load())

  async function move(o: Order, status: OrderStatus) {
    try {
      upsert(await api.patch<Order>(`/api/admin/orders/${o.id}/status`, { status }))
      if (status === 'Ready' || status === 'Served') toast.success(`Order #${o.id} ${status === 'Ready' ? 'ready' : 'completed'} · customer at Table ${o.tableNumber} notified 🔔`)
    } catch (e) { toast.error(errMsg(e)) }
  }

  if (!orders) return <Spinner />
  const sorted = orders.slice().sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))

  return (
    <div>
      <PageHeader title="Live orders" subtitle="New orders appear here instantly, with a sound." />

      {live && (
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat icon={<IndianRupee className="size-4" />} label="Today's sales" value={money(live.todaySales, 0)} sub={`${live.todayBills} bills`} />
          <Stat icon={<Receipt className="size-4" />} label="Orders today" value={String(live.todayOrders)} sub={`${live.pendingOrders} waiting`} />
          <Stat icon={<LayoutGrid className="size-4" />} label="Tables occupied" value={`${live.activeTables}/${live.totalTables}`} />
          <Stat icon={<Clock className="size-4" />} label="Open bills" value={money(live.openBillsValue, 0)} sub="before tax" />
        </div>
      )}

      {/* Phones: tabs. Desktop: three columns. */}
      <div className="mb-3 flex gap-2 lg:hidden">
        {columns.map(c => {
          const n = sorted.filter(o => c.statuses.includes(o.status)).length
          return (
            <button key={c.key} onClick={() => setTab(c.key)}
              className={cx('flex-1 rounded-xl px-3 py-2 text-sm font-semibold ring-1', tab === c.key ? 'bg-accent text-onaccent ring-transparent' : 'bg-white/[0.04] ring-white/10')}>
              {c.title} <span className="opacity-70">({n})</span>
            </button>
          )
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {columns.map(c => {
          const list = sorted.filter(o => c.statuses.includes(o.status))
          return (
            <section key={c.key} className={cx(tab !== c.key && 'hidden lg:block')}>
              <h2 className="mb-3 hidden items-center gap-2 font-semibold text-zinc-300 lg:flex">
                {c.title} <span className="rounded-full bg-white/10 px-2 text-xs">{list.length}</span>
              </h2>
              <div className="space-y-3">
                {list.length === 0 && <Empty icon={<ChefHat className="size-8" />} title="Nothing here" text={c.key === 'new' ? 'Waiting for customers to order.' : undefined} />}
                {list.map(o => <OrderCard key={o.id} o={o} onMove={move} />)}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function OrderCard({ o, onMove }: { o: Order; onMove: (o: Order, s: OrderStatus) => void }) {
  const next = nextStatus[o.status]
  const ageMin = (Date.now() - new Date(o.createdAt).getTime()) / 60000
  return (
    <article className={cx('rounded-2xl bg-white/[0.04] p-4 ring-1 animate-pop', o.status === 'Pending' ? 'ring-2 ring-amber-400/70' : 'ring-white/10')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-accent px-2.5 py-1 text-sm font-bold text-onaccent">T{o.tableNumber}</span>
            <span className="font-semibold">#{o.id}</span>
            <Badge className={statusMeta[o.status].cls}>{statusMeta[o.status].label}</Badge>
          </div>
          {o.customerName && <div className="mt-1 text-sm text-zinc-400">{o.customerName}</div>}
        </div>
        <div className={cx('text-right text-xs', ageMin > 20 ? 'font-semibold text-rose-400' : 'text-zinc-400')}>{timeAgo(o.createdAt)}</div>
      </div>
      <ul className="mt-3 space-y-1.5">
        {o.items.map(i => (
          <li key={i.id} className="text-sm">
            <span className="font-bold">{i.quantity}×</span> {i.itemName}{i.variantName && <span className="text-zinc-400"> ({i.variantName})</span>}
            {i.note && <div className="ml-5 text-xs text-amber-300">↳ {i.note}</div>}
          </li>
        ))}
      </ul>
      {o.note && <p className="mt-2 rounded-lg bg-amber-400/10 px-3 py-2 text-xs font-medium text-amber-200">Note: {o.note}</p>}
      <div className="mt-3 flex items-center gap-2">
        {next && <Button className="flex-1" variant={o.status === 'Ready' ? 'success' : 'primary'} onClick={() => onMove(o, next)}>{actionLabel[o.status]}</Button>}
        {o.status === 'Pending' && (
          <Button variant="ghost" className="!text-rose-400" onClick={() => confirm(`Cancel order #${o.id}?`) && onMove(o, 'Cancelled')} aria-label="Cancel order">
            <XCircle className="size-4" /> Reject
          </Button>
        )}
      </div>
    </article>
  )
}

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">{icon}{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-zinc-400">{sub}</div>}
    </div>
  )
}
