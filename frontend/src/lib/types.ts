export type StaffRole = 'Owner' | 'Manager' | 'Waiter' | 'Kitchen'
export type OrderStatus = 'Pending' | 'Accepted' | 'Preparing' | 'Ready' | 'Served' | 'Cancelled'
export type SessionStatus = 'Open' | 'BillRequested' | 'Closed'
export type PaymentMethod = 'Cash' | 'Upi' | 'Card' | 'Online' | 'Other'

export interface Staff { id: number; name: string; email: string; role: StaffRole; isActive: boolean }

export interface Settings {
  name: string; tagline?: string | null; address?: string | null; phone?: string | null; logoUrl?: string | null
  gstNumber?: string | null; currencySymbol: string; taxPercent: number; serviceChargePercent: number
  timeZone: string; isOrderingOpen: boolean; billFooter?: string | null
}

export interface PublicSettings {
  name: string; tagline?: string | null; logoUrl?: string | null; currencySymbol: string
  taxPercent: number; serviceChargePercent: number; isOrderingOpen: boolean
}

export interface Variant { id: number; name: string; price: number }

export interface MenuItem {
  id: number; categoryId: number; categoryName: string; name: string; description?: string | null; price: number
  imageUrl?: string | null; isVeg: boolean; isAvailable: boolean; isBestseller: boolean; sortOrder: number; variants: Variant[]
}

export interface Category { id: number; name: string; sortOrder: number; isActive: boolean; itemCount: number }

export interface PublicMenu {
  table: { tableId: number; number: number; label?: string | null }
  restaurant: PublicSettings
  categories: { id: number; name: string; items: MenuItem[] }[]
}

export interface Table { id: number; number: number; label?: string | null; capacity: number; isActive: boolean; qrToken: string; qrUrl: string }

export interface OrderItem { id: number; menuItemId: number; itemName: string; variantName?: string | null; unitPrice: number; quantity: number; lineTotal: number; note?: string | null }

export interface Order {
  id: number; sessionId: number; tableId: number; tableNumber: number; customerId?: number | null
  customerName?: string | null; customerPhone?: string | null; status: OrderStatus; subtotal: number
  note?: string | null; createdAt: string; updatedAt: string; items: OrderItem[]
}

export interface Bill {
  sessionId: number; tableId: number; tableNumber: number; status: SessionStatus
  customerId?: number | null; customerName?: string | null; customerPhone?: string | null
  openedAt: string; closedAt?: string | null; billNumber?: string | null
  subtotal: number; taxPercent: number; taxAmount: number; serviceChargePercent: number; serviceCharge: number
  discount: number; total: number; paymentMethod?: PaymentMethod | null; orders: Order[]
}

export interface TableStatus {
  tableId: number; number: number; label?: string | null; capacity: number; isActive: boolean
  sessionId?: number | null; sessionStatus?: SessionStatus | null; customerName?: string | null
  runningTotal: number; activeOrders: number; openedAt?: string | null
}

export interface CustomerListItem { id: number; name: string; phone: string; visitCount: number; totalSpent: number; createdAt: string; lastVisitAt?: string | null }
export interface CustomerVisit { sessionId: number; billNumber?: string | null; tableNumber: number; openedAt: string; closedAt?: string | null; total: number; status: SessionStatus }
export interface CustomerDetail {
  customer: CustomerListItem; averageBill: number
  favourites: { menuItemId: number; name: string; quantity: number; revenue: number }[]
  visits: CustomerVisit[]
}
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }

export interface SalesKpis {
  netSales: number; grossSales: number; taxCollected: number; serviceCharges: number; discounts: number
  bills: number; orders: number; itemsSold: number; averageBill: number; uniqueCustomers: number
  newCustomers: number; returningCustomers: number; cancelledOrders: number
}
export interface ItemPerformance { menuItemId: number; name: string; category: string; quantity: number; revenue: number; orderCount: number }
export interface SalesReport {
  from: string; to: string; granularity: 'day' | 'week' | 'month'
  kpis: SalesKpis; previousKpis?: SalesKpis | null
  revenueTrend: { label: string; revenue: number; bills: number }[]
  byHour: { hour: number; revenue: number; orders: number }[]
  byWeekday: { day: string; revenue: number; orders: number }[]
  topItems: ItemPerformance[]; leastItems: ItemPerformance[]; neverOrdered: ItemPerformance[]
  byCategory: { category: string; quantity: number; revenue: number }[]
  byTable: { tableNumber: number; bills: number; revenue: number }[]
  byPaymentMethod: { method: string; bills: number; amount: number }[]
  topCustomers: { customerId: number; name: string; phone: string; visits: number; spent: number }[]
}
export interface LiveSnapshot {
  todaySales: number; todayBills: number; todayOrders: number; activeTables: number; totalTables: number
  pendingOrders: number; preparingOrders: number; readyOrders: number; openBillsValue: number
}
