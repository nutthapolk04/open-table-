import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { io, type Socket } from 'socket.io-client'
import api, { getDeviceId } from '../api'
import { i18n } from '../locales'
import { parseApiError } from '../utils/apiError'
import type {
  Bill, CartLine, MenuCategory, MenuItem, MenuResponse, ServiceRequestType, Session,
} from '../types'

export type LoadState = 'idle' | 'loading' | 'ready' | 'notfound' | 'error'
export type DeviceStatus = 'APPROVED' | 'PENDING' | 'REJECTED'
export interface Toast { id: number; kind: 'success' | 'error'; message: string }

export const useOrderingStore = defineStore('ordering', () => {
  const sessionId = ref('')
  const session = ref<Session | null>(null)
  const items = ref<MenuItem[]>([])
  const categories = ref<MenuCategory[]>([])
  const bill = ref<Bill | null>(null)
  const cart = ref<CartLine[]>([])
  const loadState = ref<LoadState>('idle')
  const paid = ref(false)
  const expiredByApi = ref(false)
  const submitting = ref(false)
  const submittedOpen = ref(false)
  const toast = ref<Toast | null>(null)
  /** null until the join call answers. Only APPROVED phones may see menu/orders/bill. */
  const deviceStatus = ref<DeviceStatus | null>(null)
  const joining = ref(false)
  const approved = computed(() => deviceStatus.value === 'APPROVED')

  // Countdown: deadline is anchored to the client clock using remainingMs (avoids server/client clock skew).
  const deadlineMs = ref<number | null>(null)
  const now = ref(Date.now())
  let ticker: ReturnType<typeof setInterval> | null = null
  let toastTimer: ReturnType<typeof setTimeout> | null = null
  let socket: Socket | null = null
  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  let joinPoll: ReturnType<typeof setInterval> | null = null

  const t = (key: string, named?: Record<string, unknown>) => i18n.global.t(key, named ?? {}) as string

  const isBuffet = computed(() => session.value?.mode === 'BUFFET')
  const remainingMs = computed<number | null>(() =>
    isBuffet.value && deadlineMs.value !== null ? Math.max(0, deadlineMs.value - now.value) : null)
  const timeUp = computed(() => isBuffet.value && (expiredByApi.value || (remainingMs.value !== null && remainingMs.value <= 0)))
  const closed = computed(() => paid.value || session.value?.status === 'CLOSED')
  const canOrder = computed(() => approved.value && !closed.value && !timeUp.value)

  const cartCount = computed(() => cart.value.reduce((s, l) => s + l.quantity, 0))
  /** Paid items only; buffet items are free. */
  const cartTotal = computed(() =>
    cart.value.reduce((s, l) => (l.isBuffetItem ? s : s + l.unitPrice * l.quantity), 0))
  const qtyInCart = (menuId: string) =>
    cart.value.filter((l) => l.menuId === menuId).reduce((s, l) => s + l.quantity, 0)

  const orders = computed(() => [...(session.value?.orders ?? [])].reverse())
  const pendingCount = computed(() =>
    (session.value?.orders ?? []).flatMap((o) => o.items)
      .filter((i) => i.status === 'PENDING').reduce((s, i) => s + i.quantity, 0))

  function showToast(kind: Toast['kind'], message: string) {
    if (toastTimer) clearTimeout(toastTimer)
    toast.value = { id: Date.now(), kind, message }
    toastTimer = setTimeout(() => { toast.value = null }, 3500)
  }

  function applySession(s: Session) {
    session.value = s
    deadlineMs.value = s.remainingMs === null || s.remainingMs === undefined ? null : Date.now() + s.remainingMs
    if (s.status === 'CLOSED') paid.value = true
    if (s.remainingMs !== null && s.remainingMs > 0) expiredByApi.value = false
  }

  async function fetchSession() {
    const res = await api.get<Session>(`/sessions/${sessionId.value}`)
    applySession(res.data)
  }
  async function fetchMenu() {
    const res = await api.get<MenuResponse>(`/sessions/${sessionId.value}/menu`)
    items.value = res.data.items
    categories.value = res.data.categories
  }
  async function fetchBill() {
    try {
      const res = await api.get<Bill>(`/sessions/${sessionId.value}/bill`)
      bill.value = res.data
    } catch { /* bill is secondary; keep the last one */ }
  }

  /** Quiet re-sync after socket events / errors. Coalesces bursts. */
  function refresh() {
    if (refreshTimer) return
    refreshTimer = setTimeout(async () => {
      refreshTimer = null
      try {
        await fetchSession()
        if (!approved.value) return
        await Promise.all([fetchBill(), closed.value ? Promise.resolve() : fetchMenu()])
        pruneCart()
      } catch { /* keep stale data */ }
    }, 150)
  }

  /** Drop cart lines that are no longer orderable (sold out / removed). */
  function pruneCart(): number {
    const before = cart.value.length
    const ok = new Map(items.value.map((i) => [i.id, i]))
    cart.value = cart.value.filter((l) => ok.get(l.menuId)?.status === 'AVAILABLE')
    return before - cart.value.length
  }

  function connectSocket() {
    disconnectSocket()
    const url = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3000'
    socket = io(url)
    const join = () => socket?.emit('join-session', sessionId.value)
    socket.on('connect', join)
    socket.on('session-updated', (data: Session) => {
      if (data?.id !== sessionId.value) return
      applySession(data)
      if (!approved.value) return
      void fetchBill()
      void fetchMenu().then(pruneCart).catch(() => {})
    })
    socket.on('time-update', (data: { sessionId: string; remainingMs?: number }) => {
      if (data?.sessionId !== sessionId.value || typeof data.remainingMs !== 'number') return
      deadlineMs.value = Date.now() + data.remainingMs
    })
    socket.on('device:decided', (data: { deviceId?: string; status?: DeviceStatus }) => {
      if (!data || data.deviceId !== getDeviceId()) return
      if (data.status === 'APPROVED' || data.status === 'REJECTED' || data.status === 'PENDING') {
        void setDeviceStatus(data.status, true)
      }
    })
    // Missed event while offline/reconnecting: re-check on every (re)connect while not approved.
    socket.on('connect', () => { if (deviceStatus.value === 'PENDING') void joinTable({ quiet: true }) })
    socket.on('bill:paid', (data: { sessionId: string }) => {
      if (data?.sessionId === sessionId.value) { paid.value = true; cart.value = [] }
    })
  }
  function disconnectSocket() {
    socket?.disconnect()
    socket = null
  }

  function stopJoinPoll() {
    if (joinPoll) clearInterval(joinPoll)
    joinPoll = null
  }
  function syncJoinPoll() {
    if (deviceStatus.value === 'PENDING') {
      if (!joinPoll) joinPoll = setInterval(() => { void joinTable({ quiet: true }) }, 10_000)
    } else stopJoinPoll()
  }

  /** Apply a decision from join / socket / API error. Loads the menu once the phone is let in. */
  async function setDeviceStatus(next: DeviceStatus, announce = false) {
    const prev = deviceStatus.value
    deviceStatus.value = next
    syncJoinPoll()
    if (next === 'APPROVED' && prev !== 'APPROVED') {
      if (!closed.value) { try { await fetchMenu() } catch { /* retried by refresh */ } }
      void fetchBill()
      void fetchSession().catch(() => {})
      if (announce && prev !== null) showToast('success', t('states.deviceJoined'))
    }
    if (next !== 'APPROVED') { cart.value = []; submittedOpen.value = false }
  }

  /** POST /sessions/:id/join. Returns the status, or null if the call failed (network etc.). */
  async function joinTable(opts: { quiet?: boolean } = {}): Promise<DeviceStatus | null> {
    if (joining.value) return deviceStatus.value
    joining.value = true
    try {
      const res = await api.post<{ status: DeviceStatus }>(`/sessions/${sessionId.value}/join`)
      await setDeviceStatus(res.data.status, true)
      return res.data.status
    } catch (e) {
      if (!opts.quiet) showToast('error', errorText(parseApiError(e).code))
      return null
    } finally {
      joining.value = false
    }
  }

  async function init(id: string) {
    dispose()
    sessionId.value = id
    session.value = null
    items.value = []
    categories.value = []
    bill.value = null
    cart.value = []
    paid.value = false
    expiredByApi.value = false
    submittedOpen.value = false
    deviceStatus.value = null
    loadState.value = 'loading'
    now.value = Date.now()
    ticker = setInterval(() => { now.value = Date.now() }, 1000)
    try {
      await fetchSession()
      if (!closed.value) {
        const res = await api.post<{ status: DeviceStatus }>(`/sessions/${id}/join`)
        deviceStatus.value = res.data.status
        syncJoinPoll()
        if (res.data.status === 'APPROVED') await fetchMenu()
      } else {
        deviceStatus.value = 'APPROVED'
      }
      loadState.value = 'ready'
      if (approved.value) void fetchBill()
      connectSocket()
    } catch (e) {
      const err = parseApiError(e)
      loadState.value = err.status === 404 || err.code === 'SESSION_NOT_FOUND' ? 'notfound' : 'error'
    }
  }

  function dispose() {
    disconnectSocket()
    stopJoinPoll()
    if (ticker) clearInterval(ticker)
    ticker = null
  }

  // ---- cart ----
  function addToCart(item: MenuItem, quantity: number, note: string) {
    const trimmed = note.trim()
    const existing = cart.value.find((l) => l.menuId === item.id && l.note === trimmed)
    if (existing) { existing.quantity += quantity; return }
    cart.value.push({
      menuId: item.id,
      name: item.name,
      nameTh: item.nameTh,
      unitPrice: item.isBuffetItem ? 0 : Number(item.unitPrice) || 0,
      isBuffetItem: item.isBuffetItem,
      quantity,
      note: trimmed,
      image: item.image,
    })
  }
  function setLineQty(index: number, quantity: number) {
    if (quantity <= 0) cart.value.splice(index, 1)
    else if (cart.value[index]) cart.value[index].quantity = quantity
  }

  function errorText(code: string): string {
    const key = `errors.${code}`
    return i18n.global.te(key) ? t(key) : t('errors.UNKNOWN')
  }

  /** Returns true if the error was a device-gate error (screen already switched). */
  function handleDeviceError(code: string): boolean {
    if (code === 'DEVICE_NOT_APPROVED') { void setDeviceStatus('PENDING'); return true }
    if (code === 'DEVICE_REJECTED') { void setDeviceStatus('REJECTED'); return true }
    return false
  }

  async function placeOrder(): Promise<boolean> {
    if (!canOrder.value || submitting.value || cart.value.length === 0) return false
    submitting.value = true
    try {
      await api.post('/orders', {
        sessionId: sessionId.value,
        items: cart.value.map((l) => ({ menuId: l.menuId, quantity: l.quantity, ...(l.note ? { note: l.note } : {}) })),
      })
      cart.value = []
      submittedOpen.value = true
      refresh()
      return true
    } catch (e) {
      const { code } = parseApiError(e)
      showToast('error', errorText(code))
      handleDeviceError(code)
      if (code === 'SESSION_EXPIRED') expiredByApi.value = true
      if (code === 'SESSION_CLOSED') paid.value = true
      if (code === 'MENU_SOLD_OUT' || code === 'MENU_NOT_ORDERABLE') {
        try { await fetchMenu(); pruneCart() } catch { /* ignore */ }
      }
      return false
    } finally {
      submitting.value = false
    }
  }

  async function sendServiceRequest(type: ServiceRequestType): Promise<boolean> {
    try {
      await api.post(`/sessions/${sessionId.value}/service-requests`, { type })
      showToast('success', t(type === 'CALL_STAFF' ? 'actions.callStaffOk' : 'actions.requestBillOk'))
      return true
    } catch (e) {
      const { code } = parseApiError(e)
      if (code === 'SESSION_CLOSED') paid.value = true
      showToast('error', errorText(code))
      handleDeviceError(code)
      return false
    }
  }

  return {
    sessionId, session, items, categories, bill, cart, loadState, paid, submitting, submittedOpen, toast, deviceStatus, joining, approved,
    isBuffet, remainingMs, timeUp, closed, canOrder, cartCount, cartTotal, orders, pendingCount,
    qtyInCart, init, dispose, joinTable, refresh, addToCart, setLineQty, placeOrder, sendServiceRequest, showToast,
  }
})
