import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Spinner, Toaster } from './components/ui'
import { ErrorBoundary } from './components/ErrorBoundary'
import CustomerApp from './customer/CustomerApp'
import InvoicePage from './bill/InvoicePage'
import DemoLanding from './DemoLanding'

// The staff dashboard (and its chart library) is loaded only when staff open it,
// so customers scanning a QR code on mobile data download just the menu.
const admin = () => import('./admin/AdminShell')
const AdminLayout = lazy(() => admin().then(m => ({ default: m.AdminLayout })))
const LoginPage = lazy(() => admin().then(m => ({ default: m.LoginPage })))
const RequireRole = lazy(() => admin().then(m => ({ default: m.RequireRole })))
const LiveOrders = lazy(() => import('./admin/LiveOrders'))
const TablesBills = lazy(() => import('./admin/TablesBills'))
const MenuManager = lazy(() => import('./admin/MenuManager'))
const TablesQr = lazy(() => import('./admin/TablesQr'))
const Customers = lazy(() => import('./admin/Customers'))
const SalesDashboard = lazy(() => import('./admin/SalesDashboard'))
const SettingsPage = lazy(() => import('./admin/SettingsPage'))
const OffersManager = lazy(() => import('./admin/OffersManager'))
const SalesReport = lazy(() => import('./admin/SalesReport'))

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
      <Toaster />
      <Suspense fallback={<Spinner className="min-h-dvh" />}>
        <Routes>
          {/* Customer: the URL printed in each table's QR code */}
          <Route path="/t/:token" element={<CustomerApp />} />
          {/* Customer's bill / invoice link */}
          <Route path="/bill/:token" element={<InvoicePage />} />

          {/* Staff dashboard */}
          <Route path="/admin/login" element={<LoginPage />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<LiveOrders />} />
            <Route path="tables" element={<RequireRole roles={['Owner', 'Manager', 'Waiter']}><TablesBills /></RequireRole>} />
            <Route path="sales" element={<RequireRole roles={['Owner', 'Manager']}><SalesDashboard /></RequireRole>} />
            <Route path="menu" element={<MenuManager />} />
            <Route path="report" element={<RequireRole roles={['Owner', 'Manager']}><SalesReport /></RequireRole>} />
            <Route path="offers" element={<RequireRole roles={['Owner', 'Manager']}><OffersManager /></RequireRole>} />
            <Route path="customers" element={<RequireRole roles={['Owner', 'Manager']}><Customers /></RequireRole>} />
            <Route path="qr" element={<RequireRole roles={['Owner', 'Manager']}><TablesQr /></RequireRole>} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          {/* Demo home page (falls back to the dashboard when demo mode is off) */}
          <Route path="/" element={<DemoLanding />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
