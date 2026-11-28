import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ArrowLeft, Check, Copy, Download, Receipt, Share2 } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import type { BillPaymentStatus, Invoice, PaymentMethod } from '../lib/types'
import { amountInWords } from '../lib/format'
import { Button, Spinner, toast } from '../components/ui'
import { ThemeToggle } from '../components/ThemeToggle'

const statusStyle: Record<BillPaymentStatus, { label: string; color: string }> = {
  Paid: { label: 'PAID', color: '#047857' },
  Pending: { label: 'PAYMENT PENDING', color: '#b45309' },
  Cancelled: { label: 'CANCELLED', color: '#be123c' },
  Refunded: { label: 'REFUNDED', color: '#0369a1' },
}
const methodLabel = (m?: PaymentMethod | null) => (m === 'Upi' ? 'UPI' : m ?? '')

/** Public invoice page behind a bill link (/bill/:token). The "paper" is always white so it prints and screenshots like a real bill. */
export default function InvoicePage() {
  const { token = '' } = useParams()
  const [inv, setInv] = useState<Invoice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    api.get<Invoice>(`/api/public/bills/${token}`, 'none')
      .then(i => { setInv(i); document.title = `${i.billNumber ? `Bill ${i.billNumber}` : 'Running bill'} · ${i.restaurant.name}` })
      .catch(e => setError(e instanceof ApiError && e.status === 404 ? 'This bill link is not valid.' : 'Could not load the bill.'))
  }, [token])

  const pdfUrl = `/api/public/bills/${token}/pdf`
  // Fetch the PDF up front so "Share" can hand the real file to WhatsApp etc. inside the tap.
  // (Hooks must stay above the early returns below.)
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  useEffect(() => {
    if (!inv) return
    fetch(pdfUrl).then(r => (r.ok ? r.blob() : Promise.reject())).then(b => setPdfFile(new File([b], `${inv.billNumber ?? 'bill'}.pdf`, { type: 'application/pdf' }))).catch(() => {})
  }, [pdfUrl, inv])

  if (error) return <div className="aurora flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center"><Receipt className="size-10 text-zinc-400" /><p className="text-zinc-300">{error}</p></div>
  if (!inv) return <Spinner className="min-h-dvh" />

  const cur = inv.restaurant.currencySymbol
  const f2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const when = new Date(inv.closedAt ?? inv.openedAt).toLocaleString('en-IN', { timeZone: inv.timeZone, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  const st = statusStyle[inv.paymentStatus]
  const url = location.href


  function share() {
    const text = `${inv!.restaurant.name} bill ${inv!.billNumber ?? ''}: ${cur}${f2(inv!.total)}`
    if (pdfFile && navigator.canShare?.({ files: [pdfFile] })) {
      navigator.share({ files: [pdfFile], title: text, text }).catch(() => {})
      return
    }
    if (navigator.share) { navigator.share({ title: text, text, url }).catch(() => {}); return }
    copy()
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800) }
    catch { toast.error('Copy failed. Long-press the address bar to copy the link.') }
  }

  return (
    <div className="aurora min-h-dvh px-4 py-6 sm:py-10">
      <div className="no-print mx-auto mb-4 flex max-w-md items-center gap-2">
        {history.length > 1 && <button onClick={() => history.back()} className="glass flex size-10 items-center justify-center rounded-full text-zinc-100" aria-label="Back"><ArrowLeft className="size-[18px]" /></button>}
        <div className="ml-auto flex gap-2">
          <ThemeToggle />
        </div>
      </div>

      {/* The bill itself */}
      <div className="print-area mx-auto max-w-md">
        <article className="relative overflow-hidden rounded-3xl bg-[#ffffff] text-[#18181b] shadow-2xl shadow-black/30 print:rounded-none print:shadow-none">
          <div className="h-2 bg-accent print:hidden" />
          <div className="px-6 pb-6 pt-5 font-[ui-sans-serif,system-ui]">
            <header className="text-center">
              {inv.restaurant.logoUrl && <img src={inv.restaurant.logoUrl} alt="" className="mx-auto mb-2 size-14 rounded-2xl object-cover" />}
              <h1 className="text-xl font-extrabold tracking-tight text-[#111]">{inv.restaurant.name}</h1>
              {inv.restaurant.address && <p className="mt-0.5 text-xs text-[#52525b]">{inv.restaurant.address}</p>}
              <p className="text-xs text-[#52525b]">
                {inv.restaurant.phone && <>Ph: {inv.restaurant.phone}</>}
                {inv.restaurant.phone && inv.restaurant.gstNumber && ' · '}
                {inv.restaurant.gstNumber && <>GSTIN: {inv.restaurant.gstNumber}</>}
              </p>
              <div className="mt-3 text-[11px] font-bold uppercase tracking-[0.2em] text-[#71717a]">{inv.isFinal ? 'Tax Invoice' : 'Running bill (not final)'}</div>
            </header>

            <div className="my-4 border-t border-dashed border-[#d4d4d8]" />

            <dl className="grid grid-cols-2 gap-y-1 text-[13px]">
              <dt className="text-[#71717a]">Bill no.</dt><dd className="text-right font-semibold">{inv.billNumber ?? '—'}</dd>
              <dt className="text-[#71717a]">Date</dt><dd className="text-right">{when}</dd>
              <dt className="text-[#71717a]">Table</dt><dd className="text-right">{inv.tableNumber}</dd>
              {inv.customerName && <><dt className="text-[#71717a]">Guest</dt><dd className="text-right">{inv.customerName}{inv.customerPhone ? ` · ${inv.customerPhone}` : ''}</dd></>}
            </dl>

            <div className="my-4 border-t border-dashed border-[#d4d4d8]" />

            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-[#71717a]">
                  <th className="pb-2 font-semibold">Item</th><th className="pb-2 text-center font-semibold">Qty</th><th className="pb-2 text-right font-semibold">Rate</th><th className="pb-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <tr key={i} className="align-top">
                    <td className="py-1 pr-2">
                      <div className="font-medium text-[#18181b]">{l.name}</div>
                      {l.detail && <div className="text-[11px] text-[#71717a]">{l.detail}</div>}
                    </td>
                    <td className="py-1 text-center tabular-nums">{l.quantity}</td>
                    <td className="py-1 text-right tabular-nums">{f2(l.unitPrice)}</td>
                    <td className="py-1 text-right font-medium tabular-nums">{f2(l.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="my-4 border-t border-dashed border-[#d4d4d8]" />

            <dl className="space-y-1 text-[13px]">
              <Row k={`Subtotal (${inv.itemCount} item${inv.itemCount === 1 ? '' : 's'})`} v={f2(inv.subtotal)} />
              {inv.cgst > 0 && <Row k={`CGST @ ${inv.taxPercent / 2}%`} v={f2(inv.cgst)} />}
              {inv.sgst > 0 && <Row k={`SGST @ ${inv.taxPercent / 2}%`} v={f2(inv.sgst)} />}
              {inv.serviceCharge > 0 && <Row k={`Service charge @ ${inv.serviceChargePercent}%`} v={f2(inv.serviceCharge)} />}
              {inv.discount > 0 && <Row k="Discount" v={`− ${f2(inv.discount)}`} />}
            </dl>
            <div className="mt-3 flex items-baseline justify-between rounded-2xl bg-[#f4f4f5] px-4 py-3 print:bg-transparent print:px-0">
              <span className="text-sm font-bold uppercase tracking-wide">Total</span>
              <span className="text-2xl font-extrabold tabular-nums">{cur}{f2(inv.total)}</span>
            </div>
            <p className="mt-2 text-[11px] italic text-[#71717a]">{amountInWords(inv.total)}</p>

            <div className="mt-5 flex items-center justify-center">
              <span className="rounded-lg border-2 px-3 py-1 text-xs font-extrabold tracking-[0.18em]" style={{ color: st.color, borderColor: st.color }}>
                {st.label}{inv.paymentStatus === 'Paid' && inv.paymentMethod ? ` · ${methodLabel(inv.paymentMethod).toUpperCase()}` : ''}
              </span>
            </div>
            {!inv.isFinal && <p className="mt-3 text-center text-[11px] text-[#71717a]">Amounts may change if more items are ordered. Please pay at the counter.</p>}

            <div className="my-4 border-t border-dashed border-[#d4d4d8]" />
            <p className="text-center text-xs text-[#52525b]">{inv.restaurant.footer ?? 'Thank you! Visit again.'}</p>
          </div>
          {/* torn-paper edge */}
          <div className="h-3 print:hidden" style={{ background: 'radial-gradient(circle at 8px 0, transparent 8px, #ffffff 8.5px) 0 0 / 16px 12px repeat-x' }} />
        </article>
      </div>

      <div className="no-print mx-auto mt-5 grid max-w-md grid-cols-3 gap-2">
        <a href={`${pdfUrl}?download=true`} download className="contents"><Button variant="secondary" className="w-full"><Download className="size-4" /> PDF</Button></a>
        <Button variant="secondary" onClick={share}><Share2 className="size-4" /> Share</Button>
        <Button variant="secondary" onClick={copy}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copied' : 'Copy link'}</Button>
      </div>
      <p className="no-print mx-auto mt-3 max-w-md text-center text-xs text-zinc-500">
        <b>PDF</b> downloads the bill · <b>Share</b> sends it to WhatsApp or other apps · <button onClick={() => window.print()} className="underline">Print</button>
      </p>
    </div>
  )
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between"><dt className="text-[#52525b]">{k}</dt><dd className="tabular-nums">{v}</dd></div>
)
