import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDownRight, ArrowUpRight, Download, Minus } from 'lucide-react'
import { api } from '../lib/api'
import type { SalesKpis, SalesReport } from '../lib/types'
import { hourLabel, money, moneyShort, num } from '../lib/format'
import { Button, Card, cx, errMsg, Input, PageHeader, Spinner, toast } from '../components/ui'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }

const presets = [
  { key: 'today', label: 'Today', range: () => [iso(new Date()), iso(new Date())] },
  { key: '7d', label: '7 days', range: () => [daysAgo(6), iso(new Date())] },
  { key: '30d', label: '30 days', range: () => [daysAgo(29), iso(new Date())] },
  { key: 'month', label: 'This month', range: () => { const d = new Date(); return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(d)] } },
  { key: '90d', label: '90 days', range: () => [daysAgo(89), iso(new Date())] },
] as const

export default function SalesDashboard() {
  const [preset, setPreset] = useState<string>('30d')
  const [[from, to], setRange] = useState<string[]>(presets[2].range())
  const [report, setReport] = useState<SalesReport | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    api.get<SalesReport>(`/api/admin/analytics/sales?from=${from}&to=${to}`)
      .then(setReport).catch(e => toast.error(errMsg(e))).finally(() => setLoading(false))
  }, [from, to])

  const pick = (key: string) => {
    const p = presets.find(x => x.key === key)!
    setPreset(key)
    setRange(p.range())
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Sales dashboard" subtitle="Money figures are from paid bills. Dish popularity is from all orders placed."
        actions={report && <Button variant="secondary" onClick={() => exportCsv(report)}><Download className="size-4" /> Export CSV</Button>} />

      {/* Filters: one row */}
      <div className="flex flex-wrap items-center gap-2">
        {presets.map(p => (
          <button key={p.key} onClick={() => pick(p.key)}
            className={cx('rounded-full px-3.5 py-1.5 text-sm font-medium ring-1', preset === p.key ? 'bg-stone-900 text-white ring-stone-900' : 'bg-white ring-stone-200 hover:bg-stone-50')}>
            {p.label}
          </button>
        ))}
        <div className="flex items-center gap-2 text-sm">
          <Input type="date" aria-label="From" value={from} max={to} className="!w-auto !py-1.5" onChange={e => { setPreset('custom'); setRange([e.target.value, to]) }} />
          <span className="text-stone-400">to</span>
          <Input type="date" aria-label="To" value={to} min={from} className="!w-auto !py-1.5" onChange={e => { setPreset('custom'); setRange([from, e.target.value]) }} />
        </div>
      </div>

      {!report ? <Spinner /> : (
        <div className={cx('space-y-5 transition-opacity', loading && 'opacity-50')}>
          <KpiGrid k={report.kpis} prev={report.previousKpis} />

          <Card>
            <ChartTitle title="Revenue" sub={`per ${report.granularity} · paid bills`} />
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={report.revenueTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--chart-text)', fontSize: 12 }} minTickGap={24} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--chart-text)', fontSize: 12 }} tickFormatter={moneyShort} width={56} />
                  <Tooltip cursor={{ stroke: '#a8a29e', strokeDasharray: '3 3' }} content={<Tip render={(p: { label: string; revenue: number; bills: number }) => <>
                    <div className="font-semibold">{p.label}</div><div>{money(p.revenue, 0)}</div><div className="text-stone-500">{p.bills} bills</div></>} />} />
                  <Area type="monotone" dataKey="revenue" stroke="var(--chart-1)" strokeWidth={2} fill="url(#rev)" activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <ChartTitle title="Most ordered dishes" sub="by quantity" />
              <BarList rows={report.topItems.map(i => ({ label: i.name, sub: i.category, value: i.quantity, display: `${num(i.quantity)} sold`, extra: money(i.revenue, 0) }))} empty="No orders in this period." />
            </Card>
            <Card>
              <ChartTitle title="Sales by category" sub="item value before tax" />
              <BarList rows={report.byCategory.map(c => ({ label: c.category, value: c.revenue, display: money(c.revenue, 0), extra: `${num(c.quantity)} items` }))} empty="No orders in this period." />
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <ChartTitle title="Busiest hours" sub="orders placed per hour" />
              <HourChart data={report.byHour} />
            </Card>
            <Card>
              <ChartTitle title="Busiest days" sub="orders by day of week" />
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byWeekday} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                    <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: 'var(--chart-text)', fontSize: 12 }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--chart-text)', fontSize: 12 }} allowDecimals={false} />
                    <Tooltip cursor={{ fill: '#f5f5f4' }} content={<Tip render={(p: { day: string; orders: number; revenue: number }) => <>
                      <div className="font-semibold">{p.day}</div><div>{num(p.orders)} orders</div><div className="text-stone-500">{money(p.revenue, 0)}</div></>} />} />
                    <Bar dataKey="orders" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card>
              <ChartTitle title="Least ordered" sub="consider promoting or removing" />
              <ul className="space-y-1.5 text-sm">
                {report.leastItems.map(i => <li key={i.menuItemId} className="flex justify-between gap-2"><span className="truncate">{i.name}</span><span className="shrink-0 text-stone-500">{num(i.quantity)} sold</span></li>)}
                {report.neverOrdered.map(i => <li key={`n${i.menuItemId}`} className="flex justify-between gap-2"><span className="truncate">{i.name}</span><span className="shrink-0 font-medium text-red-600">never ordered</span></li>)}
                {!report.leastItems.length && !report.neverOrdered.length && <li className="text-stone-500">Nothing to show.</li>}
              </ul>
            </Card>
            <Card>
              <ChartTitle title="Payment methods" sub="recorded at the counter" />
              <BarList rows={report.byPaymentMethod.map(p => ({ label: p.method === 'Upi' ? 'UPI' : p.method, value: p.amount, display: money(p.amount, 0), extra: `${pct(p.amount, report.kpis.netSales)} · ${p.bills} bills` }))} empty="No paid bills yet." />
            </Card>
            <Card>
              <ChartTitle title="Top tables" sub="by revenue" />
              <BarList rows={report.byTable.slice(0, 8).map(t => ({ label: `Table ${t.tableNumber}`, value: t.revenue, display: money(t.revenue, 0), extra: `${t.bills} bills` }))} empty="No paid bills yet." />
            </Card>
          </div>

          <Card>
            <ChartTitle title="Top customers" sub="in this period" />
            {report.topCustomers.length === 0 ? <p className="text-sm text-stone-500">No repeat customers yet.</p> : (
              <div className="-mx-4 overflow-x-auto sm:-mx-5">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
                    <tr><th className="px-4 py-2 sm:px-5">#</th><th className="px-2 py-2">Customer</th><th className="hidden px-2 py-2 sm:table-cell">Mobile</th><th className="px-2 py-2 text-right">Visits</th><th className="px-4 py-2 text-right sm:px-5">Spent</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {report.topCustomers.map((c, i) => (
                      <tr key={c.customerId}>
                        <td className="px-4 py-2 text-stone-400 sm:px-5">{i + 1}</td>
                        <td className="px-2 py-2 font-medium">{c.name}</td>
                        <td className="hidden px-2 py-2 text-stone-500 sm:table-cell">{c.phone}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{c.visits}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums sm:px-5">{money(c.spent, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}

/* ---------------- pieces ---------------- */

function KpiGrid({ k, prev }: { k: SalesKpis; prev?: SalesKpis | null }) {
  const tiles: { label: string; value: string; cur: number; old?: number; sub?: string; invert?: boolean }[] = [
    { label: 'Net sales', value: money(k.netSales, 0), cur: k.netSales, old: prev?.netSales, sub: `incl. ${money(k.taxCollected, 0)} GST` },
    { label: 'Bills', value: num(k.bills), cur: k.bills, old: prev?.bills, sub: `${num(k.orders)} orders` },
    { label: 'Average bill', value: money(k.averageBill, 0), cur: k.averageBill, old: prev?.averageBill },
    { label: 'Dishes sold', value: num(k.itemsSold), cur: k.itemsSold, old: prev?.itemsSold },
    { label: 'Customers', value: num(k.uniqueCustomers), cur: k.uniqueCustomers, old: prev?.uniqueCustomers, sub: `${num(k.newCustomers)} new · ${num(k.returningCustomers)} returning` },
    { label: 'Discounts given', value: money(k.discounts, 0), cur: k.discounts, old: prev?.discounts, invert: true },
    { label: 'Cancelled orders', value: num(k.cancelledOrders), cur: k.cancelledOrders, old: prev?.cancelledOrders, invert: true },
    { label: 'Service charge', value: money(k.serviceCharges, 0), cur: k.serviceCharges, old: prev?.serviceCharges },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {tiles.map(t => (
        <div key={t.label} className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
          <div className="text-xs font-medium text-stone-500">{t.label}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight">{t.value}</div>
          <Delta cur={t.cur} old={t.old} invert={t.invert} />
          {t.sub && <div className="mt-0.5 text-xs text-stone-500">{t.sub}</div>}
        </div>
      ))}
    </div>
  )
}

function Delta({ cur, old, invert }: { cur: number; old?: number; invert?: boolean }) {
  if (old === undefined) return null
  if (old === 0) return <div className="mt-0.5 text-xs text-stone-400">{cur === 0 ? 'no change' : 'new vs previous period'}</div>
  const change = ((cur - old) / old) * 100
  const flat = Math.abs(change) < 0.5
  const good = invert ? change < 0 : change > 0
  const Icon = flat ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <div className={cx('mt-0.5 inline-flex items-center gap-0.5 text-xs font-semibold', flat ? 'text-stone-500' : good ? 'text-emerald-700' : 'text-red-600')}>
      <Icon className="size-3.5" aria-hidden />{flat ? 'same' : `${Math.abs(change).toFixed(0)}%`}<span className="font-normal text-stone-400">&nbsp;vs previous</span>
    </div>
  )
}

function ChartTitle({ title, sub }: { title: string; sub?: string }) {
  return <div className="mb-3"><h2 className="font-semibold text-stone-900">{title}</h2>{sub && <p className="text-xs text-stone-500">{sub}</p>}</div>
}

/** Ranked horizontal bars as HTML: every bar carries its own text value, so nothing relies on color. */
function BarList({ rows, empty }: { rows: { label: string; sub?: string; value: number; display: string; extra?: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  if (!rows.length) return <p className="text-sm text-stone-500">{empty}</p>
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.label + i} title={`${r.label}: ${r.display}${r.extra ? ` (${r.extra})` : ''}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-stone-800">{r.label}{r.sub && <span className="ml-1.5 text-xs font-normal text-stone-400">{r.sub}</span>}</span>
            <span className="shrink-0 tabular-nums text-stone-800">{r.display}{r.extra && <span className="ml-2 text-xs text-stone-500">{r.extra}</span>}</span>
          </div>
          <div className="h-2 rounded-full bg-stone-100">
            <div className="h-2 rounded-full" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: 'var(--chart-1)' }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function HourChart({ data }: { data: SalesReport['byHour'] }) {
  // Trim to opening hours: first to last hour that had any order.
  const trimmed = useMemo(() => {
    const idx = data.map((d, i) => (d.orders ? i : -1)).filter(i => i >= 0)
    if (!idx.length) return data.slice(10, 23)
    return data.slice(Math.max(0, idx[0] - 1), Math.min(24, idx[idx.length - 1] + 2))
  }, [data])
  const peak = trimmed.reduce((a, b) => (b.orders > a.orders ? b : a), trimmed[0])
  return (
    <>
      {peak?.orders > 0 && <p className="-mt-2 mb-2 text-sm text-stone-600">Peak: <b>{hourLabel(peak.hour)}–{hourLabel((peak.hour + 1) % 24)}</b> with {num(peak.orders)} orders</p>}
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={trimmed} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="hour" tickFormatter={hourLabel} tickLine={false} axisLine={false} tick={{ fill: 'var(--chart-text)', fontSize: 11 }} interval="preserveStartEnd" />
            <YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--chart-text)', fontSize: 12 }} allowDecimals={false} />
            <Tooltip cursor={{ fill: '#f5f5f4' }} content={<Tip render={(p: { hour: number; orders: number; revenue: number }) => <>
              <div className="font-semibold">{hourLabel(p.hour)} – {hourLabel((p.hour + 1) % 24)}</div><div>{num(p.orders)} orders</div><div className="text-stone-500">{money(p.revenue, 0)}</div></>} />} />
            <Bar dataKey="orders" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Tip({ active, payload, render }: { active?: boolean; payload?: { payload: any }[]; render: (p: any) => React.ReactNode }) {
  if (!active || !payload?.length) return null
  return <div className="rounded-xl bg-white px-3 py-2 text-sm shadow-lg ring-1 ring-stone-200">{render(payload[0].payload)}</div>
}

const pct = (a: number, total: number) => (total ? `${Math.round((a / total) * 100)}%` : '0%')

function exportCsv(r: SalesReport) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
  const lines: (string | number)[][] = [
    ['Sales report', `${r.from} to ${r.to}`], [],
    ['Net sales', r.kpis.netSales], ['Bills', r.kpis.bills], ['Average bill', r.kpis.averageBill], ['GST collected', r.kpis.taxCollected],
    ['Discounts', r.kpis.discounts], ['Dishes sold', r.kpis.itemsSold], ['Customers', r.kpis.uniqueCustomers], [],
    ['Revenue by ' + r.granularity, 'Revenue', 'Bills'], ...r.revenueTrend.map(t => [t.label, t.revenue, t.bills]), [],
    ['Dish', 'Category', 'Quantity', 'Revenue'], ...r.topItems.map(i => [i.name, i.category, i.quantity, i.revenue]), [],
    ['Category', 'Quantity', 'Revenue'], ...r.byCategory.map(c => [c.category, c.quantity, c.revenue]), [],
    ['Payment method', 'Bills', 'Amount'], ...r.byPaymentMethod.map(p => [p.method, p.bills, p.amount]),
  ]
  const blob = new Blob(['﻿' + lines.map(l => l.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `sales-${r.from}-to-${r.to}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
