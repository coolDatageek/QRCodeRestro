import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  BellRing, CalendarClock, Check, ChefHat, ChevronRight, ClipboardList, Clock, Flame, Gift, Minus, Plus, Receipt, Search,
  ShoppingBag, Sparkles, Tag, UtensilsCrossed, X,
} from 'lucide-react'
import { api, ApiError, createHub, customerAuth, type CustomerIdentity } from '../lib/api'
import type { Bill, BillPaymentStatus, MenuItem, MyBill, Offer, OrderStatus, PublicMenu } from '../lib/types'
import { chime, date, money, setCurrency, statusMeta, time, unlockAudio } from '../lib/format'
import { Button, cx, errMsg, Field, Input, Modal, Textarea, toast, Toggle, VegMark } from '../components/ui'
import { ThemeToggle } from '../components/ThemeToggle'

type CartLine = { key: string; itemId: number; variantId: number | null; offerId?: number; name: string; variantName?: string; price: number; qty: number; isVeg: boolean; imageUrl?: string | null }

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
  // Remember the tab (e.g. after opening the bill page and coming back).
  const [view, setViewState] = useState<'menu' | 'orders'>(() => {
    try { return sessionStorage.getItem(`rq.view.${token}`) === 'orders' ? 'orders' : 'menu' } catch { return 'menu' }
  })
  const setView = useCallback((v: 'menu' | 'orders') => {
    setViewState(v)
    try { sessionStorage.setItem(`rq.view.${token}`, v) } catch { /* ignore */ }
  }, [token])
  const [cartOpen, setCartOpen] = useState(false)
  const [identifyOpen, setIdentifyOpen] = useState(false)
  const [detail, setDetail] = useState<MenuItem | null>(null)
  const [customer, setCustomer] = useState<CustomerIdentity | null>(() => customerAuth.get())
  const [placing, setPlacing] = useState(false)
  const [note, setNote] = useState('')
  const [ready, setReady] = useState<{ id: number; status: OrderStatus } | null>(null)
  // Survives coming back from the bill page, so a bill settled meanwhile still shows "Thank you".
  const hadBill = useRef((() => { try { return sessionStorage.getItem(`rq.hadBill.${token}`) === '1' } catch { return false } })())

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
      if (!b && hadBill.current) {
        // The bill was just settled by the staff: show the thank-you screen with the bill.
        setView('orders')
        toast.success('Bill settled. Your bill is ready to view.')
      }
      if (b) { hadBill.current = true; try { sessionStorage.setItem(`rq.hadBill.${token}`, '1') } catch { /* ignore */ } }
      setBill(b ?? null)
    } catch { /* keep last */ }
  }, [token, setView])

  useEffect(() => { loadMenu(); loadBill() }, [loadMenu, loadBill])
  useEffect(() => saveCart(token, cart), [token, cart])
  // Unlock sound on the first tap so the "order ready" chime can play later.
  useEffect(() => {
    const unlock = () => { unlockAudio(); window.removeEventListener('pointerdown', unlock) }
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  // Live updates: order status, bill changes, menu availability.
  useEffect(() => {
    const hub = createHub(false)
    hub.on('orderUpdated', (o: { status: OrderStatus; id: number }) => {
      loadBill()
      if (o.status === 'Ready' || o.status === 'Served') notifyCustomer(o.id, o.status, setReady)
    })
    hub.on('tableChanged', () => loadBill())
    hub.on('menuChanged', () => loadMenu())
    hub.on('kitchenChanged', (k: { isOpen: boolean; message?: string | null }) => {
      loadMenu()
      if (k.isOpen) toast.success('The kitchen is open — you can order now!')
      else toast.info(k.message || 'The kitchen is closed for now.')
    })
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
      return [...c, { key, itemId: item.id, variantId, name: item.name, variantName: v?.name, price: v?.price ?? item.price, qty, isVeg: item.isVeg, imageUrl: item.imageUrl }]
    })
  }
  function addOffer(o: Offer) {
    if (!o.isOrderable || !o.price) return
    const key = `offer:${o.id}`
    setCart(c => c.some(l => l.key === key)
      ? c.map(l => l.key === key ? { ...l, qty: Math.min(50, l.qty + 1) } : l)
      : [...c, { key, itemId: 0, variantId: null, offerId: o.id, name: o.title, variantName: 'Combo', price: o.price!, qty: 1, isVeg: o.isVeg, imageUrl: o.imageUrl }])
    toast.success(`Added ${o.title}`)
  }
  const changeQty = (key: string, delta: number) =>
    setCart(c => c.map(l => l.key === key ? { ...l, qty: l.qty + delta } : l).filter(l => l.qty > 0))

  async function placeOrder(identity = customer) {
    if (!identity) { setIdentifyOpen(true); return }
    askNotificationPermission() // must run inside the tap, before any await
    setPlacing(true)
    try {
      await api.post('/api/public/orders', {
        tableToken: token,
        note: note.trim() || null,
        items: cart.map(l => l.offerId
          ? { offerId: l.offerId, quantity: l.qty }
          : { menuItemId: l.itemId, variantId: l.variantId, quantity: l.qty }),
      }, 'customer')
      setCart([])
      setNote('')
      setCartOpen(false)
      setView('orders')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      toast.success('Order placed! The kitchen has it.')
      loadBill()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { setCustomer(null); setIdentifyOpen(true) }
      else { toast.error(errMsg(e)); loadMenu() }
    } finally {
      setPlacing(false)
    }
  }

  if (error) return <div className="aurora min-h-dvh"><FullMessage icon={<UtensilsCrossed className="size-9" />} title="Oops" text={error} /></div>
  if (!menu || !r) return <MenuSkeleton />

  return (
    <div className="aurora min-h-dvh">
      <div className="mx-auto max-w-2xl pb-32">
        {/* Hero */}
        <header className="relative h-64 overflow-hidden sm:h-72 sm:rounded-b-[2rem]">
          {r.coverImageUrl
            ? <img src={r.coverImageUrl} alt="" className="absolute inset-0 size-full object-cover" />
            : <div className="absolute inset-0 bg-accent opacity-60" />}
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-ink" />
          <div className="relative flex h-full flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              {r.logoUrl
                ? <img src={r.logoUrl} alt="" className="size-11 rounded-2xl object-cover ring-1 ring-white/20" />
                : <div className="glass flex size-11 items-center justify-center rounded-2xl"><ChefHat className="size-5" /></div>}
              <div className="flex items-center gap-2">
                <div className="glass flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold">
                  <span className="size-2 rounded-full bg-emerald-400 pulse-ring" /> Table {menu.table.number}
                </div>
                <ThemeToggle />
              </div>
            </div>
            <div className="animate-fadeup">
              <h1 className="text-3xl font-extrabold text-onaccent drop-shadow sm:text-4xl">{r.name}</h1>
              {r.tagline && <p className="mt-1 text-[15px] text-onaccent/90 drop-shadow">{r.tagline}</p>}
              <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
                <span className="glass rounded-full px-2.5 py-1">🍽️ Dine-in</span>
                <span className="glass rounded-full px-2.5 py-1">{r.isOrderingOpen ? '🟢 Taking orders' : '🔴 Kitchen closed'}</span>
                {r.taxPercent > 0 && <span className="glass rounded-full px-2.5 py-1">GST {r.taxPercent}%</span>}
              </div>
            </div>
          </div>
        </header>

        {/* Menu / My orders switch */}
        <div className="px-4 pt-4">
          <div className="glass flex gap-1 rounded-2xl p-1">
            {(['menu', 'orders'] as const).map(v => (
              <button key={v} onClick={() => setView(v)}
                className={cx('flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition',
                  view === v ? 'bg-accent text-onaccent glow' : 'text-zinc-400 hover:text-white')}>
                {v === 'menu' ? <><UtensilsCrossed className="size-4" /> Menu</> : <><ClipboardList className="size-4" /> My orders
                  {activeOrders > 0 && <span className="rounded-full bg-onaccent px-1.5 text-xs font-bold text-violet-700">{activeOrders}</span>}</>}
              </button>
            ))}
          </div>
        </div>

        {!r.isOrderingOpen && (
          <div className="mx-4 mt-4 flex items-start gap-3 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3.5">
            <span className="text-xl">🍳</span>
            <div>
              <div className="font-bold text-rose-200">Kitchen closed</div>
              <div className="text-sm text-rose-200/80">{r.closedMessage || "We're not taking orders right now. You can still browse the menu."}</div>
            </div>
          </div>
        )}

        {view === 'menu'
          ? <MenuView menu={menu} cart={cart} onOpen={setDetail} onQuickAdd={i => (i.variants.length ? setDetail(i) : add(i))} onChange={changeQty} onAddOffer={addOffer} canOrder={r.isOrderingOpen} />
          : <OrdersView bill={bill} hadBill={hadBill.current} token={token} customer={customer} onOrderMore={() => setView('menu')} onRefresh={loadBill} />}
      </div>

      {/* Floating cart bar */}
      {count > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-2xl px-4 pb-4 pb-safe">
          <button onClick={() => setCartOpen(true)}
            className="bg-accent glow flex w-full items-center justify-between rounded-2xl px-4 py-3.5 text-onaccent active:scale-[.99] animate-pop">
            <span className="flex items-center gap-3 text-left">
              <span className="relative flex size-10 items-center justify-center rounded-xl bg-white/20">
                <ShoppingBag className="size-5" />
                <span className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-onaccent text-[11px] font-bold text-violet-700">{count}</span>
              </span>
              <span>
                <span className="block text-lg font-bold leading-tight">{money(subtotal)}</span>
                <span className="block text-xs text-white/80">plus taxes</span>
              </span>
            </span>
            <span className="flex items-center gap-1 font-semibold">View cart <ChevronRight className="size-5" /></span>
          </button>
        </div>
      )}

      {/* Cart */}
      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title={<span className="flex items-center gap-2"><ShoppingBag className="size-5 text-violet-300" /> Your order · Table {menu.table.number}</span>}
        footer={
          <Button size="lg" className="w-full" loading={placing} disabled={!count || !r.isOrderingOpen} onClick={() => placeOrder()}>
            Place order · {money(subtotal + tax + service)}
          </Button>
        }>
        {count === 0 ? <p className="py-8 text-center text-zinc-400">Your cart is empty.</p> : (
          <div className="space-y-5">
            <ul className="space-y-3">
              {cart.map(l => (
                <li key={l.key} className="flex items-center gap-3">
                  <Thumb src={l.imageUrl} className="size-14 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5"><VegMark veg={l.isVeg} /><span className="truncate font-semibold text-onaccent">{l.name}</span></div>
                    <div className="text-sm text-zinc-400">{l.variantName ? `${l.variantName} · ` : ''}{money(l.price)}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Stepper qty={l.qty} onMinus={() => changeQty(l.key, -1)} onPlus={() => changeQty(l.key, 1)} />
                    <span className="text-sm font-semibold tabular-nums">{money(l.qty * l.price)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <Field label="Cooking instructions (optional)">
              <Textarea rows={2} maxLength={300} placeholder="e.g. less spicy, no onion" value={note} onChange={e => setNote(e.target.value)} />
            </Field>
            <BillSummary rows={[
              ['Item total', money(subtotal)],
              ...(r.taxPercent > 0 ? [[`GST (${r.taxPercent}%)`, money(tax)] as [string, string]] : []),
              ...(r.serviceChargePercent > 0 ? [[`Service charge (${r.serviceChargePercent}%)`, money(service)] as [string, string]] : []),
            ]} total={['To pay', money(subtotal + tax + service)]} />
            <p className="text-center text-xs text-zinc-500">Pay at the counter when you're done. You can keep adding orders.</p>
          </div>
        )}
      </Modal>

      <DishSheet item={detail} canOrder={r.isOrderingOpen} onClose={() => setDetail(null)}
        onAdd={(id, qty) => { add(detail!, id, qty); setDetail(null); toast.success(`Added ${detail!.name}`) }} />

      <Modal open={!!ready} onClose={() => setReady(null)}>
        {ready && (
          <div className="flex flex-col items-center py-4 text-center animate-pop">
            <div className="bg-accent glow mb-4 rounded-full p-5 text-onaccent"><BellRing className="size-10" /></div>
            <h2 className="text-2xl font-bold text-white">{ready.status === 'Ready' ? 'Your food is ready! 🍽️' : 'Order served — enjoy! 😋'}</h2>
            <p className="mt-2 text-zinc-400">{ready.status === 'Ready' ? `Order #${ready.id} is ready and on its way to your table.` : `Order #${ready.id} has been completed.`}</p>
            <Button size="lg" className="mt-6 w-full" onClick={() => { setReady(null); setView('orders') }}>See my order</Button>
          </div>
        )}
      </Modal>

      <IdentifySheet open={identifyOpen} onClose={() => setIdentifyOpen(false)} onDone={c => {
        setCustomer(c)
        setIdentifyOpen(false)
        placeOrder(c)
      }} />
    </div>
  )
}

/* ---------------- Menu ---------------- */

function MenuView({ menu, cart, onOpen, onQuickAdd, onChange, onAddOffer, canOrder }:
  { menu: PublicMenu; cart: CartLine[]; onOpen: (i: MenuItem) => void; onQuickAdd: (i: MenuItem) => void; onChange: (key: string, d: number) => void; onAddOffer: (o: Offer) => void; canOrder: boolean }) {
  const [q, setQ] = useState('')
  const [vegOnly, setVegOnly] = useState(false)
  const [activeCat, setActiveCat] = useState<number | null>(menu.categories[0]?.id ?? null)
  const pillsRef = useRef<HTMLDivElement>(null)

  const cats = useMemo(() => {
    const s = q.trim().toLowerCase()
    return menu.categories
      .map(c => ({ ...c, items: c.items.filter(i => (!vegOnly || i.isVeg) && (!s || i.name.toLowerCase().includes(s) || i.description?.toLowerCase().includes(s))) }))
      .filter(c => c.items.length)
  }, [menu, q, vegOnly])

  const popular = useMemo(() => menu.categories.flatMap(c => c.items).filter(i => i.isBestseller && i.isAvailable && (!vegOnly || i.isVeg)), [menu, vegOnly])
  const qtyOf = (id: number) => cart.filter(l => l.itemId === id).reduce((s, l) => s + l.qty, 0)

  // Highlight the category currently on screen.
  useEffect(() => {
    const obs = new IntersectionObserver(entries => {
      const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (visible) setActiveCat(Number(visible.target.id.slice(4)))
    }, { rootMargin: '-150px 0px -60% 0px' })
    document.querySelectorAll('section[id^="cat-"]').forEach(el => obs.observe(el))
    return () => obs.disconnect()
  }, [cats])

  useEffect(() => {
    pillsRef.current?.querySelector(`[data-cat="${activeCat}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [activeCat])

  function jump(id: number) {
    setActiveCat(id)
    document.getElementById(`cat-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div>
      <div className="sticky top-0 z-30 space-y-3 bg-ink/80 px-4 pb-3 pt-4 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
            <Input placeholder="Search for dishes" value={q} onChange={e => setQ(e.target.value)} className="!rounded-2xl !pl-10" />
            {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400" onClick={() => setQ('')} aria-label="Clear"><X className="size-4" /></button>}
          </div>
          <label className="glass flex shrink-0 items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold text-zinc-200">
            <VegMark veg /> <Toggle checked={vegOnly} onChange={setVegOnly} label="Veg only" />
          </label>
        </div>
        <div ref={pillsRef} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {cats.map(c => (
            <button key={c.id} data-cat={c.id} onClick={() => jump(c.id)}
              className={cx('shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition',
                activeCat === c.id ? 'bg-accent text-onaccent glow' : 'glass text-zinc-300 hover:text-white')}>
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Combos & deals */}
      {!q && menu.offers.length > 0 && (
        <section className="pt-3">
          <h2 className="flex items-center gap-2 px-4 text-lg font-bold text-white"><Gift className="size-5 text-fuchsia-400" /> Combos & deals</h2>
          <div className="no-scrollbar mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {menu.offers.filter(o => !vegOnly || o.kind === 'Deal' || o.isVeg).map(o => (
              <OfferCard key={o.id} offer={o} inCart={cart.find(l => l.offerId === o.id)?.qty ?? 0} onAdd={() => onAddOffer(o)} canOrder={canOrder} />
            ))}
          </div>
        </section>
      )}

      {/* Popular row */}
      {!q && popular.length > 0 && (
        <section className="pt-3">
          <h2 className="flex items-center gap-2 px-4 text-lg font-bold text-white"><Flame className="size-5 text-orange-400" /> Popular right now</h2>
          <div className="no-scrollbar mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {popular.map(item => (
              <button key={item.id} onClick={() => onOpen(item)} className="glass glass-hover w-40 shrink-0 snap-start overflow-hidden rounded-3xl text-left">
                <div className="relative">
                  <Thumb src={item.imageUrl} className="aspect-[4/3] w-full" />
                  <div className="absolute left-2 top-2"><VegMark veg={item.isVeg} /></div>
                </div>
                <div className="p-3">
                  <div className="line-clamp-1 font-semibold text-white">{item.name}</div>
                  <div className="mt-1 flex items-center justify-between">
                    <span className="text-sm font-bold text-accent">{money(item.price)}</span>
                    {canOrder && (
                      <span onClick={e => { e.stopPropagation(); onQuickAdd(item) }}
                        className="flex size-7 items-center justify-center rounded-full bg-accent text-onaccent glow" role="button" aria-label={`Add ${item.name}`}>
                        <Plus className="size-4" />
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {cats.length === 0 && <p className="px-4 py-16 text-center text-zinc-400">No dishes match your search.</p>}

      {cats.map(c => (
        <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-36 px-4 pt-7">
          <h2 className="mb-3 flex items-baseline gap-2 text-xl font-bold text-white">{c.name} <span className="text-sm font-medium text-zinc-500">{c.items.length} items</span></h2>
          <ul className="space-y-3">
            {c.items.map(item => {
              const qty = qtyOf(item.id)
              const singleKey = `${item.id}:`
              return (
                <li key={item.id}>
                  <div onClick={() => onOpen(item)} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && onOpen(item)}
                    className={cx('glass glass-hover flex cursor-pointer gap-4 rounded-3xl p-3.5', !item.isAvailable && 'opacity-50')}>
                    <div className="min-w-0 flex-1 py-0.5">
                      <div className="flex items-center gap-2">
                        <VegMark veg={item.isVeg} />
                        {item.isBestseller && <span className="inline-flex items-center gap-1 rounded-full bg-orange-400/15 px-2 py-0.5 text-[11px] font-bold text-orange-300"><Sparkles className="size-3" /> Bestseller</span>}
                      </div>
                      <h3 className="mt-1.5 text-[17px] font-bold leading-snug text-white">{item.name}</h3>
                      <div className="mt-1 font-semibold text-zinc-200">
                        {item.variants.length > 1 && <span className="text-xs font-normal text-zinc-500">from </span>}{money(item.price)}
                      </div>
                      {item.description && <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-zinc-400">{item.description}</p>}
                    </div>
                    <div className="relative w-32 shrink-0 pb-4">
                      <Thumb src={item.imageUrl} className="aspect-square w-32 rounded-2xl" />
                      <div className="absolute inset-x-0 bottom-0 flex justify-center" onClick={e => e.stopPropagation()}>
                        {!item.isAvailable ? (
                          <span className="glass-strong rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-300">Sold out</span>
                        ) : !canOrder ? (
                          <span className="glass-strong rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-400">Closed</span>
                        ) : qty > 0 && item.variants.length === 0 ? (
                          <Stepper qty={qty} onMinus={() => onChange(singleKey, -1)} onPlus={() => onChange(singleKey, 1)} solid />
                        ) : (
                          <button onClick={() => onQuickAdd(item)}
                            className="glass-strong rounded-xl px-6 py-1.5 text-sm font-extrabold text-emerald-300 shadow-lg shadow-black/40 ring-1 ring-emerald-400/40 active:scale-95">
                            {qty > 0 ? `${qty} · ADD` : 'ADD'}
                            {item.variants.length > 0 && <span className="ml-0.5 align-super text-[10px]">+</span>}
                          </button>
                        )}
                      </div>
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

function OfferCard({ offer: o, inCart, onAdd, canOrder }: { offer: Offer; inCart: number; onAdd: () => void; canOrder: boolean }) {
  const upcoming = o.state === 'Upcoming'
  const save = o.price && o.originalPrice > o.price ? o.originalPrice - o.price : 0
  return (
    <div className={cx('glass relative flex w-72 shrink-0 snap-start flex-col overflow-hidden rounded-3xl', upcoming && 'opacity-90')}>
      <div className="relative h-36">
        {o.imageUrl ? <img src={o.imageUrl} alt="" loading="lazy" className="size-full object-cover" /> : <div className="bg-accent size-full opacity-70" />}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <span className="bg-accent rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-onaccent">{o.kind === 'Combo' ? 'Combo' : 'Deal'}</span>
          {o.badge && <span className="rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold text-onaccent backdrop-blur">{o.badge}</span>}
        </div>
        {upcoming && o.startsAt && (
          <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-black">
            <CalendarClock className="size-3.5" /> Coming {new Date(o.startsAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
          </span>
        )}
        <h3 className="absolute inset-x-3 bottom-2.5 line-clamp-1 text-lg font-bold text-onaccent drop-shadow">{o.title}</h3>
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        {o.kind === 'Combo' && o.items.length > 0
          ? <p className="line-clamp-2 text-sm text-zinc-400">{o.items.map(i => `${i.quantity}× ${i.name}${i.variantName ? ` (${i.variantName})` : ''}`).join(' · ')}</p>
          : o.description && <p className="line-clamp-2 text-sm text-zinc-400">{o.description}</p>}
        {o.endsAt && !upcoming && <p className="mt-1 text-xs text-zinc-500">Till {new Date(o.endsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>}
        <div className="mt-auto flex items-end justify-between pt-3">
          {o.kind === 'Combo' && o.price ? (
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-extrabold text-white">{money(o.price)}</span>
                {save > 0 && <span className="text-sm text-zinc-500 line-through">{money(o.originalPrice)}</span>}
              </div>
              {save > 0 && <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300"><Tag className="size-3" /> Save {money(save)}</span>}
            </div>
          ) : <span className="text-sm font-semibold text-violet-300">{upcoming ? 'Coming soon' : 'Ask our staff'}</span>}
          {o.kind === 'Combo' && (
            o.isOrderable && canOrder
              ? <button onClick={onAdd} className="bg-accent glow rounded-xl px-4 py-2 text-sm font-bold text-onaccent active:scale-95">{inCart ? `${inCart} added +` : 'ADD'}</button>
              : <span className="rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-400">{upcoming ? 'Not yet' : !canOrder ? 'Closed' : 'Unavailable'}</span>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---------------- Notifications ---------------- */

function askNotificationPermission() {
  try {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
  } catch { /* not supported */ }
}

/** Ready/served alert: in-page popup, sound and vibration, plus a system notification when the browser allows it. */
function notifyCustomer(orderId: number, status: OrderStatus, show: (v: { id: number; status: OrderStatus }) => void) {
  show({ id: orderId, status })
  chime()
  try { navigator.vibrate?.([200, 100, 200, 100, 300]) } catch { /* unsupported */ }
  const title = status === 'Ready' ? 'Your food is ready! 🍽️' : 'Order served — enjoy! 😋'
  const body = status === 'Ready' ? `Order #${orderId} is on its way to your table.` : `Order #${orderId} has been completed.`
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: '/favicon.svg', tag: `order-${orderId}` })
  } catch { /* some mobile browsers only allow notifications from a service worker */ }
  const original = document.title
  if (document.hidden) {
    document.title = `🔔 ${title}`
    const restore = () => { document.title = original; document.removeEventListener('visibilitychange', restore) }
    document.addEventListener('visibilitychange', restore)
  }
}

/** Dish detail: big photo, description, options, quantity. */
function DishSheet({ item, onClose, onAdd, canOrder }: { item: MenuItem | null; onClose: () => void; onAdd: (variantId: number | null, qty: number) => void; canOrder: boolean }) {
  const [sel, setSel] = useState<number | null>(null)
  const [qty, setQty] = useState(1)
  useEffect(() => { setSel(item?.variants[0]?.id ?? null); setQty(1) }, [item])
  if (!item) return null
  const v = item.variants.find(x => x.id === sel)
  const price = v?.price ?? item.price
  return (
    <Modal open onClose={onClose}
      footer={!canOrder ? <p className="text-center font-semibold text-rose-300">🍳 Kitchen closed — ordering is paused</p> : item.isAvailable ? (
        <div className="flex items-center gap-3">
          <Stepper qty={qty} onMinus={() => setQty(q => Math.max(1, q - 1))} onPlus={() => setQty(q => Math.min(50, q + 1))} big />
          <Button size="lg" className="flex-1" disabled={item.variants.length > 0 && !sel} onClick={() => onAdd(item.variants.length ? sel : null, qty)}>
            Add item · {money(price * qty)}
          </Button>
        </div>
      ) : <p className="text-center font-semibold text-zinc-400">Currently sold out</p>}>
      <div className="-mx-5 -mt-4">
        <div className="relative">
          <Thumb src={item.imageUrl} className="aspect-[16/10] w-full" big />
          <div className="absolute inset-0 bg-gradient-to-t from-panel via-transparent to-transparent" />
          <button onClick={onClose} className="absolute right-3 top-3 rounded-full bg-black/50 p-2 text-onaccent backdrop-blur" aria-label="Close"><X className="size-5" /></button>
        </div>
      </div>
      <div className="-mt-6 relative space-y-3">
        <div className="flex items-center gap-2">
          <VegMark veg={item.isVeg} />
          {item.isBestseller && <span className="inline-flex items-center gap-1 rounded-full bg-orange-400/15 px-2 py-0.5 text-[11px] font-bold text-orange-300"><Sparkles className="size-3" /> Bestseller</span>}
        </div>
        <h2 className="text-2xl font-bold text-white">{item.name}</h2>
        <div className="text-lg font-bold text-accent">{money(price)}</div>
        {item.description && <p className="leading-relaxed text-zinc-400">{item.description}</p>}
        {item.variants.length > 0 && (
          <div className="pt-2">
            <p className="mb-2 text-sm font-semibold text-zinc-300">Choose an option</p>
            <div className="space-y-2">
              {item.variants.map(o => (
                <label key={o.id} className={cx('flex cursor-pointer items-center justify-between rounded-2xl border px-4 py-3 transition',
                  sel === o.id ? 'border-violet-400/60 bg-violet-500/10 ring-accent' : 'border-white/10 bg-white/[0.03]')}>
                  <span className="flex items-center gap-3">
                    <span className={cx('flex size-5 items-center justify-center rounded-full border-2', sel === o.id ? 'border-violet-400 bg-violet-500' : 'border-zinc-500')}>
                      {sel === o.id && <Check className="size-3 text-white" strokeWidth={3} />}
                    </span>
                    <input type="radio" name="variant" className="sr-only" checked={sel === o.id} onChange={() => setSel(o.id)} />
                    <span className="font-medium text-white">{o.name}</span>
                  </span>
                  <span className="font-semibold text-zinc-200">{money(o.price)}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

/* ---------------- Orders / running bill ---------------- */

const progress: { s: OrderStatus; label: string }[] = [
  { s: 'Pending', label: 'Placed' }, { s: 'Accepted', label: 'Accepted' }, { s: 'Preparing', label: 'Cooking' },
  { s: 'Ready', label: 'Ready' }, { s: 'Served', label: 'Served' },
]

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
    return (
      <>
        {hadBill
          ? <FullMessage icon={<Receipt className="size-9" />} title="Thank you! 🙏" text="Your bill has been settled. We hope you enjoyed your meal."
              action={<div className="flex flex-col gap-2"><LatestBillButton customer={customer} /><Button variant="secondary" onClick={onOrderMore}>Back to menu</Button></div>} />
          : <FullMessage icon={<ClipboardList className="size-9" />} title="No orders yet" text="Add dishes from the menu and place your order." action={<Button onClick={onOrderMore}>Browse menu</Button>} />}
        <div className="px-4"><MyBills customer={customer} refreshKey={String(hadBill)} /></div>
      </>
    )
  }

  return (
    <div className="space-y-4 px-4 pt-5">
      {customer && <p className="text-zinc-400">Hi <span className="font-semibold text-white">{customer.name}</span> 👋 here's your table's order.</p>}

      {bill.orders.slice().reverse().map((o, idx) => {
        const step = progress.findIndex(p => p.s === o.status)
        return (
          <div key={o.id} className="glass rounded-3xl p-4 animate-fadeup" style={{ animationDelay: `${idx * 60}ms` }}>
            <div className="flex items-center justify-between">
              <div className="font-bold text-white">Order #{o.id}</div>
              <div className="flex items-center gap-1 text-xs text-zinc-500"><Clock className="size-3.5" />{time(o.createdAt)}</div>
            </div>
            <div className={cx('mt-0.5 text-sm font-semibold', o.status === 'Cancelled' ? 'text-rose-400' : o.status === 'Ready' ? 'text-emerald-300' : 'text-violet-300')}>
              {statusMeta[o.status].customer}
            </div>
            {o.status !== 'Cancelled' && (
              <div className="mt-4 flex items-start" aria-label={`Status: ${statusMeta[o.status].customer}`}>
                {progress.map((p, i) => (
                  <div key={p.s} className="flex flex-1 flex-col items-center">
                    <div className="flex w-full items-center">
                      <div className={cx('h-0.5 flex-1', i === 0 ? 'invisible' : i <= step ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500' : 'bg-white/10')} />
                      <div className={cx('flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                        i < step ? 'bg-violet-500 text-onaccent' : i === step ? 'bg-accent text-onaccent glow' : 'bg-white/10 text-zinc-500')}>
                        {i < step ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                      </div>
                      <div className={cx('h-0.5 flex-1', i === progress.length - 1 ? 'invisible' : i < step ? 'bg-gradient-to-r from-fuchsia-500 to-violet-500' : 'bg-white/10')} />
                    </div>
                    <span className={cx('mt-1.5 text-[11px] font-medium', i <= step ? 'text-zinc-200' : 'text-zinc-500')}>{p.label}</span>
                  </div>
                ))}
              </div>
            )}
            <ul className="mt-4 space-y-1.5 border-t border-white/[0.06] pt-3 text-sm">
              {o.items.map(i => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span className="text-zinc-300"><span className="font-semibold text-white">{i.quantity}×</span> {i.itemName}{i.variantName ? <span className="text-zinc-500"> ({i.variantName})</span> : ''}</span>
                  <span className="tabular-nums text-zinc-400">{money(i.lineTotal)}</span>
                </li>
              ))}
            </ul>
            {o.note && <p className="mt-3 rounded-xl bg-white/5 px-3 py-2 text-xs text-zinc-400">📝 {o.note}</p>}
          </div>
        )
      })}

      <div className="glass rounded-3xl p-4">
        <div className="mb-3 flex items-center gap-2 font-bold text-white"><Receipt className="size-4 text-violet-300" /> Bill so far
          <Link to={`/bill/${bill.shareToken}`} className="ml-auto flex items-center gap-1 text-sm font-semibold text-violet-300 hover:underline">View full bill <ChevronRight className="size-4" /></Link>
        </div>
        <BillSummary rows={[
          ['Item total', money(bill.subtotal)],
          ...(bill.taxAmount > 0 ? [[`GST (${bill.taxPercent}%)`, money(bill.taxAmount)] as [string, string]] : []),
          ...(bill.serviceCharge > 0 ? [[`Service charge (${bill.serviceChargePercent}%)`, money(bill.serviceCharge)] as [string, string]] : []),
        ]} total={['Total', money(bill.total)]} />
        {bill.status === 'BillRequested' && (
          <p className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm font-medium text-emerald-200">Bill requested — please pay at the counter or to the staff.</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" loading={busy === 'waiter'} onClick={() => act('waiter')}><BellRing className="size-4" /> Call waiter</Button>
        <Button variant="secondary" size="lg" loading={busy === 'bill'} disabled={bill.status === 'BillRequested'} onClick={() => act('bill')}>
          <Receipt className="size-4" /> {bill.status === 'BillRequested' ? 'Requested' : 'Get bill'}
        </Button>
      </div>
      <Button size="lg" className="w-full" onClick={onOrderMore}><Plus className="size-4" /> Order more</Button>
      <MyBills customer={customer} refreshKey={`${bill.sessionId}-${bill.status}`} excludeToken={bill.shareToken} />
    </div>
  )
}

/* ---------------- My bills ---------------- */

const payBadge: Record<BillPaymentStatus, string> = {
  Paid: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/30',
  Pending: 'bg-amber-400/15 text-amber-300 ring-amber-400/30',
  Cancelled: 'bg-rose-400/15 text-rose-300 ring-rose-400/30',
  Refunded: 'bg-sky-400/15 text-sky-300 ring-sky-400/30',
}

function useMyBills(customer: CustomerIdentity | null, refreshKey: string) {
  const [bills, setBills] = useState<MyBill[] | null>(null)
  useEffect(() => {
    if (!customer) { setBills(null); return }
    api.get<MyBill[]>('/api/public/my-bills', 'customer').then(setBills).catch(() => setBills(null))
  }, [customer, refreshKey])
  return bills
}

/** The customer's bills from every visit (needs them to have entered their name + mobile on this phone). */
function MyBills({ customer, refreshKey, excludeToken }: { customer: CustomerIdentity | null; refreshKey: string; excludeToken?: string }) {
  const bills = useMyBills(customer, refreshKey)?.filter(b => b.shareToken !== excludeToken)
  if (!bills?.length) return null
  return (
    <section className="pt-4">
      <h3 className="mb-2 flex items-center gap-2 font-bold text-white"><Receipt className="size-4 text-violet-300" /> My bills</h3>
      <ul className="glass divide-y divide-white/[0.06] overflow-hidden rounded-3xl">
        {bills.map(b => (
          <li key={b.shareToken}>
            <Link to={`/bill/${b.shareToken}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04]">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-white">{b.billNumber ?? 'Running bill'}</div>
                <div className="text-xs text-zinc-500">{date(b.closedAt ?? b.openedAt)} · Table {b.tableNumber}</div>
              </div>
              <div className="text-right">
                <div className="font-semibold tabular-nums text-white">{money(b.total)}</div>
                <span className={cx('mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset', b.status === 'Closed' ? payBadge[b.paymentStatus] : 'bg-violet-400/15 text-violet-300 ring-violet-400/30')}>
                  {b.status === 'Closed' ? b.paymentStatus : 'Open'}
                </span>
              </div>
              <ChevronRight className="size-4 text-zinc-500" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function LatestBillButton({ customer }: { customer: CustomerIdentity | null }) {
  const latest = useMyBills(customer, 'latest')?.find(b => b.status === 'Closed')
  if (!latest) return null
  return <Link to={`/bill/${latest.shareToken}`}><Button className="w-full"><Receipt className="size-4" /> View your bill · {money(latest.total)}</Button></Link>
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
    <Modal open={open} onClose={onClose} title="Almost there! ✨">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-zinc-400">Tell us who's ordering. We'll remember you on this phone next time.</p>
        <Field label="Your name">
          <Input autoFocus autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Priya" maxLength={120} />
        </Field>
        <Field label="Mobile number">
          <div className="flex">
            <span className="flex items-center rounded-l-xl border border-r-0 border-white/10 bg-white/[0.06] px-3 text-zinc-300">+91</span>
            <Input inputMode="numeric" autoComplete="tel-national" className="!rounded-l-none" value={phone}
              onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98XXXXXXXX" />
          </div>
        </Field>
        {err && <p className="text-sm text-rose-400">{err}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Continue & place order</Button>
      </form>
    </Modal>
  )
}

/* ---------------- bits ---------------- */

function Thumb({ src, className, big }: { src?: string | null; className?: string; big?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div className={cx('flex items-center justify-center bg-gradient-to-br from-violet-500/25 via-fuchsia-500/15 to-orange-400/20 text-white/40', className)}>
        <UtensilsCrossed className={big ? 'size-12' : 'size-7'} />
      </div>
    )
  }
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={cx('object-cover', className)} />
}

function Stepper({ qty, onMinus, onPlus, solid, big }: { qty: number; onMinus: () => void; onPlus: () => void; solid?: boolean; big?: boolean }) {
  return (
    <div className={cx('inline-flex items-center rounded-xl font-bold',
      solid ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-onaccent shadow-lg shadow-emerald-900/40' : 'border border-emerald-400/40 bg-emerald-400/10 text-emerald-300')}>
      <button type="button" onClick={onMinus} className={big ? 'p-3' : 'p-2'} aria-label="Decrease"><Minus className="size-4" /></button>
      <span className="min-w-6 text-center tabular-nums">{qty}</span>
      <button type="button" onClick={onPlus} className={big ? 'p-3' : 'p-2'} aria-label="Increase"><Plus className="size-4" /></button>
    </div>
  )
}

function BillSummary({ rows, total }: { rows: [string, string][]; total: [string, string] }) {
  return (
    <dl className="space-y-2 rounded-2xl bg-white/[0.03] p-4 text-sm ring-1 ring-white/[0.06]">
      {rows.map(([k, v]) => <div key={k} className="flex justify-between text-zinc-400"><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>)}
      <div className="border-t border-dashed border-white/10 pt-2" />
      <div className="flex justify-between text-base font-bold text-white"><dt>{total[0]}</dt><dd className="tabular-nums">{total[1]}</dd></div>
    </dl>
  )
}

function FullMessage({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-[55dvh] flex-col items-center justify-center px-8 text-center animate-fadeup">
      <div className="mb-5 rounded-3xl bg-accent p-5 text-onaccent glow">{icon}</div>
      <h2 className="text-2xl font-bold text-white">{title}</h2>
      <p className="mt-2 max-w-xs text-zinc-400">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

function MenuSkeleton() {
  return (
    <div className="aurora mx-auto min-h-dvh max-w-2xl" aria-busy="true" aria-label="Loading menu">
      <div className="skeleton h-64" />
      <div className="space-y-3 p-4">
        <div className="skeleton h-12 rounded-2xl" />
        {[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-36 rounded-3xl" />)}
      </div>
    </div>
  )
}
