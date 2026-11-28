import { useEffect, useState } from 'react'
import { Heart, Phone, Search, Users } from 'lucide-react'
import { api } from '../lib/api'
import type { CustomerDetail, CustomerListItem, Paged } from '../lib/types'
import { date, money, num } from '../lib/format'
import { Button, Empty, errMsg, Input, Modal, PageHeader, Select, Spinner, toast } from '../components/ui'
import { BillModal } from './TablesBills'

export default function Customers() {
  const [data, setData] = useState<Paged<CustomerListItem> | null>(null)
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('spent')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number | null>(null)

  useEffect(() => { const t = setTimeout(() => { setSearch(q); setPage(1) }, 300); return () => clearTimeout(t) }, [q])
  useEffect(() => {
    const p = new URLSearchParams({ sort, page: String(page), pageSize: '25' })
    if (search) p.set('search', search)
    api.get<Paged<CustomerListItem>>(`/api/admin/customers?${p}`).then(setData).catch(e => toast.error(errMsg(e)))
  }, [search, sort, page])

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div>
      <PageHeader title="Customers" subtitle={data ? `${num(data.total)} customers have ordered by scanning a QR code` : undefined} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
          <Input className="!pl-9" placeholder="Search name or mobile" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <Select className="sm:!w-56" value={sort} onChange={e => { setSort(e.target.value); setPage(1) }} aria-label="Sort by">
          <option value="spent">Top spenders</option>
          <option value="visits">Most visits</option>
          <option value="recent">Recently visited</option>
          <option value="new">Newest</option>
          <option value="name">Name A–Z</option>
        </Select>
      </div>

      {!data ? <Spinner /> : data.items.length === 0 ? <Empty icon={<Users className="size-8" />} title="No customers found" /> : (
        <div className="overflow-hidden rounded-2xl bg-white/[0.04] ring-1 ring-white/10">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.03] text-left text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 text-right font-semibold">Visits</th>
                <th className="px-4 py-3 text-right font-semibold">Spent</th>
                <th className="hidden px-4 py-3 text-right font-semibold md:table-cell">Avg bill</th>
                <th className="hidden px-4 py-3 text-right font-semibold sm:table-cell">Last visit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {data.items.map(c => (
                <tr key={c.id} className="cursor-pointer hover:bg-white/[0.03]" onClick={() => setSelected(c.id)}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{c.name}</div>
                    <div className="text-xs text-zinc-400">{c.phone}</div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.visitCount}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{money(c.totalSpent, 0)}</td>
                  <td className="hidden px-4 py-3 text-right tabular-nums md:table-cell">{c.visitCount ? money(c.totalSpent / c.visitCount, 0) : '—'}</td>
                  <td className="hidden px-4 py-3 text-right text-zinc-400 sm:table-cell">{c.lastVisitAt ? date(c.lastVisitAt) : '—'}</td>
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

      {selected && <CustomerModal id={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function CustomerModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [d, setD] = useState<CustomerDetail | null>(null)
  const [bill, setBill] = useState<number | null>(null)
  useEffect(() => { api.get<CustomerDetail>(`/api/admin/customers/${id}`).then(setD).catch(e => toast.error(errMsg(e))) }, [id])

  if (bill) return <BillModal sessionId={bill} onClose={() => setBill(null)} />
  return (
    <Modal open onClose={onClose} wide title={d?.customer.name ?? 'Customer'}>
      {!d ? <Spinner /> : (
        <div className="space-y-5">
          <a href={`tel:${d.customer.phone}`} className="inline-flex items-center gap-2 text-sm font-medium text-violet-300"><Phone className="size-4" /> {d.customer.phone}</a>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Mini label="Visits" value={String(d.customer.visitCount)} />
            <Mini label="Total spent" value={money(d.customer.totalSpent, 0)} />
            <Mini label="Average bill" value={money(d.averageBill, 0)} />
            <Mini label="Customer since" value={date(d.customer.createdAt)} />
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <h3 className="mb-2 flex items-center gap-2 font-semibold"><Heart className="size-4 text-violet-300" /> Favourite dishes</h3>
              {d.favourites.length === 0 ? <p className="text-sm text-zinc-400">No orders yet.</p> : (
                <ol className="space-y-1.5 text-sm">
                  {d.favourites.map((f, i) => (
                    <li key={f.menuItemId} className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-3 py-2">
                      <span><span className="mr-2 text-zinc-500">{i + 1}.</span>{f.name}</span>
                      <span className="text-zinc-400">ordered {f.quantity}×</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div>
              <h3 className="mb-2 font-semibold">Visits</h3>
              <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
                {d.visits.map(v => (
                  <li key={v.sessionId}>
                    <button onClick={() => setBill(v.sessionId)} className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left ring-1 ring-white/10 hover:bg-white/[0.03]">
                      <span>{date(v.openedAt)} · Table {v.tableNumber}{v.status !== 'Closed' && <span className="ml-1 text-violet-300">(now)</span>}</span>
                      <span className="font-semibold tabular-nums">{v.status === 'Closed' ? money(v.total, 0) : '—'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl bg-white/[0.03] p-3"><div className="text-xs text-zinc-400">{label}</div><div className="font-bold tabular-nums">{value}</div></div>
)
