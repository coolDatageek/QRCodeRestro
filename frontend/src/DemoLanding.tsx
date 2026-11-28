import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { ArrowRight, ChefHat, LayoutDashboard, Smartphone } from 'lucide-react'
import { api } from './lib/api'
import { Spinner } from './components/ui'
import { ThemeToggle } from './components/ThemeToggle'

interface Demo { restaurant: string; tagline?: string | null; coverImageUrl?: string | null; tables: { id: number; number: number; qrToken: string; qrUrl: string }[] }

/** Public demo home page (only when the server runs with App:DemoMode=true). Otherwise "/" goes to the dashboard. */
export default function DemoLanding() {
  const [demo, setDemo] = useState<Demo | null | undefined>(undefined)
  useEffect(() => { api.get<Demo>('/api/public/demo', 'none').then(setDemo).catch(() => setDemo(null)) }, [])

  if (demo === undefined) return <Spinner className="min-h-dvh" />
  if (demo === null) return <Navigate to="/admin" replace />

  return (
    <div className="aurora min-h-dvh">
      <header className="relative h-56 overflow-hidden sm:h-64">
        {demo.coverImageUrl ? <img src={demo.coverImageUrl} alt="" className="absolute inset-0 size-full object-cover" /> : <div className="bg-accent absolute inset-0" />}
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-ink" />
        <div className="relative mx-auto flex h-full max-w-5xl flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <span className="bg-accent glow flex size-11 items-center justify-center rounded-2xl text-onaccent"><ChefHat className="size-6" /></span>
            <ThemeToggle />
          </div>
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-onaccent/80">Live demo · QR table ordering</p>
            <h1 className="text-3xl font-extrabold text-onaccent drop-shadow sm:text-5xl">{demo.restaurant}</h1>
            {demo.tagline && <p className="mt-1 text-onaccent/90">{demo.tagline}</p>}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-16">
        <section className="mt-6 grid gap-4 md:grid-cols-[1.2fr_1fr]">
          <div className="glass rounded-3xl p-6">
            <h2 className="flex items-center gap-2 text-xl font-bold text-white"><Smartphone className="size-5 text-violet-300" /> 1. Be the customer</h2>
            <p className="mt-2 text-zinc-400">Scan a table's QR code with your phone camera. The menu opens — add dishes or a combo and place an order. No app needed.</p>
            <div className="mt-5 grid grid-cols-3 gap-3">
              {demo.tables.map(t => (
                <a key={t.id} href={t.qrUrl} target="_blank" rel="noreferrer" className="group rounded-2xl bg-[#ffffff] p-2 text-center shadow-lg transition hover:-translate-y-0.5">
                  <img src={`/api/admin/tables/${t.id}/qr.png?token=${encodeURIComponent(t.qrToken)}`} alt={`QR code for table ${t.number}`} className="aspect-square w-full" />
                  <div className="pb-1 text-sm font-extrabold text-[#111]">TABLE {t.number}</div>
                </a>
              ))}
            </div>
            <p className="mt-3 text-xs text-zinc-500">On a computer? Click a QR code to open that table's menu.</p>
          </div>

          <div className="glass flex flex-col rounded-3xl p-6">
            <h2 className="flex items-center gap-2 text-xl font-bold text-white"><LayoutDashboard className="size-5 text-violet-300" /> 2. Be the owner</h2>
            <p className="mt-2 text-zinc-400">Open the dashboard on a laptop. Orders appear instantly with a sound. Move them along, close bills (Paid / Pending / Cancelled), send bills on WhatsApp, edit the menu and combos, and see sales.</p>
            <ul className="mt-4 space-y-1.5 text-sm text-zinc-300">
              <li>⚡ Live orders by table</li><li>🧾 Bills, invoices & PDF</li><li>🎁 Combos & deals</li><li>📈 Sales dashboard</li>
            </ul>
            <a href="/admin" className="bg-accent glow mt-6 inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold text-onaccent">
              Open the dashboard <ArrowRight className="size-4" />
            </a>
            <p className="mt-2 text-center text-xs text-zinc-500">Ask the person who shared this link for the demo login.</p>
          </div>
        </section>
        <p className="mt-8 text-center text-xs text-zinc-500">Tip: open the dashboard on one screen and scan a QR on your phone to watch orders arrive live.</p>
      </main>
    </div>
  )
}
