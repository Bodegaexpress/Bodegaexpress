import type { Timestamp } from 'firebase/firestore';

export type StoreCategory = 'verduleria' | 'bodega' | 'minimarket' | 'panaderia' | 'carniceria' | 'comida_rapida';

export type StoreImageKey =
  | 'store_verduleria'
  | 'store_bodega'
  | 'cat_frutas_verduras'
  | 'cat_despensa'
  | 'cat_lacteos_pan';

export type ProductCategory =
  | 'frutas_verduras'
  | 'despensa'
  | 'lacteos_huevos'
  | 'panaderia'
  | 'bebidas'
  | 'limpieza'
  | 'comida_rapida';

export type ProductImageKey =
  | 'cat_frutas_verduras'
  | 'cat_despensa'
  | 'cat_lacteos_pan'
  | 'none';

export type OrderStatus =
  | 'quoting'
  | 'new'
  | 'preparing'
  | 'ready'
  | 'on_the_way'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod =
  | 'pago_movil'
  | 'transferencia'
  | 'zelle'
  | 'binance'
  | 'efectivo';

export interface OperatorConfig {
  adminWhatsapp: string;
  pagoMovil: string;
  transferencia: string;
  zelle: string;
  binance: string;
  efectivoEnabled: boolean;
  paymentNotes: string;
  updatedAt?: Timestamp;
}

export interface Store {
  id: string;
  name: string;
  category: StoreCategory;
  neighborhood: string;
  description: string;
  imageKey: StoreImageKey;
  customPhoto?: string;
  deliveryFee: number;
  etaMinutes: number;
  isOpen: boolean;
  isActive: boolean;
  merchantUid: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StorePrivateContact {
  storeId: string;
  merchantName: string;
  merchantPhone: string;
  merchantEmail: string;
  updatedAt?: Timestamp;
}

export interface Product {
  id: string;
  storeId: string;
  name: string;
  category: ProductCategory;
  unit: string;
  price: number;
  imageKey: ProductImageKey;
  customPhoto?: string;
  inStock: boolean;
  isActive: boolean;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrderItem {
  productId: string;
  name: string;
  unit: string;
  price: number;
  quantity: number;
}

export interface Order {
  id: string;
  orderCode: string;
  storeId: string;
  storeName: string;
  merchantUid: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerSector?: string;
  customerCoords?: string;
  customerNotes: string;
  paymentMethod: PaymentMethod;
  items: OrderItem[];
  itemsSubtotal: number;
  deliveryFee: number;
  totalAmount: number;
  status: OrderStatus;
  merchantNotified: boolean;
  paymentReference?: string;
  paymentReceiptPhoto?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrderMessage {
  id: string;
  orderId: string;
  customerId: string;
  senderId: string;
  senderName: string;
  senderRole: 'customer' | 'admin';
  text: string;
  paymentReference?: string;
  attachmentPhoto?: string;
  createdAt?: Timestamp;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export type AppView = 'storefront' | 'my_orders' | 'merchant' | 'fleet';

// =========================================================================
// Validation Limits (Synchronized with firebase-blueprint.json)
// =========================================================================
export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  NAME_MIN: 2,
  NAME_MAX: 80,
  NEIGHBORHOOD_MIN: 2,
  NEIGHBORHOOD_MAX: 80,
  DESCRIPTION_MAX: 200,
  PHONE_MIN: 6,
  PHONE_MAX: 30,
  EMAIL_MAX: 120,
  ADDRESS_MIN: 4,
  ADDRESS_MAX: 180,
  SECTOR_MIN: 2,
  SECTOR_MAX: 80,
  COORDS_MAX: 64,
  NOTES_MAX: 240,
  MESSAGE_MAX: 400,
  UNIT_MIN: 1,
  UNIT_MAX: 24,
  MAX_ORDER_ITEMS: 40,
  PHOTO_MAX: 250000,
  PAGO_MOVIL_MAX: 240,
  TRANSFERENCIA_MAX: 240,
  ZELLE_MAX: 160,
  BINANCE_MAX: 160,
  PAYMENT_NOTES_MAX: 240,
  PAYMENT_REF_MAX: 64,
} as const;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pago_movil: 'Pago Móvil',
  transferencia: 'Transferencia',
  zelle: 'Zelle',
  binance: 'Binance',
  efectivo: 'Efectivo',
};

export const sanitizeText = (value: string, maxLen: number): string => {
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
};

export const STORE_CATEGORY_LABELS: Record<StoreCategory, string> = {
  verduleria: 'Verdulería',
  bodega: 'Bodega',
  minimarket: 'Minimarket',
  panaderia: 'Panadería',
  carniceria: 'Carnicería',
  comida_rapida: 'Comida Rápida',
};

export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  frutas_verduras: 'Frutas y Verduras',
  despensa: 'Despensa',
  lacteos_huevos: 'Lácteos y Huevos',
  panaderia: 'Panadería',
  bebidas: 'Bebidas',
  limpieza: 'Limpieza',
  comida_rapida: 'Comida Rápida',
};

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; shortLabel: string; toneClass: string }
> = {
  quoting: {
    label: 'Esperando tarifa de envío ($1 - $3)',
    shortLabel: 'Por cotizar',
    toneClass: 'text-indigo-800 bg-indigo-50 border-indigo-200',
  },
  new: {
    label: 'Tarifa confirmada · Nuevo pedido',
    shortLabel: 'Nuevo',
    toneClass: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  preparing: {
    label: 'Comercio preparando',
    shortLabel: 'Preparando',
    toneClass: 'text-sky-800 bg-sky-50 border-sky-200',
  },
  ready: {
    label: 'Listo para retirar en tienda',
    shortLabel: 'Listo para moto',
    toneClass: 'text-teal-800 bg-teal-50 border-teal-200',
  },
  on_the_way: {
    label: 'En camino en moto',
    shortLabel: 'En camino',
    toneClass: 'text-blue-800 bg-blue-50 border-blue-200',
  },
  delivered: {
    label: 'Entregado al cliente',
    shortLabel: 'Entregado',
    toneClass: 'text-slate-700 bg-slate-100 border-slate-200',
  },
  cancelled: {
    label: 'Cancelado',
    shortLabel: 'Cancelado',
    toneClass: 'text-red-700 bg-red-50 border-red-200',
  },
};

export const ASSET_IMAGES = {
  hero_bodega_moto: '/src/assets/images/hero_bodega_moto_1796181271166.jpg',
  store_verduleria: '/src/assets/images/store_verduleria_1796181272365.jpg',
  store_bodega: '/src/assets/images/store_bodega_1796181271413.jpg',
  cat_frutas_verduras: '/src/assets/images/cat_frutas_verduras_1796181271713.jpg',
  cat_despensa: '/src/assets/images/cat_despensa_1796181272608.jpg',
  cat_lacteos_pan: '/src/assets/images/cat_lacteos_pan_1796181273589.jpg',
} as const;

export const formatMoney = (amount: number): string => {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

export const formatTimestamp = (ts?: Timestamp): string => {
  if (!ts) return 'Recién';
  const date = ts.toDate();
  return new Intl.DateTimeFormat('es', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  }).format(date);
};
