import type { Order } from '../types';
import { formatMoney, PAYMENT_METHOD_LABELS } from '../types';
import { calculateLinePrice, formatOrderItemQty } from './weightPricing';

export function playOrderAlertChime(variant: 'new_order' | 'ready_pickup' = 'new_order'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = variant === 'new_order' ? [587.33, 880, 1174.66] : [523.25, 659.25, 783.99];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.32);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.34);
    });
  } catch {
    // Audio playback blocked before first user interaction
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return await Notification.requestPermission();
}

export function triggerBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    new Notification(title, {
      body,
      icon: '/assets/aistudio/9c316766-0a27-4160-a9ea-b88e1421ae00_1986b895.jpeg',
      tag: `bodega-express-${Date.now()}`,
    });
  } catch {
    // Ignore environments that restrict Notification constructor inside iframes
  }
}

export function buildWhatsAppMerchantUrl(phone: string, order: Order): string {
  const digits = phone.replace(/[^\d]/g, '');
  const itemsList = order.items
    .map((item) => {
      const qtyLabel = formatOrderItemQty(item.quantity, item.unit);
      const unitHint = Number.isInteger(item.quantity) ? ` (${item.unit})` : '';
      return `• ${qtyLabel} ${item.name}${unitHint} — ${formatMoney(calculateLinePrice(item.price, item.quantity))}`;
    })
    .join('\n');

  const paymentLabel = PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod;
  const notesLine = order.customerNotes ? `\nNotas: ${order.customerNotes}` : '';

  const text = [
    `*NUEVO PEDIDO BODEGA EXPRESS ${order.orderCode}*`,
    `Tienda: ${order.storeName}`,
    `Cliente: ${order.customerName}`,
    `Detalle:`,
    itemsList,
    ``,
    `Subtotal tienda (0% comisión): *${formatMoney(order.itemsSubtotal)}*`,
    `Pago: ${paymentLabel}${notesLine}`,
    ``,
    `Nuestro repartidor en moto pasa a retirar en unos minutos. ¡Gracias!`,
  ].join('\n');

  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildWhatsAppCustomerUrl(order: Order): string {
  const digits = order.customerPhone.replace(/[^\d]/g, '');
  const paymentLabel = PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod;
  const text = [
    `Hola ${order.customerName}, te escribimos de *BODEGA EXPRESS* por tu pedido *${order.orderCode}* de *${order.storeName}*.`,
    `Tu moto ya va en camino a *${order.customerAddress}*.`,
    `Total completo (${paymentLabel}): *${formatMoney(order.totalAmount)}* (Productos ${formatMoney(order.itemsSubtotal)} + Envío ${formatMoney(order.deliveryFee)}).`,
  ].join('\n');

  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildWhatsAppAdminCoordUrl(adminPhone: string, order?: Order): string {
  const digits = adminPhone.replace(/[^\d]/g, '');
  if (!order) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(
      'Hola, quiero consultar y acordar el envío de mi pedido en BODEGA EXPRESS.',
    )}`;
  }

  const paymentLabel = PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod;
  const lines = [
    `Hola, soy *${order.customerName}* por mi pedido *#${order.orderCode}* en *${order.storeName}*.`,
    `Sector: ${order.customerSector || order.customerAddress}`,
    `Dirección: ${order.customerAddress}`,
  ];
  if (order.customerCoords) {
    lines.push(`GPS: https://maps.google.com/?q=${encodeURIComponent(order.customerCoords)}`);
  }
  if (order.status === 'quoting') {
    lines.push(`Subtotal productos: *${formatMoney(order.itemsSubtotal)}* (${paymentLabel}).`);
    lines.push(`Te escribo para acordar el costo del envío y realizar el pago completo.`);
  } else {
    lines.push(
      `Total completo (${paymentLabel}): *${formatMoney(order.totalAmount)}* (Productos ${formatMoney(order.itemsSubtotal)} + Envío ${formatMoney(order.deliveryFee)}).`,
    );
  }

  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export interface EmailOrderNotifyPayload {
  eventType: 'new_order' | 'payment_proof';
  orderCode: string;
  storeName: string;
  customerName: string;
  customerPhone: string;
  customerSector?: string;
  customerAddress: string;
  customerCoords?: string;
  customerNotes?: string;
  paymentMethod: string;
  paymentReference?: string;
  hasReceiptCapture?: boolean;
  itemsSubtotal: number;
  deliveryFee: number;
  totalAmount: number;
  items: Array<{
    name: string;
    unit: string;
    quantity: number;
    price: number;
  }>;
}

export async function notifyAdminOrderByEmail(
  idToken: string,
  payload: EmailOrderNotifyPayload,
): Promise<void> {
  try {
    await fetch('/api/notify-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking background email alert
  }
}

