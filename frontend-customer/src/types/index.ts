export type SessionMode = 'BUFFET' | 'A_LA_CARTE'
export type SessionStatus = 'ACTIVE' | 'CLOSED' | string
export type ItemStatus = 'PENDING' | 'COOKING' | 'SENDING' | 'SERVED' | 'CANCELLED'

export interface Zone { id: string; name: string }
export interface Table { id: string; number: string; zone?: Zone | null }
export interface Tier { id: string; name: string; price: number; duration?: number }

export interface MenuCategory { id: string; name: string }

export interface MenuItem {
  id: string
  name: string
  nameTh: string | null
  description: string | null
  descriptionTh: string | null
  image: string | null
  categoryId: string
  status: 'AVAILABLE' | 'SOLD_OUT' | string
  price: number | null
  unitPrice: number
  isBuffetItem: boolean
}

export interface OrderItem {
  id: string
  menuId: string
  quantity: number
  note?: string | null
  status: ItemStatus
  unitPrice: number
  price: number
  isBuffetItem: boolean
  cancelReason?: string | null
  menu?: { name: string; nameTh: string | null } | null
}

export interface Order {
  id: string
  status: string
  createdAt: string
  remark?: string | null
  items: OrderItem[]
}

export interface Session {
  id: string
  status: SessionStatus
  mode: SessionMode
  customerCount: number
  remainingMs: number | null
  expiresAt: string | null
  table: Table
  tier: Tier | null
  orders: Order[]
}

export interface MenuResponse {
  session: Session
  categories: MenuCategory[]
  items: MenuItem[]
}

export interface BillLine {
  menuId: string
  name: string
  nameTh: string | null
  unitPrice: number
  isBuffetItem: boolean
  quantity: number
  total: number
}

export interface Bill {
  mode: SessionMode
  tier: { id: string; name: string; price: number } | null
  customerCount: number
  buffetCharge: number
  items: BillLine[]
  itemsSubtotal: number
  subtotal: number
  serviceCharge: number
  discount: number
  vat: number
  total: number
  pendingCount: number
}

export interface CartLine {
  menuId: string
  name: string
  nameTh: string | null
  unitPrice: number
  isBuffetItem: boolean
  quantity: number
  note: string
  image: string | null
}

export type ServiceRequestType = 'CALL_STAFF' | 'REQUEST_BILL'
