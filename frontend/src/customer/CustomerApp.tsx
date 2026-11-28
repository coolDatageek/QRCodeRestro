import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { BellRing, ChefHat, ChevronRight, ClipboardList, Minus, Plus, Receipt, Search, ShoppingBag, Sparkles, UtensilsCrossed, X } from 'lucide-react'
import { api, ApiError, createHub, customerAuth, type CustomerIdentity } from '../lib/api'
import type { Bill, MenuItem, OrderStatus, PublicMenu } from '../lib/types'
import { money, setCurrency, statusMeta, time } from '../lib/format'
import { Button, cx, errMsg, Field, Input, Modal, Spinner, Textarea, toast, Toggle, VegMark } from '../components/ui'

type CartLine = { key: string; itemId: number; variantId: number | null; name: string; variantName?: string; price: number; qty: number; isVeg: boolean }

const cartKey = (token: string) => `rq.cart.${token}`
function loadCart(token: string): CartLine[] {
  try { return JSON.parse(localStorage.getItem(cartKey(token)) ?? '[]') } catch { return [] }
}
function saveCart(token: string, cart: CartLine[]) {
  try { localStorage.setItem(cartKey(token), JSON.stringify(cart)) } catch { /* ignore */ }
}

export default function CustomerApp() {
  const { token = '' } = useParams()
  const [menu, setMenu] = useState<PublicMenu | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cart, setCart] = useState<CartLine[]>(() => loadCart(token))
  const [bill, setBill] = useState<Bill | null>(null)
  const [view, setView] = useState<'menu' | 'orders'>('menu')
  const [cartOpen, setCartOpen] = useState(false)
  const [identifyOpen, setIdentifyOpen] = useState(false)
  const [picker, setPicker] = useState<MenuItem | null>(null)
  const [customer, setCustomer] = useState<CustomerIdentity | null>(() => customerAuth.get())
  const [placing, setPlacing] = useState(false)
  const [note, setNote] = useState('')
  const hadBill = useRef(false)

  const loadMenu = useCallback(async () => {
    try {
      const m = await api.get<PublicMenu>(`/api/public/tables/${token}/menu`, 'none')
      setCurrency(m.restaurant.currencySymbol)
      setMenu(m)
      document.title = `${m.restaurant.name} · Table ${m.table.number}`
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404
        ? 'This QR code is not valid any more. Please ask the staff for help.'
        : errMsg(e))
    }
  }, [token])

  const loadBill = useCallback(async () => {
    try {
      const b = await api.get<Bill | undefined>(`/api/public/tables/${token}/bill`, 'none')
      if (b) hadBill.current = true
      setBill(b ?? null)
    } catch { /* keep last */ }
  }, [token])

  useEffect(() => { loadMenu(); loadBill() }, [loadMenu, loadBill])
  useEffect(() => saveCart(token, cart), [token, cart])

  // Live updates: order status, bill changes, menu availability.
  useEffect(() => {
    const hub = createHub(false)
    hub.on('orderUpdated', (o: { status: OrderStatus; id: number }) => {
      loadBill()
      if (o.status === 'Ready') toast.success(`Order #${o.id} is ready!`)
    })
    hub.on('tableChanged', () => loadBill())
    hub.on('menuChanged', () => loadMenu())
    hub.onreconnected(() => { hub.invoke('JoinTable', token); loadBill() })
    // Wait for start to settle before stopping, otherwise SignalR logs a negotiation error.
    const started = hub.start().then(() => hub.invoke('JoinTable', token)).catch(() => {})
    return () => { started.finally(() => hub.stop()) }
  }, [token, loadBill, loadMenu])

  const r = menu?.restaurant
  const count = cart.reduce((s, l) => s + l.qty, 0)
  const subtotal = cart.reduce((s, l) => s + l.qty * l.price, 0)
  const tax = r ? Math.round(subtotal * r.taxPercent) / 100 : 0
  const service = r ? Math.round(subtotal * r.serviceChargePercent) / 100 : 0
  const activeOrders = bill?.orders.filter(o => !['Served', 'Cancelled'].includes(o.status)).length ?? 0

  function add(item: MenuItem, variantId: number | null = null, qty = 1) {
    const v = item.variants.find(x => x.id === variantId)
    const key = `${item.id}:${variantId ?? ''}`
    setCart(c => {
      const existing = c.find(l => l.key === key)
      if (existing) return c.map(l => l.key === key ? { ...l, qty: Math.min(50, l.qty + qty) } : l)
      return [...c, { key, itemId: item.id, variantId, name: item.name, variantName: v?.name, price: v?.price ?? item.price, qty, isVeg: item.isVeg }]
    })
  }
  const changeQty = (key: string, delta: number) =>
    setCart(c => c.map(l => l.key === key ? { ...l, qty: l.qty + delta } : l).filter(l => l.qty > 0))

  async function placeOrder(identity = customer) {
    if (!identity) { setIdentifyOpen(true); return }
    setPlacing(true)
    try {
      await api.post('/api/public/orders', {
        tableToken: token,
        note: note.trim() || null,
        items: cart.map(l => ({ menuItemId: l.itemId, variantId: l.variantId, quantity: l.qty })),
      }, 'customer')
      setCart([])
      setNote('')
      setCartOpen(false)
      setView('orders')
      toast.success('Order placed! The kitchen has it.')
      loadBill()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { setCustomer(null); setIdentifyOpen(true) }
      else { toast.error(errMsg(e)); loadMenu() }
    } finally {
      setPlacing(false)
    }
  }

  if (error) return <FullMessage icon={<UtensilsCrossed className="size-10" />} title="Oops" text={error} />
  if (!menu || !r) return <Spinner className="min-h-dvh" />

  return (
    <div className="mx-auto min-h-dvh max-w-2xl bg-stone-50 pb-28">
      {/* Header */}
      <header className="bg-gradient-to-br from-brand-700 to-brand-800 px-4 pb-5 pt-6 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {r.logoUrl
              ? <img src={r.logoUrl} alt="" className="size-12 rounded-xl bg-white object-cover" />
              : <div className="flex size-12 items-center justify-center rounded-xl bg-white/15"><ChefHat className="size-6" /></div>}
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold">{r.name}</h1>
              {r.tagline && <p className="truncate text-sm text-white/80">{r.tagline}</p>}
            </div>
          </div>
          <div className="shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-center">
            <div className="text-[10px] uppercase tracking-wider text-white/75">Table</div>
            <div className="text-lg font-bold leading-none">{menu.table.number}</div>
          </div>
        </div>
        <div className="mt-4 flex gap-2 rounded-xl bg-white/10 p-1">
          {(['menu', 'orders'] as const).map(v => (
            <button key={v} onClick={() => setView(v)}
              className={cx('flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition', view === v ? 'bg-white text-brand-800' : 'text-white/90')}>
              {v === 'menu' ? <><UtensilsCrossed className="size-4" /> Menu</> : <><ClipboardList className="size-4" /> My orders
                {activeOrders > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{activeOrders}</span>}</>}
            </button>
          ))}
        </div>
      </header>

      {!r.isOrderingOpen && (
        <div className="mx-4 mt-4 rounded-xl bg-amber-100 px-4 py-3 text-sm font-medium text-amber-900">
          We're not taking orders right now. You can still browse the menu.
        </div>
      )}

      {view === 'menu'
        ? <MenuView menu={menu} cart={cart} onAdd={(item) => item.variants.length ? setPicker(item) : add(item)} onChange={changeQty} />
        : <OrdersView bill={bill} hadBill={hadBill.current} token={token} customer={customer} onOrderMore={() => setView('menu')} onRefresh={loadBill} />}

      {/* Cart bar */}
      {count > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-2xl px-4 pb-4 pb-safe">
          <button onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-emerald-700 px-5 py-4 text-white shadow-xl shadow-emerald-900/20 active:scale-[.99] animate-pop">
            <span className="flex items-center gap-3 text-left">
              <ShoppingBag className="size-5" />
              <span>
                <span className="block text-xs font-medium text-white/80">{count} item{count > 1 ? 's' : ''}</span>
                <span className="block text-lg font-bold leading-tight">{money(subtotal)} <span className="text-xs font-normal text-white/80">+ taxes</span></span>
              </span>
            </span>
            <span className="flex items-center gap-1 font-semibold">View cart <ChevronRight className="size-5" /></span>
          </button>
        </div>
      )}

      {/* Cart */}
      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title={`Your order · Table ${menu.table.number}`}
        footer={
          <Button size="lg" className="w-full !bg-emerald-700 hover:!bg-emerald-800" loading={placing}
            disabled={!count || !r.isOrderingOpen} onClick={() => placeOrder()}>
            Place order · {money(subtotal + tax + service)}
          </Button>
        }>
        {count === 0 ? <p className="py-6 text-center text-stone-500">Your cart is empty.</p> : (
          <div className="space-y-4">
            <ul className="divide-y divide-stone-100">
              {cart.map(l => (
                <li key={l.key} className="flex items-center gap-3 py-3">
                  <VegMark veg={l.isVeg} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-stone-900">{l.name}</div>
                    <div className="text-sm text-stone-500">{l.variantName ? `${l.variantName} · ` : ''}{money(l.price)}</div>
                  </div>
                  <Stepper qty={l.qty} onMinus={() => changeQty(l.key, -1)} onPlus={() => changeQty(l.key, 1)} />
                  <div className="w-16 text-right font-semibold tabular-nums">{money(l.qty * l.price)}</div>
                </li>
              ))}
            </ul>
            <Field label="Cooking instructions (optional)">
              <Textarea rows={2} maxLength={300} placeholder="e.g. less spicy, no onion" value={note} onChange={e => setNote(e.target.value)} />
            </Field>
            <dl className="space-y-1.5 rounded-xl bg-stone-50 p-4 text-sm">
              <Row k="Item total" v={money(subtotal)} />
              {r.taxPercent > 0 && <Row k={`GST (${r.taxPercent}%)`} v={money(tax)} />}
              {r.serviceChargePercent > 0 && <Row k={`Service charge (${r.serviceChargePercent}%)`} v={money(service)} />}
              <div className="my-1 border-t border-dashed border-stone-300" />
              <Row k="To pay" v={money(subtotal + tax + service)} bold />
            </dl>
            <p className="text-center text-xs text-stone-500">Pay at the counter when you're done. You can keep adding orders.</p>
          </div>
        )}
      </Modal>

      <VariantPicker item={picker} onClose={() => setPicker(null)} onAdd={(id, qty) => { add(picker!, id, qty); setPicker(null) }} />

      <IdentifySheet open={identifyOpen} onClose={() => setIdentifyOpen(false)} onDone={c => {
        setCustomer(c)
        setIdentifyOpen(false)
        placeOrder(c)
      }} />
    </div>
  )
}

/* ---------------- Menu ---------------- */

function MenuView({ menu, cart, onAdd, onChange }:
  { menu: PublicMenu; cart: CartLine[]; onAdd: (i: MenuItem) => void; onChange: (key: string, d: number) => void }) {
  const [q, setQ] = useState('')
  const [vegOnly, setVegOnly] = useState(false)
  const [activeCat, setActiveCat] = useState<number | null>(menu.categories[0]?.id ?? null)

  const cats = useMemo(() => {
    const s = q.trim().toLowerCase()
    return menu.categories
      .map(c => ({ ...c, items: c.items.filter(i => (!vegOnly || i.isVeg) && (!s || i.name.toLowerCase().includes(s) || i.description?.toLowerCase().includes(s))) }))
      .filter(c => c.items.length)
  }, [menu, q, vegOnly])

  const qtyOf = (id: number) => cart.filter(l => l.itemId === id).reduce((s, l) => s + l.qty, 0)

  function jump(id: number) {
    setActiveCat(id)
    document.getElementById(`cat-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div>
      <div className="sticky top-0 z-30 space-y-3 bg-stone-50/95 px-4 pb-2 pt-4 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
            <Input placeholder="Search dishes" value={q} onChange={e => setQ(e.target.value)} className="!pl-9" />
            {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-400" onClick={() => setQ('')} aria-label="Clear"><X className="size-4" /></button>}
          </div>
          <label className="flex shrink-0 items-center gap-2 text-sm font-medium text-stone-700">
            <Toggle checked={vegOnly} onChange={setVegOnly} label="Veg only" /> Veg
          </label>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {cats.map(c => (
            <button key={c.id} onClick={() => jump(c.id)}
              className={cx('shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition',
                activeCat === c.id ? 'bg-stone-900 text-white ring-stone-900' : 'bg-white text-stone-700 ring-stone-200')}>
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {cats.length === 0 && <p className="px-4 py-16 text-center text-stone-500">No dishes match your search.</p>}

      {cats.map(c => (
        <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-32 px-4 pt-5">
          <h2 className="mb-2 text-lg font-bold text-stone-900">{c.name} <span className="text-sm font-normal text-stone-400">({c.items.length})</span></h2>
          <ul className="space-y-3">
            {c.items.map(item => {
              const qty = qtyOf(item.id)
              const singleKey = `${item.id}:`
              return (
                <li key={item.id} className={cx('flex gap-3 rounded-2xl bg-white p-3 ring-1 ring-stone-200', !item.isAvailable && 'opacity-60')}>
                  <div className="min-w-0 flex-1 py-1">
                    <div className="flex items-center gap-2">
                      <VegMark veg={item.isVeg} />
                      {item.isBestseller && <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-700"><Sparkles className="size-3" /> Bestseller</span>}
                    </div>
                    <h3 className="mt-1 font-semibold leading-snug text-stone-900">{item.name}</h3>
                    <div className="mt-0.5 font-semibold text-stone-800">
                      {item.variants.length > 1 && <span className="text-xs font-normal text-stone-500">from </span>}{money(item.price)}
                    </div>
                    {item.description && <p className="mt-1 line-clamp-2 text-sm text-stone-500">{item.description}</p>}
                  </div>
                  <div className="flex w-28 shrink-0 flex-col items-center">
                    {item.imageUrl
                      ? <img src={item.imageUrl} alt={item.name} loading="lazy" className="aspect-square w-28 rounded-xl object-cover" />
                      : <div className="flex aspect-square w-28 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-brand-100 text-brand-700/40"><UtensilsCrossed className="size-8" /></div>}
                    <div className="-mt-4">
                      {!item.isAvailable ? (
                        <span className="rounded-lg bg-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-600 shadow">Sold out</span>
                      ) : qty > 0 && item.variants.length === 0 ? (
                        <Stepper qty={qty} onMinus={() => onChange(singleKey, -1)} onPlus={() => onChange(singleKey, 1)} solid />
                      ) : (
                        <button onClick={() => onAdd(item)}
                          className="rounded-lg bg-white px-6 py-1.5 text-sm font-bold text-emerald-700 shadow-md ring-1 ring-stone-200 active:scale-95">
                          {qty > 0 ? `${qty} added +` : 'ADD'}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

function VariantPicker({ item, onClose, onAdd }: { item: MenuItem | null; onClose: () => void; onAdd: (variantId: number, qty: number) => void }) {
  const [sel, setSel] = useState<number | null>(null)
  const [qty, setQty] = useState(1)
  useEffect(() => { setSel(item?.variants[0]?.id ?? null); setQty(1) }, [item])
  if (!item) return null
  const v = item.variants.find(x => x.id === sel)
  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><VegMark veg={item.isVeg} /> {item.name}</span>}
      footer={
        <div className="flex items-center gap-3">
          <Stepper qty={qty} onMinus={() => setQty(q => Math.max(1, q - 1))} onPlus={() => setQty(q => Math.min(50, q + 1))} />
          <Button size="lg" className="flex-1 !bg-emerald-700" disabled={!sel} onClick={() => sel && onAdd(sel, qty)}>
            Add · {money((v?.price ?? 0) * qty)}
          </Button>
        </div>
      }>
      <p className="mb-3 text-sm font-medium text-stone-600">Choose an option</p>
      <div className="space-y-2">
        {item.variants.map(o => (
          <label key={o.id} className={cx('flex cursor-pointer items-center justify-between rounded-xl px-4 py-3 ring-1',
            sel === o.id ? 'bg-emerald-50 ring-2 ring-emerald-600' : 'ring-stone-200')}>
            <span className="flex items-center gap-3">
              <input type="radio" name="variant" className="accent-emerald-700" checked={sel === o.id} onChange={() => setSel(o.id)} />
              <span className="font-medium">{o.name}</span>
            </span>
            <span className="font-semibold">{money(o.price)}</span>
          </label>
        ))}
      </div>
    </Modal>
  )
}

/* ---------------- Orders / running bill ---------------- */

const progress: OrderStatus[] = ['Pending', 'Accepted', 'Preparing', 'Ready', 'Served']

function OrdersView({ bill, hadBill, token, customer, onOrderMore, onRefresh }:
  { bill: Bill | null; hadBill: boolean; token: string; customer: CustomerIdentity | null; onOrderMore: () => void; onRefresh: () => void }) {
  const [busy, setBusy] = useState<'bill' | 'waiter' | null>(null)

  async function act(kind: 'bill' | 'waiter') {
    setBusy(kind)
    try {
      await api.post(kind === 'bill' ? '/api/public/bill-request' : '/api/public/call-waiter', { tableToken: token }, 'customer')
      toast.success(kind === 'bill' ? 'Bill requested. Staff will bring it shortly.' : 'A waiter is on the way.')
      onRefresh()
    } catch (e) {
      toast.error(errMsg(e))
    } finally {
      setBusy(null)
    }
  }

  if (!bill) {
    return hadBill
      ? <FullMessage icon={<Receipt className="size-10" />} title="Thank you! 🙏" text="Your bill has been settled. We hope you enjoyed your meal." action={<Button onClick={onOrderMore}>Back to menu</Button>} />
      : <FullMessage icon={<ClipboardList className="size-10" />} title="No orders yet" text="Add dishes from the menu and place your order." action={<Button onClick={onOrderMore}>Browse menu</Button>} />
  }

  return (
    <div className="space-y-4 px-4 pt-4">
      {customer && <p className="text-sm text-stone-500">Hi <span className="font-semibold text-stone-800">{customer.name}</span> 👋</p>}

      {bill.orders.slice().reverse().map(o => {
        const step = progress.indexOf(o.status)
        return (
          <div key={o.id} className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
            <div className="flex items-center justify-between">
              <div className="font-semibold">Order #{o.id}</div>
              <div className="text-xs text-stone-500">{time(o.createdAt)}</div>
            </div>
            <div className={cx('mt-1 text-sm font-semibold', o.status === 'Cancelled' ? 'text-red-600' : o.status === 'Ready' ? 'text-emerald-700' : 'text-brand-700')}>
              {statusMeta[o.status].customer}
            </div>
            {o.status !== 'Cancelled' && (
              <div className="mt-2 flex gap-1" aria-hidden>
                {progress.map((s, i) => <div key={s} className={cx('h-1.5 flex-1 rounded-full', i <= step ? 'bg-emerald-600' : 'bg-stone-200')} />)}
              </div>
            )}
            <ul className="mt-3 space-y-1 text-sm">
              {o.items.map(i => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span className="text-stone-700">{i.quantity} × {i.itemName}{i.variantName ? ` (${i.variantName})` : ''}</span>
                  <span className="tabular-nums text-stone-600">{money(i.lineTotal)}</span>
                </li>
              ))}
            </ul>
            {o.note && <p className="mt-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">Note: {o.note}</p>}
          </div>
        )
      })}

      <div className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <div className="mb-2 flex items-center gap-2 font-semibold"><Receipt className="size-4" /> Bill so far</div>
        <dl className="space-y-1.5 text-sm">
          <Row k="Item total" v={money(bill.subtotal)} />
          {bill.taxAmount > 0 && <Row k={`GST (${bill.taxPercent}%)`} v={money(bill.taxAmount)} />}
          {bill.serviceCharge > 0 && <Row k={`Service charge (${bill.serviceChargePercent}%)`} v={money(bill.serviceCharge)} />}
          <div className="my-1 border-t border-dashed border-stone-300" />
          <Row k="Total" v={money(bill.total)} bold />
        </dl>
        {bill.status === 'BillRequested' && (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">Bill requested — please pay at the counter or to the staff.</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" loading={busy === 'waiter'} onClick={() => act('waiter')}><BellRing className="size-4" /> Call waiter</Button>
        <Button variant="secondary" size="lg" loading={busy === 'bill'} disabled={bill.status === 'BillRequested'} onClick={() => act('bill')}>
          <Receipt className="size-4" /> {bill.status === 'BillRequested' ? 'Requested' : 'Get bill'}
        </Button>
      </div>
      <Button size="lg" className="w-full" onClick={onOrderMore}><Plus className="size-4" /> Order more</Button>
    </div>
  )
}

/* ---------------- Identify ---------------- */

function IdentifySheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (c: CustomerIdentity) => void }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const valid = name.trim().length >= 2 && /^[6-9]\d{9}$/.test(phone)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) { setErr('Please enter your name and a valid 10-digit mobile number.'); return }
    setBusy(true)
    setErr(null)
    try {
      const c = await api.post<CustomerIdentity>('/api/public/customers/identify', { name: name.trim(), phone }, 'none')
      customerAuth.set(c)
      onDone(c)
    } catch (e) {
      setErr(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Almost there!">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-stone-600">Tell us who's ordering. We'll remember you on this phone next time.</p>
        <Field label="Your name">
          <Input autoFocus autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Priya" maxLength={120} />
        </Field>
        <Field label="Mobile number">
          <div className="flex">
            <span className="flex items-center rounded-l-xl bg-stone-100 px-3 text-stone-600 ring-1 ring-stone-300">+91</span>
            <Input inputMode="numeric" autoComplete="tel-national" className="!rounded-l-none" value={phone}
              onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98XXXXXXXX" />
          </div>
        </Field>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <Button type="submit" size="lg" className="w-full !bg-emerald-700" loading={busy}>Continue & place order</Button>
      </form>
    </Modal>
  )
}

/* ---------------- bits ---------------- */

function Stepper({ qty, onMinus, onPlus, solid }: { qty: number; onMinus: () => void; onPlus: () => void; solid?: boolean }) {
  return (
    <div className={cx('inline-flex items-center rounded-lg font-bold shadow-sm', solid ? 'bg-emerald-700 text-white shadow-md' : 'bg-white text-emerald-700 ring-1 ring-emerald-600')}>
      <button onClick={onMinus} className="p-2" aria-label="Decrease"><Minus className="size-4" /></button>
      <span className="min-w-6 text-center tabular-nums">{qty}</span>
      <button onClick={onPlus} className="p-2" aria-label="Increase"><Plus className="size-4" /></button>
    </div>
  )
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={cx('flex justify-between', bold ? 'text-base font-bold text-stone-900' : 'text-stone-600')}>
      <dt>{k}</dt><dd className="tabular-nums">{v}</dd>
    </div>
  )
}

function FullMessage({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-8 text-center">
      <div className="mb-4 rounded-full bg-brand-50 p-5 text-brand-700">{icon}</div>
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 max-w-xs text-stone-500">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}
