import * as signalR from '@microsoft/signalr'

const STAFF_TOKEN = 'rq.staffToken'
const CUSTOMER = 'rq.customer'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function safeGet(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
function safeSet(key: string, value: string | null) {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value) } catch { /* private mode */ }
}

export const staffAuth = {
  get token() { return safeGet(STAFF_TOKEN) },
  set(token: string | null) { safeSet(STAFF_TOKEN, token) },
}

export interface CustomerIdentity { token: string; customerId: number; name: string; phone: string }
export const customerAuth = {
  get(): CustomerIdentity | null {
    const raw = safeGet(CUSTOMER)
    if (!raw) return null
    try { return JSON.parse(raw) } catch { return null }
  },
  set(c: CustomerIdentity | null) { safeSet(CUSTOMER, c ? JSON.stringify(c) : null) },
}

type Who = 'staff' | 'customer' | 'none'

async function request<T>(method: string, url: string, body?: unknown, who: Who = 'staff'): Promise<T> {
  const headers: Record<string, string> = {}
  const token = who === 'staff' ? staffAuth.token : who === 'customer' ? customerAuth.get()?.token : null
  if (token) headers.Authorization = `Bearer ${token}`
  let payload: BodyInit | undefined
  if (body instanceof FormData) payload = body
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res: Response
  try {
    res = await fetch(url, { method, headers, body: payload })
  } catch {
    throw new ApiError(0, 'Network error. Check your internet connection.')
  }

  if (res.status === 401 && who === 'staff' && !url.endsWith('/login')) {
    staffAuth.set(null)
    if (!location.pathname.startsWith('/admin/login')) location.href = '/admin/login'
  }
  if (res.status === 401 && who === 'customer') customerAuth.set(null)

  if (!res.ok) {
    let msg = res.status === 429 ? 'Too many requests. Please wait a moment.' : `Request failed (${res.status})`
    try {
      const p = await res.json()
      if (p.errors) msg = Object.values(p.errors as Record<string, string[]>).flat().join(' ')
      else if (p.title) msg = p.title
    } catch { /* not json */ }
    throw new ApiError(res.status, msg)
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const api = {
  get: <T>(url: string, who: Who = 'staff') => request<T>('GET', url, undefined, who),
  post: <T>(url: string, body?: unknown, who: Who = 'staff') => request<T>('POST', url, body ?? {}, who),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  del: <T>(url: string) => request<T>('DELETE', url),
  upload: async (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<{ url: string }>('POST', '/api/admin/uploads/image', fd)
  },
}

/** Opens the SignalR connection. Staff connections send their JWT; customers connect anonymously. */
export function createHub(asStaff: boolean) {
  return new signalR.HubConnectionBuilder()
    .withUrl('/hubs/restaurant', asStaff ? { accessTokenFactory: () => staffAuth.token ?? '' } : {})
    .withAutomaticReconnect([0, 2000, 5000, 10000, 15000, 30000])
    .configureLogging(signalR.LogLevel.Warning)
    .build()
}
